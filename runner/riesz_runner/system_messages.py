"""Presentation metadata for Riesz prompts and notices. Never fed back to a model."""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any

from .drivers.base import notice_item
from .memory import split_context

log = logging.getLogger(__name__)


def _digest(text: str) -> str:
    return hashlib.sha256(text.strip().encode()).hexdigest()


class SystemMessages:
    """Keep prompt identity without duplicating transcripts. Only standalone notices need their own text."""

    def __init__(self, state_dir: Path) -> None:
        self.path = state_dir / "system_messages.jsonl"
        self.ids: dict[str, set[str]] = defaultdict(set)
        self.replays: dict[str, set[tuple[int, str]]] = defaultdict(set)
        self.notices: dict[str, list[dict[str, Any]]] = defaultdict(list)
        if self.path.exists():
            with self.path.open(encoding="utf-8") as f:
                for line in f:
                    try:
                        self._index(json.loads(line))
                    except (ValueError, KeyError, TypeError):
                        log.warning("Skipping invalid system message metadata")

    def _index(self, row: dict[str, Any]) -> None:
        sid = row["sessionId"]
        if "notice" in row:
            self.notices[sid].append(row["notice"])
        else:
            self.ids[sid].add(row["uuid"])
            if "seq" in row:
                self.replays[sid].add((row["seq"], row["digest"]))

    def _append(self, row: dict[str, Any]) -> None:
        self._index(row)
        try:
            with self.path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        except OSError:
            log.exception("Could not persist system message metadata")

    def prompt(self, sid: str, uid: str) -> None:
        if uid not in self.ids[sid]:
            self._append({"sessionId": sid, "uuid": uid})

    def notice(self, sid: str, event: dict[str, Any], seq: int) -> dict[str, Any]:
        item = notice_item(f"system:{uuid.uuid4()}", event["text"], level=event.get("level", "info"), subtype="system")
        item["seq"] = seq
        self._append({"sessionId": sid, "notice": item})
        return item

    def annotate(self, sid: str, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        ids = self.ids.get(sid)
        out = []
        for item in items:
            if item.get("kind") == "user":
                body, shared = split_context(item.get("text") or "")
                if shared:
                    notice = notice_item("memory:" + item["key"], "共享记忆\n" + shared, subtype="system", level="info")
                    out.append({**notice, "seq": item["seq"], "ts": item.get("ts")})
                    item = {**item, "text": body}
                if not ids:
                    out.append(item)
                    continue
                uid = item.get("uuid")
                # ACP session/load replays the prompt text but drops the original client UUID.
                # Match the position too: a user may have sent exactly the same text.
                if uid and uid not in ids:
                    out.append(item)
                    continue
                marker = (item["seq"], _digest(item.get("text") or ""))
                if uid in ids and marker not in self.replays[sid]:
                    self._append({"sessionId": sid, "uuid": uid, "seq": marker[0], "digest": marker[1]})
                if uid in ids or marker in self.replays[sid]:
                    item = {**item, "origin": "system"}
            out.append(item)
        return out

    def page(self, sid: str, items: list[dict[str, Any]], *, more: bool, before: int | None = None) -> list[dict[str, Any]]:
        # Notices share the preceding message's seq. Apply the native page limit first so we
        # never split that pair or change the cursor used to fetch earlier transcript items.
        out = self.annotate(sid, items)
        notices = self.notices.get(sid)
        if not notices:
            return out
        extra = [n for n in notices if (not more or n["seq"] >= items[0]["seq"])
                 and (before is None or n["seq"] < before)]
        return sorted([*out, *extra], key=lambda i: i["seq"])
