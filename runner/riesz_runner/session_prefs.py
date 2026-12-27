"""Per-session settings the runner keeps on disk, so they survive runner restarts.

- effort and permission mode, to carry over when a session is resumed: Claude
  Code does not keep a session's effort (a resume falls back to the model's
  default), and in stream-json mode it does not record permission-mode changes
  in the transcript either;
- keepAlive: the user asked for the session's claude process to stay running
  (not stopped when idle, started again after a runner restart);
- startedBy: the session that asked for this one with `rieszctl session new`;
- interrupted: when the runner stopped (reboot, crash, restart) while the session was
  working; cleared when the session gets a message or the mark is dismissed.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

MAX_ENTRIES = 5000


class SessionPrefs:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._data: dict[str, dict[str, Any]] = {}
        self._children: dict[str, list[str]] | None = None
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                self._data = {k: v for k, v in loaded.items() if isinstance(v, dict)}
        except (OSError, ValueError):
            pass

    def get(self, session_id: str) -> dict[str, Any] | None:
        return self._data.get(session_id)

    def remember(self, session_id: str, **fields: str | None) -> None:
        """Store non-empty fields (effort, permissionMode, startedBy); writes only when something changed."""
        current = self._data.get(session_id, {})
        updates = {k: v for k, v in fields.items() if v}
        if all(current.get(k) == v for k, v in updates.items()):
            return
        self._data[session_id] = {**current, **updates, "time": time.time()}
        self._prune()
        self._save()

    def forget(self, session_id: str, *keys: str) -> None:
        """Remove specific stored keys for `session_id` if present."""
        current = self._data.get(session_id)
        if not current or not any(k in current for k in keys):
            return
        updated = {k: v for k, v in current.items() if k not in keys}
        updated["time"] = time.time()
        self._data[session_id] = updated
        self._save()

    def delete(self, session_id: str) -> None:
        """Remove the entire stored entry for `session_id`, if any."""
        if self._data.pop(session_id, None) is not None:
            self._save()

    def children(self, parent: str) -> list[str]:
        """Sessions started for `parent` as its subagents (browser tasks), oldest first."""
        # Listing every session asks for every parent's children. Index once per
        # change instead of walking the entire settings file for each parent.
        if self._children is None:
            grouped: dict[str, list[tuple[float, str]]] = {}
            for sid, pref in self._data.items():
                owner = pref.get("subagentOf")
                if isinstance(owner, str) and owner:
                    grouped.setdefault(owner, []).append((pref.get("time") or 0, sid))
            self._children = {key: [sid for _, sid in sorted(rows)] for key, rows in grouped.items()}
        return list(self._children.get(parent, ()))

    def reassign_parent(self, old_parent: str, new_parent: str) -> int:
        """Move `subagentOf` links from a handed-off parent session to its target."""
        moved = 0
        for v in self._data.values():
            if v.get("subagentOf") == old_parent:
                v["subagentOf"] = new_parent
                moved += 1
        if moved:
            self._save()
        return moved

    def keep_alive(self, session_id: str) -> bool:
        return bool(self._data.get(session_id, {}).get("keepAlive"))

    def keep_alive_ids(self) -> list[str]:
        return [sid for sid, v in self._data.items() if v.get("keepAlive")]

    def set_keep_alive(self, session_id: str, on: bool) -> None:
        current = dict(self._data.get(session_id, {}))
        if bool(current.get("keepAlive")) == on:
            return
        if on:
            current["keepAlive"] = True
        else:
            current.pop("keepAlive", None)
        current["time"] = time.time()
        self._data[session_id] = current
        self._prune()
        self._save()

    def interrupted(self, session_id: str) -> float | None:
        value = self._data.get(session_id, {}).get("interrupted")
        return value if isinstance(value, (int, float)) else None

    def set_interrupted(self, session_id: str, when: float | None) -> bool:
        """Mark (when) or clear (None) an interruption; returns True if anything changed."""
        current = dict(self._data.get(session_id, {}))
        if current.get("interrupted") == when or (when is None and "interrupted" not in current):
            return False
        if when is None:
            current.pop("interrupted", None)
        else:
            current["interrupted"] = when
        current["time"] = time.time()
        self._data[session_id] = current
        self._prune()
        self._save()
        return True

    def _prune(self) -> None:
        """Forget the oldest entries beyond MAX_ENTRIES (never one marked keepAlive)."""
        if len(self._data) <= MAX_ENTRIES:
            return
        candidates = sorted((k for k, v in self._data.items() if not v.get("keepAlive") and not v.get("interrupted")),
                            key=lambda k: self._data[k].get("time", 0))
        for key in candidates[: len(self._data) - MAX_ENTRIES]:
            del self._data[key]

    def _save(self) -> None:
        self._children = None
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._data), encoding="utf-8")
        os.replace(tmp, self.path)
