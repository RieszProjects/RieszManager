"""Transcript checkpoints, latest-page reads and child lookup under concurrent updates."""

import asyncio
import json
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from riesz_runner.harnesses import Harnesses
from riesz_runner.session_prefs import SessionPrefs
from riesz_runner.transcript_cache import TranscriptCache, write_snapshot


class TranscriptCacheTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    async def test_slow_write_does_not_block_loop_and_final_flush_wins(self):
        cache = TranscriptCache(self.root, 0.01)
        entered = threading.Event()
        release = threading.Event()
        calls = []

        def delayed(path, rows):
            calls.append(len(rows))
            entered.set()
            if not release.wait(4):
                raise TimeoutError("loop stalled while saving")
            write_snapshot(path, rows)

        rows = [{"text": "原文"}]
        with patch("riesz_runner.transcript_cache.write_snapshot", delayed):
            cache.schedule("session", rows)
            self.assertTrue(await asyncio.to_thread(entered.wait, 3))
            try:
                rows.append({"text": "追加"})
                for _ in range(10):
                    cache.schedule("session", rows)
                await asyncio.sleep(0.05)
                self.assertEqual(calls, [1])
            finally:
                release.set()
            await cache.flush("session", rows)
        self.assertEqual(calls, [1, 2])
        self.assertFalse(cache.pending("session"))
        self.assertEqual(json.loads((self.root / "session.json").read_text()), {"items": rows})

    async def test_discard_cancels_timer_and_failure_preserves_old_file(self):
        cache = TranscriptCache(self.root, 0.01)
        path = self.root / "test.json"
        await cache.flush("test", [{"text": "old"}])
        cache.schedule("test", [])
        await cache.drain("test")
        await asyncio.sleep(0.04)
        with self.assertLogs("riesz_runner.transcript_cache", level="ERROR"), self.assertRaises(TypeError):
            await cache.flush("test", [{"bad": object()}])
        self.assertFalse(path.with_suffix(".tmp").exists())
        self.assertEqual(json.loads(path.read_text()), {"items": [{"text": "old"}]})

    async def test_read_latest_only_loads_handoff_when_needed(self):
        h = Harnesses.__new__(Harnesses)
        h.records = {"test": {"harness": "codex", "handoffFrom": "other"}}
        rows = [{"kind": "user", "text": str(i)} for i in range(4)]
        h.drivers = {"test": SimpleNamespace(items=SimpleNamespace(items=rows))}
        h._imported = Mock(return_value=[{"kind": "user", "text": "earlier"}])
        self.assertEqual(await h.snapshot_page("test", 2), (rows[-2:], True))
        h._imported.assert_not_called()
        self.assertEqual(await h.snapshot_page("test", 4), (rows, True))
        self.assertEqual(await h.snapshot_page("test", 5), (h.items("test"), False))
        h.drivers.clear()
        h._cached_items = Mock(return_value=rows)
        self.assertEqual(await h.snapshot_page("test", 2), (rows[-2:], True))

    def test_child_index_refreshes_after_start_handoff_and_removal(self):
        prefs = SessionPrefs(self.root / "prefs.json")
        self.assertEqual(prefs.children("a"), [])
        prefs.remember("child", subagentOf="a")
        self.assertEqual(prefs.children("a"), ["child"])
        prefs.reassign_parent("a", "b")
        self.assertEqual(prefs.children("a"), [])
        self.assertEqual(prefs.children("b"), ["child"])
        prefs.delete("child")
        self.assertEqual(prefs.children("b"), [])
