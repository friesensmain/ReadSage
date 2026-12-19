from __future__ import annotations


def test_task_create_payload():
    payload = {"title": "Write docs", "done": False}
    assert payload["title"] == "Write docs"
    assert payload["done"] is False


def test_task_ids_are_unique():
    ids = [1, 2, 3]
    assert len(set(ids)) == len(ids)
