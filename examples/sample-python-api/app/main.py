"""TaskFlow API entry point.

A minimal task management API used as a sample repository for ReadSage tests.
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, status
from pydantic import BaseModel

from app.config import get_settings

app = FastAPI(title="TaskFlow API", version="0.3.0")

_TASKS: dict[int, dict] = {}
_NEXT_ID = 1


class TaskCreate(BaseModel):
    title: str
    done: bool = False


class Task(BaseModel):
    id: int
    title: str
    done: bool


@app.get("/health")
def health() -> dict:
    """Liveness probe."""
    return {"status": "ok", "service": get_settings().service_name}


@app.get("/tasks", response_model=list[Task])
def list_tasks(done: bool | None = None) -> list[dict]:
    """Return all tasks, optionally filtered by completion state."""
    tasks = list(_TASKS.values())
    if done is not None:
        tasks = [t for t in tasks if t["done"] == done]
    return tasks


@app.post("/tasks", response_model=Task, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate) -> dict:
    """Create a new task."""
    global _NEXT_ID
    task = {"id": _NEXT_ID, "title": payload.title, "done": payload.done}
    _TASKS[_NEXT_ID] = task
    _NEXT_ID += 1
    return task


@app.get("/tasks/{task_id}", response_model=Task)
def get_task(task_id: int) -> dict:
    """Fetch a single task by id."""
    task = _TASKS.get(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@app.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int) -> None:
    """Delete a task."""
    if task_id not in _TASKS:
        raise HTTPException(status_code=404, detail="Task not found")
    del _TASKS[task_id]
