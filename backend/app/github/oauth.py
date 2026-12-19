"""GitHub OAuth Device Flow helper.

ReadSage does not ship an OAuth client ID. To use Device Flow, create a GitHub
OAuth App (or use a GitHub App's client id with device flow enabled) and set
READSAGE_GITHUB_CLIENT_ID in the environment. Without it, the Personal Access
Token fallback remains available and the UI explains the setup.

Docs: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow
"""

from __future__ import annotations

from typing import Any

import httpx

from app.core.config import get_settings
from app.core.errors import GitHubError

DEVICE_CODE_URL = "https://github.com/login/device/code"
ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token"
# Minimum scopes: read private repositories, and write file contents only when
# the user explicitly confirms a remote update. `repo` is the smallest classic
# scope that covers private repository contents.
DEFAULT_SCOPES = "repo read:user"


def device_flow_enabled() -> bool:
    return bool(get_settings().github_client_id.strip())


async def start_device_flow() -> dict[str, Any]:
    client_id = get_settings().github_client_id.strip()
    if not client_id:
        raise GitHubError(
            "GitHub Device Flow is not configured. Set READSAGE_GITHUB_CLIENT_ID to your own GitHub OAuth App client ID, or connect with a Personal Access Token.",
            details={"code": "device_flow_not_configured"},
        )
    async with httpx.AsyncClient(timeout=20.0) as client:
        try:
            response = await client.post(
                DEVICE_CODE_URL,
                headers={"Accept": "application/json"},
                data={"client_id": client_id, "scope": DEFAULT_SCOPES},
            )
        except httpx.HTTPError as exc:
            raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
    if response.status_code >= 400:
        raise GitHubError("GitHub rejected the device flow request. Check the OAuth App's client ID and device flow setting.")
    data = response.json()
    if data.get("error"):
        raise GitHubError(f"GitHub device flow error: {data.get('error_description') or data['error']}")
    return {
        "device_code": data["device_code"],
        "user_code": data["user_code"],
        "verification_uri": data.get("verification_uri") or data.get("verification_uri_complete"),
        "expires_in": data.get("expires_in", 900),
        "interval": data.get("interval", 5),
    }


async def poll_device_flow(device_code: str) -> dict[str, Any]:
    client_id = get_settings().github_client_id.strip()
    if not client_id:
        raise GitHubError("GitHub Device Flow is not configured.")
    async with httpx.AsyncClient(timeout=20.0) as client:
        try:
            response = await client.post(
                ACCESS_TOKEN_URL,
                headers={"Accept": "application/json"},
                data={
                    "client_id": client_id,
                    "device_code": device_code,
                    "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                },
            )
        except httpx.HTTPError as exc:
            raise GitHubError(f"Could not reach GitHub: {type(exc).__name__}") from exc
    data = response.json()
    if data.get("access_token"):
        return {"status": "authorized", "access_token": data["access_token"], "scope": data.get("scope", ""), "token_type": data.get("token_type", "bearer")}
    error = data.get("error", "unknown")
    if error == "authorization_pending":
        return {"status": "pending"}
    if error == "slow_down":
        return {"status": "pending", "slow_down": True}
    if error == "expired_token":
        return {"status": "expired"}
    if error == "access_denied":
        return {"status": "denied"}
    raise GitHubError(f"GitHub device flow failed: {data.get('error_description') or error}")
