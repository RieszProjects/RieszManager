"""Coalesced, atomic checkpoints of the web transcript, independent of the CLI's own history."""
from __future__ import annotations

import asyncio
import json
import logging
import os
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)
Rows = list[dict[str, Any]]


def write_snapshot(path: Path, rows: tuple[dict[str, Any], ...]) -> None:
    """Encode one record at a time. A single json.dumps of a large history holds
    Python's GIL for the entire encoding, even when called from a worker thread."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    try:
        with tmp.open("wb", buffering=256 * 1024) as out:
            out.write(b'{"items": [')
            for i, row in enumerate(rows):
                if i:
                    out.write(b', ')
                out.write(json.dumps(row, ensure_ascii=False).encode("utf-8"))
            out.write(b']}')
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


class TranscriptCache:
    def __init__(self, directory: Path, delay: float) -> None:
        self.directory = directory
        self.delay = delay
        self._timers: dict[str, asyncio.TimerHandle] = {}
        self._writers: dict[str, asyncio.Task[None]] = {}
        # Competing encoders can otherwise consume the executor used for RPC and CLI I/O.
        self._slot = asyncio.Lock()

    def pending(self, sid: str) -> bool:
        return sid in self._writers or sid in self._timers

    def _cancel_timer(self, sid: str) -> None:
        timer = self._timers.pop(sid, None)
        if timer:
            timer.cancel()

    def schedule(self, sid: str, rows: Rows) -> None:
        self._cancel_timer(sid)
        self._timers[sid] = asyncio.get_running_loop().call_later(self.delay, self._due, sid, rows)

    def _due(self, sid: str, rows: Rows) -> None:
        self._timers.pop(sid, None)
        if sid in self._writers:
            # Only one pending save per session, even if a slow disk spans many updates.
            self.schedule(sid, rows)
        else:
            self._start(sid, rows)

    def _start(self, sid: str, rows: Rows) -> asyncio.Task[None]:
        async def write() -> None:
            try:
                async with self._slot:
                    # Freeze membership and order before leaving the event loop.
                    # Further streamed edits schedule another checkpoint.
                    await asyncio.to_thread(write_snapshot, self.directory / f"{sid}.json", tuple(rows))
            except Exception:
                log.exception("could not save transcript cache for %s", sid)
                raise
            finally:
                self._writers.pop(sid, None)

        task = asyncio.create_task(write())
        task.add_done_callback(lambda t: None if t.cancelled() else t.exception())
        self._writers[sid] = task
        return task

    async def drain(self, sid: str) -> None:
        """Wait for a previously launched write before removing or replacing a session."""
        self._cancel_timer(sid)
        while task := self._writers.get(sid):
            try:
                await asyncio.shield(task)
            except Exception:
                # Already logged. A failed older checkpoint must not prevent the final one.
                pass
            self._cancel_timer(sid)

    async def flush(self, sid: str, rows: Rows) -> None:
        await self.drain(sid)
        await asyncio.shield(self._start(sid, rows))
