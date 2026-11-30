"""Desktop GUI entry point for the Student Loan Debt Avalanche Optimizer."""

from __future__ import annotations

import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

import uvicorn
import webview

from backend.api import create_app


class DesktopBridge:
    """JS-to-Python bridge exposed inside pywebview for native OS file dialogs."""

    def __init__(self) -> None:
        self._window: webview.Window | None = None

    def attach_window(self, window: webview.Window) -> None:
        self._window = window

    def open_loan_file(self) -> dict[str, str] | None:
        """Open a native file dialog for JSON or TXT loan files and return filename + content."""
        if self._window is None:
            return None
        file_types = ("Loan Files (*.json;*.txt)", "JSON Files (*.json)", "Text Files (*.txt)", "All Files (*.*)")
        selection = self._window.create_file_dialog(
            webview.FileDialog.OPEN,
            allow_multiple=False,
            file_types=file_types,
        )
        if not selection:
            return None
        chosen = Path(selection[0])
        content = chosen.read_text(encoding="utf-8")
        return {"filename": chosen.name, "path": str(chosen), "content": content}

    def save_text_file(
        self, default_filename: str, content: str, kind: str = "json"
    ) -> dict[str, Any] | None:
        """Open a native Save As dialog and write content to disk."""
        if self._window is None:
            return None
        if kind == "json":
            file_types = ("JSON Files (*.json)", "All Files (*.*)")
        else:
            file_types = ("Text Files (*.txt)", "All Files (*.*)")

        selection = self._window.create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=default_filename,
            file_types=file_types,
        )
        if not selection:
            return None
        target_path = Path(selection if isinstance(selection, str) else selection[0])
        target_path.write_text(content, encoding="utf-8")
        return {"saved": True, "path": str(target_path), "filename": target_path.name}

    def save_to_path(self, file_path: str, content: str) -> dict[str, Any]:
        """Overwrite an existing linked file path directly without prompting."""
        target_path = Path(file_path)
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_text(content, encoding="utf-8")
        return {"saved": True, "path": str(target_path), "filename": target_path.name}


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_for_server(url: str, timeout: float = 10.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.08)
    raise RuntimeError("Local backend server did not start within timeout.")


def _resolve_resource_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent


def main() -> None:
    if getattr(sys, "frozen", False):
        if sys.stdout is None:
            sys.stdout = open(os.devnull, "w", encoding="utf-8")
        if sys.stderr is None:
            sys.stderr = open(os.devnull, "w", encoding="utf-8")

    root_dir = _resolve_resource_root()
    frontend_dist = root_dir / "frontend" / "dist"
    if not frontend_dist.exists():
        raise FileNotFoundError(
            f"Built React frontend not found at {frontend_dist}. "
            "Run 'npm.cmd run build' inside the frontend/ directory first."
        )

    app = create_app(frontend_dist=frontend_dist)
    port = _find_free_port()

    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=port,
        log_level="warning",
        log_config=None,
        access_log=False,
    )
    server = uvicorn.Server(config)
    server_thread = threading.Thread(target=server.run, daemon=True)
    server_thread.start()

    _wait_for_server(f"http://127.0.0.1:{port}/api/health")

    bridge = DesktopBridge()
    window = webview.create_window(
        title="Student Loan Debt Avalanche Optimizer",
        url=f"http://127.0.0.1:{port}/",
        width=1420,
        height=920,
        min_size=(1040, 700),
        js_api=bridge,
    )
    bridge.attach_window(window)

    try:
        webview.start(debug=False)
    finally:
        server.should_exit = True


if __name__ == "__main__":
    main()
