"""UTC timestamp helpers.

SQLite stores datetimes without timezone information, so values read back from
the database are naive even when they were written as UTC. Every API timestamp
is serialized through :func:`to_iso_utc` so clients always receive an explicit
UTC marker (``Z``) instead of a string a browser would interpret as local time.
"""

from __future__ import annotations

from datetime import UTC, datetime


def ensure_utc(value: datetime) -> datetime:
    """Return *value* as a timezone-aware UTC datetime.

    Naive values are assumed to be UTC (the only timezone ReadSage writes).
    """
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def to_iso_utc(value: datetime | None) -> str | None:
    """Serialize a datetime as ISO-8601 UTC with a trailing ``Z``."""
    if value is None:
        return None
    return ensure_utc(value).isoformat().replace("+00:00", "Z")


def parse_iso_utc(value: object) -> datetime | None:
    """Parse an ISO-8601 timestamp into a naive UTC datetime for SQLite.

    Accepts ``Z`` suffixes and explicit offsets. Naive input is treated as UTC.
    Returns ``None`` for missing or invalid values.
    """
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return ensure_utc(parsed).replace(tzinfo=None)


def now_iso() -> str:
    """Current UTC time as an ISO-8601 string with ``Z``."""
    return to_iso_utc(datetime.now(UTC)) or ""


__all__ = ["ensure_utc", "now_iso", "parse_iso_utc", "to_iso_utc"]
