import asyncio
import sqlite3
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

from riesz_runner import compaction, handoff, portable, tools
from riesz_runner.config import Config
from riesz_runner.hub import Hub
from riesz_runner.memory import Memory, split_context
from riesz_runner.process import ControlError


class PortableTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = root = Path(tmp.name)
        self.h = Hub(Config(workspace_root=root, claude_home=root / "claude", claude_bin="claude",
                            state_dir=root / "state", socket_path=root / "socket", token="t" * 32,
                            login_shell=False, browser_enabled=False))
        self.db = self.h.memory
        self.one = str(root / "one")
        self.two = str(root / "two")
        self.proc = SimpleNamespace(session_id="a", cwd=self.one, alive=True, working=False,
                                    busy=False, tasks={}, permissions={}, queue=[])
        self.h.hosted["a"] = self.proc

    def test_codex_project_filter(self):
        folder = self.root / "memories" / "rollout_summaries"
        folder.mkdir(parents=True)
        (folder / "one.md").write_text(f"cwd: {self.one}\nallowed")
        (folder / "two.md").write_text(f"cwd: {self.two}\nprivate")
        (folder.parent / "MEMORY.md").write_text("mixed")
        db = sqlite3.connect(self.root / "state_5.sqlite")
        db.execute("CREATE TABLE threads(id, cwd)")
        db.executemany("INSERT INTO threads VALUES(?,?)", [(1, self.one), (2, self.two)])
        db.commit()
        db.close()
        db = sqlite3.connect(self.root / "memories_1.sqlite")
        db.executescript("CREATE TABLE stage1_outputs(thread_id, summary);"
                         "INSERT INTO stage1_outputs VALUES(1,'ok'),(2,'private');")
        db.close()
        entries = handoff._collect_codex_memory(self.root, [Path(self.one)])
        self.assertEqual([e[2] for e in entries], [f"cwd: {self.one}\nallowed", "ok"])

    async def test_scopes_reopen_and_transfer(self):
        for scope in ("user", "project", "session"):
            self.db.write("a", self.one, scope, "title", "remember")
        self.assertEqual(len(self.db.rows("b", self.two)), 1)
        self.assertEqual(len(self.db.rows("b", self.one)), 2)
        self.db.move("a", "b")
        self.assertEqual(len(Memory(self.h).rows("b", self.one)), 3)
        self.assertEqual(len(self.db.rows("a", self.one)), 2)
        key = self.db.rows("b", self.one, "session")[0]["id"]
        self.assertFalse(self.db.delete("a", self.one, key))
        self.assertTrue(self.db.delete("b", self.one, key))

    async def test_mcp_memory_and_context(self):
        async def use(name, **args):
            result = await tools.run(self.h, "a", "memory_" + name, args)
            self.assertFalse(result["isError"], result)
            return result["content"][0]["text"]
        key = await use("write", title="title", content="alpha")
        self.assertIn(key, await use("search", query="ALPHA"))
        self.assertEqual(key, await use("write", title="title", content="beta"))
        self.assertIn("beta", await use("read", id=key))
        prompt, rev = self.db.prompt(self.proc, "hello")
        self.assertIn("beta", prompt)
        self.assertEqual(split_context(prompt)[0], "hello")
        item = {"kind": "user", "key": "u", "text": prompt, "seq": 1}
        self.assertEqual(handoff.conversation([item])[0]["text"], "hello")
        notice, actual = self.h.system_messages.annotate("a", [item])
        self.assertEqual(notice["subtype"], "system")
        self.assertEqual(actual["text"], "hello")
        self.proc.memory_revision = rev
        self.assertEqual(self.db.prompt(self.proc, "next"), ("next", None))
        await use("delete", id=key)
        self.assertNotIn("beta", self.db.prompt(self.proc, "next")[0])
        self.assertEqual(self.db.prompt(self.proc, "/compact"), ("/compact", None))

    async def test_compact_defers_and_deduplicates(self):
        self.h.delivery = SimpleNamespace(send=AsyncMock())
        self.h.session_summary = lambda sid: {"cwd": self.one}
        self.proc.busy = True
        await tools.run(self.h, "a", "compact", {"summary": "next step"})
        job = self.h.compact.pending["a"]
        await tools.run(self.h, "a", "compact", {})
        await asyncio.sleep(0)
        self.h.delivery.send.assert_not_awaited()
        self.proc.busy = False
        await job
        self.h.delivery.send.assert_awaited_once()
        self.assertEqual(self.h.delivery.send.await_args.args[1], "/compact")
        self.assertEqual(self.db.rows("a", self.one)[0]["content"], "next step")

    async def test_empty_native_boundary_never_erases_history(self):
        items = [{"kind": "user", "text": "goal"}, {"kind": "compact", "summary": None}]
        self.assertEqual(handoff.since_last_compaction(items), items)
        items.insert(0, {"kind": "compact", "summary": "earlier"})
        self.assertEqual(handoff.since_last_compaction(items), items)

    async def test_budget_and_large_message(self):
        self.assertEqual(await portable.capacity(self.h, "codex", "openai:subscription", None), (400000, 360000))
        compaction.update(self.h.cfg.state_dir, {"codex": "500000"})
        self.assertEqual(await portable.capacity(self.h, "codex", "openai:subscription", None), (555556, 500000))
        compaction.update(self.h.cfg.state_dir, {"codex": "120000"})
        self.assertEqual((await portable.capacity(self.h, "codex", "openai:subscription", None))[1], 120000)
        self.assertLess(portable.allowance(120000, 100000, "rules", 100), 80000)
        with self.assertRaises(ControlError):
            portable.allowance(1000, 1000, "", 0)
        self.h.session_summary = lambda sid: {"harness": "codex"}
        msgs = [{"role": "user", "text": "目标" + "长" * 50000 + "当前"}]
        packed = await portable.pack(self.h, "a", msgs, 2000, self.root / "record.md")
        self.assertLessEqual(portable.cost(packed), 2000)
        self.assertTrue(packed[-1]["text"].endswith("当前"))
        self.assertIn("record.md", packed[0]["text"])
        self.assertIn("目标", packed[0]["text"])

    async def test_portable_fallback_keeps_model_and_route(self):
        self.h.harnesses.records["a"] = {"harness": "gemini", "api": "gemini:key", "model": "gemini",
                                         "mode": "default", "cwd": self.one}
        self.h.handoff = AsyncMock()
        self.h.session_working = lambda sid: False
        await self.h.harnesses.run_universal("a", "compact", "", "u")
        self.h.handoff.assert_awaited_once_with("a", "gemini", api="gemini:key", model="gemini",
                                               mode="default", compact=True)
