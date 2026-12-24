"""UTC timestamp helpers and API timestamp serialization tests."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core.time import ensure_utc, now_iso, parse_iso_utc, to_iso_utc


def test_ensure_utc_treats_naive_values_as_utc_and_converts_aware_values():
    naive = datetime(2026, 3, 4, 5, 6, 7)
    aware = datetime(2026, 3, 4, 8, 6, 7, tzinfo=timezone(timedelta(hours=3)))
    assert ensure_utc(naive) == datetime(2026, 3, 4, 5, 6, 7, tzinfo=UTC)
    assert ensure_utc(aware) == datetime(2026, 3, 4, 5, 6, 7, tzinfo=UTC)


def test_to_iso_utc_and_now_iso_end_with_z():
    assert to_iso_utc(datetime(2026, 3, 4, 5, 6, 7)) == "2026-03-04T05:06:07Z"
    assert (
        to_iso_utc(datetime(2026, 3, 4, 8, 6, 7, tzinfo=timezone(timedelta(hours=3))))
        == "2026-03-04T05:06:07Z"
    )
    assert now_iso().endswith("Z")
    assert to_iso_utc(None) is None


def test_parse_iso_utc_accepts_offsets_and_returns_naive_utc():
    assert parse_iso_utc("2026-03-04T05:06:07Z") == datetime(2026, 3, 4, 5, 6, 7)
    assert parse_iso_utc("2026-03-04T08:06:07+03:00") == datetime(2026, 3, 4, 5, 6, 7)
    assert parse_iso_utc("2026-03-04T05:06:07") == datetime(2026, 3, 4, 5, 6, 7)
    assert parse_iso_utc("not-a-date") is None
    assert parse_iso_utc(None) is None
    assert parse_iso_utc("") is None


def test_api_timestamps_use_explicit_utc_marker(client: TestClient, imported_project: dict):
    pid = imported_project["id"]
    for key in ("created_at", "updated_at", "last_analyzed_at"):
        value = imported_project[key]
        assert isinstance(value, str) and value.endswith("Z"), key

    detail = client.get(f"/api/projects/{pid}").json()["project"]
    for key in ("created_at", "updated_at", "last_analyzed_at"):
        assert detail[key].endswith("Z"), key
    assert all(item["created_at"].endswith("Z") for item in detail["analysis_history"])

    analysis = client.get(f"/api/projects/{pid}/analysis").json()
    assert analysis["created_at"].endswith("Z")
    assert all(item["created_at"].endswith("Z") for item in analysis["history"])

    listing = client.get("/api/projects").json()["projects"]
    assert listing[0]["created_at"].endswith("Z")
    assert listing[0]["updated_at"].endswith("Z")
    assert listing[0]["last_analyzed_at"].endswith("Z")
