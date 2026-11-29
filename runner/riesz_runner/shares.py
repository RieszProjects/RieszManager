"""Files a session's agent sent to the user (the send_file tool, tools.py), kept by the runner.

A sent file is copied to <state dir>/shared/<session id>/<key>/<name>, where the key is derived
from the resolved path and file content hash so updating and re-sending the same path creates a
new immutable snapshot instead of overwriting earlier messages or hitting stale browser caches.
The web app shows them where the agent sent them and opens them in its file viewer as the
pseudo-project "@shared/<session id>" (server.py's _project_root), so only files an agent chose
to send are reachable this way.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import time
import uuid
from pathlib import Path
from typing import Any

from . import files as files_mod

MAX_BYTES = 200 * 1024 * 1024
MAX_HISTORY = 500
PROJECT_PREFIX = "@shared/"
_SID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


class ShareError(Exception):
    """Shown to the agent (and user) as why a file could not be sent."""


def _file_digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()[:12]


class Shares:
    def __init__(self, state_dir: Path) -> None:
        self.base = state_dir / "shared"

    def root(self, session_id: str) -> Path:
        if not _SID.match(session_id):
            raise ShareError("not a session id")
        return self.base / session_id

    def project_root(self, project: str) -> Path | None:
        """The folder behind the viewer's pseudo-project "@shared/<session id>", if it is one."""
        if not project.startswith(PROJECT_PREFIX):
            return None
        try:
            return self.root(project[len(PROJECT_PREFIX):])
        except ShareError:
            return None

    def _index(self, session_id: str) -> dict[str, Any]:
        try:
            return json.loads((self.root(session_id) / "index.json").read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError):
            return {}

    def _history(self, session_id: str) -> list[dict[str, Any]]:
        try:
            data = json.loads((self.root(session_id) / "history.json").read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data
        except (FileNotFoundError, ValueError):
            pass
        return list(self._index(session_id).values())

    def _write_json(self, dest: Path, payload: Any) -> None:
        tmp = dest.with_name(f".{dest.name}.{uuid.uuid4().hex[:8]}.tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        tmp.replace(dest)

    def share(self, session_id: str, src: str, caption: str | None = None) -> dict[str, Any]:
        raw_path = Path(src).expanduser()
        if not raw_path.is_absolute():
            raise ShareError(f"需要绝对路径：{src}")
        requested = os.path.normpath(str(raw_path))
        path = Path(os.path.realpath(raw_path))
        if not path.is_file():
            raise ShareError(f"不是文件或不存在：{src}")
        size = path.stat().st_size
        if size > MAX_BYTES:
            raise ShareError(f"文件太大（{size // 1024 // 1024} MB，最多 {MAX_BYTES // 1024 // 1024} MB）：{src}")
        version = _file_digest(path)
        key = hashlib.sha1(f"{path}\0{version}".encode()).hexdigest()[:16]
        folder = self.root(session_id) / key
        dest = folder / path.name
        if not dest.is_file() or dest.stat().st_size != size:
            folder.mkdir(parents=True, exist_ok=True)
            tmp_copy = folder / f".{path.name}.{uuid.uuid4().hex[:8]}.tmp"
            try:
                shutil.copy2(path, tmp_copy)
                os.replace(tmp_copy, dest)
            finally:
                if tmp_copy.exists():
                    tmp_copy.unlink(missing_ok=True)
        entry = {
            "ref": f"{key}/{path.name}",
            "name": path.name,
            "path": str(path),
            "requestedPath": requested,
            "size": size,
            "mime": files_mod.mime_type(path),
            "caption": caption or None,
            "ts": time.time(),
            "v": version,
        }
        history = self._history(session_id)
        index = self._index(session_id)
        index[str(path)] = entry
        self._write_json(self.root(session_id) / "index.json", index)
        history.append(entry)
        if len(history) > MAX_HISTORY:
            history = history[-MAX_HISTORY:]
        self._write_json(self.root(session_id) / "history.json", history)
        return {**entry, "project": PROJECT_PREFIX + session_id}

    def list(self, session_id: str) -> list[dict[str, Any]]:
        return [{**e, "project": PROJECT_PREFIX + session_id} for e in self._index(session_id).values()]

    def list_history(self, session_id: str) -> list[dict[str, Any]]:
        return [{**e, "project": PROJECT_PREFIX + session_id} for e in self._history(session_id)]

    def resolve_raw(self, session_id: str, rel: str) -> tuple[Path, Path | None, str]:
        """Resolve a file under `@shared/<sid>`: serves the shared copy, or a sibling asset from the
        shared file's original directory (so sent HTML files load their relative CSS/JS/images/fonts)."""
        shared_root = self.root(session_id)
        if not shared_root.is_dir():
            raise files_mod.FileAccessError("nothing was sent in this session")
        clean = rel.lstrip("/")
        key, has_sub, subpath = clean.partition("/")
        orig_path: Path | None = None
        if key:
            for entry in (*reversed(self._history(session_id)), *self._index(session_id).values()):
                if str(entry.get("ref") or "").startswith(f"{key}/") and entry.get("path"):
                    orig_path = Path(os.path.realpath(entry["path"]))
                    break
        try:
            candidate = files_mod.safe_join(shared_root, clean)
            if candidate.is_file():
                return candidate, orig_path, key
        except files_mod.FileAccessError:
            pass
        if orig_path is not None and has_sub and subpath:
            orig_dir = orig_path.parent
            if orig_dir.is_dir():
                target = files_mod.safe_join(orig_dir, subpath)
                if target.is_file() and not files_mod.is_sensitive_path(target):
                    return target, target, key
        raise files_mod.FileAccessError("not a file")
