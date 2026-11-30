"""Local session caching for persisting the last loaded/edited loan profile and preferences."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from backend.models import LoanProfile


DEFAULT_SESSION_DIR = Path.home() / ".student_loan_avalanche"
DEFAULT_SESSION_FILE = DEFAULT_SESSION_DIR / "session.json"


class CachedSession(BaseModel):
    """Persisted user session across app restarts."""

    profile: LoanProfile | None = None
    active_file_path: str | None = None
    active_file_name: str | None = None
    active_file_format: Literal["json", "txt"] | None = None
    theme: Literal["light", "dark"] = "light"


def get_session_path(override: Path | None = None) -> Path:
    """Resolve the session cache file path."""
    if override is not None:
        return override
    env_path = os.environ.get("STUDENT_LOAN_SESSION_PATH")
    if env_path:
        return Path(env_path)
    return DEFAULT_SESSION_FILE


def load_session(session_path: Path | None = None) -> CachedSession:
    """Load the cached session from disk, returning defaults if absent or invalid."""
    path = get_session_path(session_path)
    if not path.exists():
        return CachedSession()
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        return CachedSession.model_validate(data)
    except Exception:
        return CachedSession()


def save_session(session: CachedSession, session_path: Path | None = None) -> CachedSession:
    """Persist the cached session atomically to disk."""
    path = get_session_path(session_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(
        json.dumps(session.model_dump(mode="json"), indent=2),
        encoding="utf-8",
    )
    tmp_path.replace(path)
    return session
