"""Secure credential storage.

Primary backend: the operating system credential store via ``keyring``
(Windows Credential Locker, macOS Keychain, Secret Service / KWallet on Linux).

Fallback: an encrypted local file (Fernet/AES-128-CBC + HMAC) under the
per-user data directory. The fallback key is stored alongside the ciphertext
with owner-only permissions. That protects against casual inspection and
accidental disclosure (e.g. copying the database), but NOT against a local
attacker running as the same user. The API surfaces which backend is active so
users can make informed decisions.
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import threading
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings

logger = logging.getLogger(__name__)

SERVICE_NAME = "ReadSage"


class CredentialStore:
    def __init__(self, data_dir: Path | None = None, *, prefer_keyring: bool = True) -> None:
        self.data_dir = data_dir or get_settings().data_dir
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._cache: dict[str, str] = {}
        self._keyring_ok = False
        self._keyring_module: Any = None
        self._backend_name = "encrypted-file"
        if prefer_keyring and not get_settings().disable_keyring:
            self._init_keyring()

    # ------------------------------------------------------------------ setup
    def _init_keyring(self) -> None:
        try:
            import keyring  # type: ignore
            from keyring.backends.fail import Keyring as FailKeyring

            backend = keyring.get_keyring()
            if isinstance(backend, FailKeyring):
                logger.warning("keyring has no usable backend; using encrypted file fallback")
                return
            # Probe the backend with a round-trip; some headless backends throw here.
            probe_key = "__readsage_probe__"
            keyring.set_password(SERVICE_NAME, probe_key, "ok")
            value = keyring.get_password(SERVICE_NAME, probe_key)
            keyring.delete_password(SERVICE_NAME, probe_key)
            if value == "ok":
                self._keyring_module = keyring
                self._keyring_ok = True
                self._backend_name = f"keyring:{type(backend).__module__}"
        except Exception as exc:  # pragma: no cover - platform dependent
            logger.warning("keyring unavailable (%s); using encrypted file fallback", exc)

    # ------------------------------------------------------------ fallback file
    @property
    def _key_path(self) -> Path:
        return self.data_dir / ".credential.key"

    @property
    def _store_path(self) -> Path:
        return self.data_dir / "credentials.enc"

    def _fernet(self) -> Fernet:
        if not self._key_path.exists():
            key = Fernet.generate_key()
            self._key_path.write_bytes(key)
            with contextlib.suppress(OSError):
                os.chmod(self._key_path, 0o600)
        return Fernet(self._key_path.read_bytes())

    def _read_file_store(self) -> dict[str, str]:
        if not self._store_path.exists():
            return {}
        try:
            raw = self._fernet().decrypt(self._store_path.read_bytes())
            data = json.loads(raw.decode("utf-8"))
            return {str(k): str(v) for k, v in data.items()}
        except (InvalidToken, ValueError, OSError):
            logger.warning("credential store could not be decrypted; starting empty")
            return {}

    def _write_file_store(self, data: dict[str, str]) -> None:
        token = self._fernet().encrypt(json.dumps(data).encode("utf-8"))
        tmp = self._store_path.with_suffix(".tmp")
        tmp.write_bytes(token)
        os.replace(tmp, self._store_path)
        with contextlib.suppress(OSError):
            os.chmod(self._store_path, 0o600)

    # ------------------------------------------------------------------- API
    @property
    def backend(self) -> str:
        return self._backend_name

    @property
    def using_os_store(self) -> bool:
        return self._keyring_ok

    def set(self, account: str, secret: str) -> None:
        if not secret:
            raise ValueError("secret must not be empty")
        with self._lock:
            if self._keyring_ok and self._keyring_module is not None:
                self._keyring_module.set_password(SERVICE_NAME, account, secret)
            else:
                data = self._read_file_store()
                data[account] = secret
                self._write_file_store(data)
            self._cache[account] = secret

    def get(self, account: str) -> str | None:
        with self._lock:
            if account in self._cache:
                return self._cache[account]
            if self._keyring_ok and self._keyring_module is not None:
                try:
                    value = self._keyring_module.get_password(SERVICE_NAME, account)
                except Exception:  # pragma: no cover
                    value = None
            else:
                value = self._read_file_store().get(account)
            if value:
                self._cache[account] = value
            return value

    def delete(self, account: str) -> bool:
        with self._lock:
            existed = account in self._cache
            self._cache.pop(account, None)
            if self._keyring_ok and self._keyring_module is not None:
                try:
                    if self._keyring_module.get_password(SERVICE_NAME, account) is not None:
                        existed = True
                    self._keyring_module.delete_password(SERVICE_NAME, account)
                except Exception:  # pragma: no cover - password may not exist
                    pass
            else:
                data = self._read_file_store()
                if account in data:
                    existed = True
                    del data[account]
                    self._write_file_store(data)
            return existed

    def has(self, account: str) -> bool:
        return self.get(account) is not None


_store: CredentialStore | None = None
_store_lock = threading.Lock()


def get_credential_store() -> CredentialStore:
    global _store
    if _store is None:
        with _store_lock:
            if _store is None:
                _store = CredentialStore()
    return _store


def reset_credential_store_for_tests() -> None:
    global _store
    _store = None
