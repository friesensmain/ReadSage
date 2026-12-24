"""Safe ZIP archive extraction.

Defends against: path traversal (``..``), absolute paths, Windows drive letters,
symlink entries, zip bombs (size and ratio limits), entry-count floods, and
unnecessary files (VCS metadata, dependency caches, build output, binaries).
"""

from __future__ import annotations

import io
import stat
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from app.core.errors import ImportError_, SecurityError
from app.core.security import sanitize_relative_path
from app.repository.constants import (
    EXCLUDED_EXTENSIONS,
    EXCLUDED_FILES,
    should_exclude_dir,
)

_CHUNK = 256 * 1024
_MAX_COMPRESSION_RATIO = 200
_RATIO_CHECK_MIN_SIZE = 5 * 1024 * 1024


@dataclass
class ExtractionResult:
    extracted: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    total_bytes: int = 0
    entries_seen: int = 0


def _is_symlink(info: zipfile.ZipInfo) -> bool:
    mode = info.external_attr >> 16
    return stat.S_ISLNK(mode)


def _would_skip(path: str) -> bool:
    parts = PurePosixPath(path).parts
    if any(should_exclude_dir(part) for part in parts[:-1]):
        return True
    name = parts[-1]
    if name in EXCLUDED_FILES:
        return True
    lower = name.lower()
    return any(lower.endswith(ext) for ext in EXCLUDED_EXTENSIONS)


def extract_zip_bytes(
    data: bytes,
    destination: Path,
    *,
    max_extracted_bytes: int,
    max_file_count: int,
    max_single_file_bytes: int | None = None,
) -> ExtractionResult:
    destination.mkdir(parents=True, exist_ok=True)
    if not zipfile.is_zipfile(io.BytesIO(data)):
        raise ImportError_("The uploaded file is not a valid ZIP archive.")

    result = ExtractionResult()
    single_limit = max_single_file_bytes or max_extracted_bytes

    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ImportError_("The ZIP archive is corrupted or unsupported.") from exc

    with archive:
        infos = archive.infolist()
        # Pre-flight: compute common root folder so single-folder archives unpack flat.
        candidate_names: list[str] = []
        for info in infos:
            if info.is_dir():
                continue
            try:
                candidate_names.append(sanitize_relative_path(info.filename))
            except SecurityError as exc:
                raise SecurityError(f"Unsafe path in archive: {info.filename!r}") from exc

        common_root: str | None = None
        if candidate_names:
            first_parts = {name.split("/", 1)[0] for name in candidate_names}
            if len(first_parts) == 1 and all("/" in name for name in candidate_names):
                common_root = next(iter(first_parts))

        declared_total = 0
        file_entries = 0
        for info in infos:
            if info.is_dir():
                continue
            if _is_symlink(info):
                raise SecurityError(f"Archive contains a symbolic link: {info.filename!r}")
            file_entries += 1
            if file_entries > max_file_count * 4:
                # Generous pre-flight bound before exclusions are applied.
                raise ImportError_(
                    f"Archive contains too many entries (limit {max_file_count} files)."
                )
            safe = sanitize_relative_path(info.filename)
            if common_root and safe.startswith(common_root + "/"):
                safe = safe[len(common_root) + 1 :]
            if not safe:
                continue
            if _would_skip(safe):
                result.skipped.append(safe)
                continue
            declared_total += max(0, info.file_size)
            if declared_total > max_extracted_bytes:
                raise ImportError_(
                    "Archive would exceed the maximum extracted size "
                    f"({max_extracted_bytes // (1024 * 1024)} MiB)."
                )
            if info.file_size > single_limit:
                result.skipped.append(safe)
                continue
            if (
                info.file_size > _RATIO_CHECK_MIN_SIZE
                and info.compress_size > 0
                and info.file_size / info.compress_size > _MAX_COMPRESSION_RATIO
            ):
                raise SecurityError(f"Suspicious compression ratio for {safe!r}; refusing to extract.")
            if len(result.extracted) >= max_file_count:
                raise ImportError_(f"Archive exceeds the {max_file_count} file import limit.")

            target = (destination / safe).resolve()
            if destination.resolve() not in target.parents:
                raise SecurityError(f"Archive entry escapes destination: {info.filename!r}")
            target.parent.mkdir(parents=True, exist_ok=True)

            try:
                with archive.open(info, "r") as source, open(target, "wb") as sink:
                    written = 0
                    while True:
                        chunk = source.read(_CHUNK)
                        if not chunk:
                            break
                        written += len(chunk)
                        if written > single_limit or result.total_bytes + written > max_extracted_bytes:
                            sink.close()
                            target.unlink(missing_ok=True)
                            raise ImportError_(
                                "Archive expands beyond the configured extraction limit."
                            )
                        sink.write(chunk)
            except (zipfile.BadZipFile, RuntimeError, OSError) as exc:
                target.unlink(missing_ok=True)
                raise ImportError_(f"Could not extract {safe!r}: {type(exc).__name__}") from exc

            result.extracted.append(safe)
            result.total_bytes += written
            result.entries_seen = file_entries

    if not result.extracted:
        raise ImportError_("The archive did not contain any importable files.")
    return result
