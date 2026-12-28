"""Hub.handoff bookkeeping: subagent links carried over, held messages after a failed move, and the
reload wait surviving a failing idle check."""

from __future__ import annotations

import asyncio
import json
import tempfile
import time
import unittest
import uuid as uuidlib
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer

from riesz_runner import handoff, harnesses as harnesses_mod
from riesz_runner.config import Config
from riesz_runner.drivers.base import Capabilities, Driver, Mode, assistant_item, user_item
from riesz_runner.drivers.dsh import DshDriver
from riesz_runner.hub import Hub
from riesz_runner.server import HUB, build_app
from riesz_runner.session_prefs import SessionPrefs

PARENT = "11111111-1111-4111-8111-111111111111"
CHILD = "22222222-2222-4222-8222-222222222222"
NEW = "33333333-3333-4333-8333-333333333333"

ITEMS = [
    {"kind": "user", "key": "u1", "seq": 1, "text": "整理一下目录", "images": []},
    {"kind": "assistant", "key": "a1", "seq": 2, "blocks": [{"type": "text", "text": "好的，已经整理。"}]},
]


class _Harnesses:
    def __init__(self, fail_import: bool = False) -> None:
        self.records: dict[str, dict] = {}
        self.drivers: dict[str, object] = {}
        # Fails after the target session exists: the move is cut off half way.
        self.set_imported = AsyncMock(side_effect=RuntimeError("cannot write history") if fail_import else None)

    def has(self, sid: str) -> bool:
        return sid in self.records

    def harness_of(self, sid: str) -> str | None:
        return (self.records.get(sid) or {}).get("harness")

    async def create(self, target: str, cwd: str, **_: object) -> SimpleNamespace:
        self.records[NEW] = {"harness": target, "cwd": cwd}
        return SimpleNamespace(session_id=NEW)

    async def discard(self, sid: str) -> None:
        self.records.pop(sid, None)

    def is_working(self, sid: str, *, include_crons: bool = True) -> bool | None:
        return None


def _hub(tmp: Path, *, fail_import: bool = False) -> Hub:
    hub = Hub.__new__(Hub)
    hub.cfg = SimpleNamespace(state_dir=tmp, allow_bypass=False)
    hub.prefs = SessionPrefs(tmp / "session_settings.json")
    hub.harnesses = _Harnesses(fail_import)
    hub._handing_off = set()
    hub._handoff_held = {}
    hub.hosted = {}
    hub.store = SimpleNamespace(get=lambda sid: None, entries={})
    hub.agy_subagents = SimpleNamespace(list=lambda *a, **k: [])
    hub.auto_resume = SimpleNamespace(taken_over=AsyncMock())
    hub.quota_fallback = SimpleNamespace(on_manual_api_change=AsyncMock())
    hub.schedules = SimpleNamespace(reassign=AsyncMock())
    hub.delivery = SimpleNamespace(send=AsyncMock())
    hub.broadcast_global = AsyncMock()
    hub.broadcast_session = AsyncMock()
    hub.stop_process = AsyncMock()
    hub.session_summary = lambda sid: {"sessionId": sid, "cwd": str(tmp), "harness": hub.harnesses.harness_of(sid)}

    async def source_items(sid: str) -> list[dict]:
        return list(ITEMS)

    hub._source_items = source_items
    return hub


class HandoffTest(unittest.IsolatedAsyncioTestCase):
    async def test_subagent_moved_to_another_harness_stays_a_subagent(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            hub = _hub(Path(d))
            hub.prefs.remember(CHILD, subagentOf=PARENT, startedBy=PARENT, subagentTask="整理目录")

            new_id = await hub.handoff(CHILD, "gemini", mode="default")

            self.assertEqual(new_id, NEW)
            self.assertEqual(hub.prefs.get(CHILD)["handedOffTo"], NEW)
            pref = hub.prefs.get(NEW)
            self.assertEqual(pref["subagentOf"], PARENT)
            self.assertEqual(pref["subagentTask"], "整理目录")
            # The parent lists the session the subagent became, not the one that stepped aside.
            self.assertEqual([c["sessionId"] for c in hub.child_entries(PARENT)], [NEW])

    async def test_handoff_carries_workspace_memory_into_pending_history(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            proj = tmp / "proj"
            (proj / ".git").mkdir(parents=True)
            (proj / "CLAUDE.md").write_text("跨工具必须保留的项目约定。", encoding="utf-8")
            projects = tmp / "claude_home/projects"
            mem_dir = projects / "-".join(["", *str(proj.resolve()).lstrip("/").split("/")]) / "memory"
            from riesz_runner.handoff import claude_project_dir
            mem_dir = claude_project_dir(projects, str(proj.resolve())) / "memory"
            mem_dir.mkdir(parents=True)
            (mem_dir / "MEMORY.md").write_text("记住：不要改动生产配置。", encoding="utf-8")

            hub = _hub(tmp)
            hub.cfg = SimpleNamespace(
                state_dir=tmp / "state", allow_bypass=False,
                projects_dir=projects, claude_home=tmp / "claude_home", workspace_root=tmp,
            )
            hub.session_summary = lambda sid: {"sessionId": sid, "cwd": str(proj), "harness": hub.harnesses.harness_of(sid)}

            await hub.handoff(CHILD, "gemini", mode="default")
            pending = hub.harnesses.set_imported.await_args.kwargs.get("pending") or ""
            self.assertIn("跨工具必须保留的项目约定。", pending)
            self.assertIn("记住：不要改动生产配置。", pending)

    async def test_messages_held_during_a_failed_handoff_stay_with_the_source(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            hub = _hub(Path(d), fail_import=True)
            original = hub._source_items

            async def items_then_message(sid: str) -> list[dict]:
                hub._handoff_held.setdefault(CHILD, []).append(
                    {"uuid": "m1", "text": "还有一件事", "attachments": [], "preview": "还有一件事", "options": {}, "ts": 0})
                return await original(sid)

            hub._source_items = items_then_message
            with self.assertRaises(RuntimeError):
                await hub.handoff(CHILD, "gemini", mode="default")

            hub.delivery.send.assert_awaited_once()
            self.assertEqual(hub.delivery.send.await_args.args[0], CHILD)
            self.assertNotIn(CHILD, hub._handing_off)
            self.assertIsNone((hub.prefs.get(CHILD) or {}).get("handedOffTo"))
            # Aborted handoff discards the half-created orphan target session.
            self.assertNotIn(NEW, hub.harnesses.records)


class ReloadWaitTest(unittest.IsolatedAsyncioTestCase):
    async def test_failing_idle_check_does_not_end_the_wait(self) -> None:
        hub = Hub.__new__(Hub)
        hub.reload_pending = True
        hub.reload_since = 0.0
        hub.reload_ready = asyncio.Event()
        hub._working_saved = None
        hub._save_working = lambda working: None
        hub.broadcast_global = AsyncMock()
        hub._reload_waiting_for = lambda: []
        calls = {"n": 0}

        def all_idle() -> bool:
            calls["n"] += 1
            if calls["n"] == 1:
                raise RuntimeError("transcript unreadable")
            return True

        hub._all_idle = all_idle
        await asyncio.wait_for(hub._reload_when_idle(), timeout=10)
        self.assertTrue(hub.reload_ready.is_set())


TOKEN = "h" * 32


class _TestDriverA(Driver):
    harness = "fake_a"
    capabilities = Capabilities(steer=True, effort_switch="live", model_switch="live")
    compacted: list[str] = []

    def __init__(self, *, fake_a_bin: str | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)

    @property
    def pid(self) -> int | None:
        return None

    def mount_tools(self, server: Any) -> list[str]:
        return [server.command, *server.args]

    def modes(self) -> list[Mode]:
        return [Mode("ask", "问", "ask"), Mode("go", "全开", "full")]

    async def compact(self, args: str) -> None:
        self.compacted.append(args)

    async def start(self) -> None:
        self.session_id = self.session_id or str(uuidlib.uuid4())
        self.model = self.model or "model-a"
        self.effort = self.effort or "xhigh"
        self.mode = self.mode or "go"
        self.alive = self.ready = True
        await self.emit_state()

    async def stop(self) -> None:
        self.alive = False
        await self.emit({"ev": "exit", "code": 0, "stderr": []})

    async def send(self, text: str, images: list[dict[str, Any]] | None = None, uuid: str | None = None) -> None:
        n = len(self.items.items)
        self.items.put(user_item(f"u{n}", text, uuid=uuid))
        self.items.put(assistant_item(f"a{n}", [{"type": "text", "text": f"A回复:{text}"}], model=self.model))
        await self.flush()
        result = self.turn_finished("success")
        await self.emit({"ev": "result", "result": result, "text": self.last_assistant_text()})
        await self.emit_state()

    async def interrupt(self) -> None:
        return None


class _TestDriverB(_TestDriverA):
    harness = "fake_b"

    def __init__(self, *, fake_b_bin: str | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)

    async def start(self) -> None:
        self.session_id = self.session_id or str(uuidlib.uuid4())
        self.model = self.model or "model-b"
        self.effort = None
        self.mode = self.mode or "go"
        self.alive = self.ready = True
        await self.emit_state()


class _FakeSeededDshDriver(DshDriver):
    """Simulates DSH native seed import populating `driver.items` on `start()` and creating a DSH session log."""

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._fake_dsh_root: Path = Path(self.cwd) / ".fake_dsh_sessions"

    def log_path(self) -> Path | None:
        if not self.session_id:
            return None
        found = sorted(self._fake_dsh_root.glob(f"proj/{self.session_id}/session.v1.jsonl"))
        return found[-1] if found else None

    async def seed_history(self, messages: list[dict[str, str]]) -> bool:
        assert self.session_id
        folder = self._fake_dsh_root / "proj" / self.session_id
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "session.v1.jsonl").write_text(
            "\n".join(json.dumps(m, ensure_ascii=False) for m in messages) + "\n",
            encoding="utf-8",
        )
        return True

    async def load_history(self) -> None:
        path = self.log_path()
        self.items.clear()
        if path is not None:
            for idx, line in enumerate(path.read_text(encoding="utf-8").splitlines()):
                if not line.strip():
                    continue
                msg = json.loads(line)
                if msg["role"] == "user":
                    self.items.put(user_item(f"seed-u{idx}", msg["text"]))
                else:
                    self.items.put(assistant_item(f"seed-a{idx}", [{"type": "text", "text": msg["text"]}]))

    async def start(self) -> None:
        self.session_id = self.session_id or str(uuidlib.uuid4())
        if self.log_path() is not None:
            await self.load_history()
        self.alive = self.ready = True
        await self.emit_state()

    async def stop(self) -> None:
        self.alive = False
        await self.emit({"ev": "exit", "code": 0, "stderr": []})


class UnusedHandoffUnwindIntegrationTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-unwind-"))
        self.workspace = self.tmp / "work"
        self.workspace.mkdir()
        self._orig_targets = handoff.TARGETS
        self._orig_dsh = harnesses_mod.HARNESSES.get("dsh")

        for hid, cls, arg in (("fake_a", _TestDriverA, "fake_a_bin"), ("fake_b", _TestDriverB, "fake_b_bin")):
            harnesses_mod.HARNESSES[hid] = harnesses_mod.HarnessSpec(
                id=hid, name=hid.upper(), label=hid.upper(), bin="sh", driver=cls, arg=arg,
                native_provider="deepseek", resume_command=None, handoff="first-message", fork="copy",
                commands={"compact": "method:compact"},
                modes={"readonly": "ask", "ask": "ask", "edits": "ask", "auto": "go", "full": "go"},
                tools="mcp",
            )
            self.addCleanup(harnesses_mod.HARNESSES.pop, hid, None)

        assert self._orig_dsh is not None
        harnesses_mod.HARNESSES["dsh"] = harnesses_mod.HarnessSpec(
            **{**self._orig_dsh.__dict__, "bin": "sh", "driver": _FakeSeededDshDriver}
        )
        self.addCleanup(self._restore_globals)

        handoff.TARGETS = (*handoff.TARGETS, "fake_a", "fake_b")
        self.cfg = Config(
            workspace_root=self.tmp, claude_home=self.tmp / "claude", claude_bin="claude",
            state_dir=self.tmp / "state", socket_path=self.tmp / "runner.sock",
            browser_enabled=False, token=TOKEN,
        )
        self.app = build_app(self.cfg)
        self.hub: Hub = self.app[HUB]
        # Avoid spawning real `claude` binaries when handing off to Claude in tests.
        self.hub.ensure_process = AsyncMock()
        self.hub.stop_process = AsyncMock()
        self.hub.credentials.set_key("deepseek", "sk-test-deepseek")
        self.client = TestClient(TestServer(self.app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    def _restore_globals(self) -> None:
        handoff.TARGETS = self._orig_targets
        if self._orig_dsh is not None:
            harnesses_mod.HARNESSES["dsh"] = self._orig_dsh

    async def call(self, method: str, path: str, body: Any = None, status: int = 200) -> Any:
        resp = await self.client.request(method, f"/v1/{path}", json=body, headers={"Authorization": f"Bearer {TOKEN}"})
        data = await resp.json() if resp.content_type == "application/json" else await resp.text()
        self.assertEqual(resp.status, status, data)
        return data

    async def test_bounce_back_without_new_message_restores_original_session_and_metadata(self) -> None:
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "第一轮问题", "permissionMode": "go",
        })
        sid_a = created["sessionId"]
        self.assertEqual(self.hub.harnesses.records[sid_a]["effort"], "xhigh")

        # Attach rich session-bound state onto sid_a before switching.
        child_sid = "99999999-9999-4999-8999-999999999999"
        self.hub.prefs.remember(child_sid, subagentOf=sid_a, subagentTask="查日志")
        self.hub.subagent_watcher._pending[child_sid] = {
            "parent": sid_a, "header": "", "text": "子代理完成", "key": "k1",
            "is_exit_error": False, "attempts": 0, "next_at": time.time() + 60, "created_at": time.time(),
        }
        self.hub.memory.write(sid_a, str(self.workspace), "session", "目标", "保持原会话")
        note, _ = await self.hub.notes.upsert(sid_a, "跟进原会话", title="Working")
        await self.hub.task_status.set_status(sid_a, "working", "正在开发")
        pairing = self.hub.nodes.create_pairing(session_id=sid_a)

        # Switch fake_a -> fake_b.
        moved = await self.call("POST", f"sessions/{sid_a}/handoff", {"harness": "fake_b"})
        sid_b = moved["sessionId"]
        self.assertNotEqual(sid_b, sid_a)
        self.assertEqual(self.hub.harnesses.records[sid_a]["handedOffTo"], sid_b)
        self.assertEqual(self.hub.notes.list()[0]["sessionId"], sid_b)
        self.assertEqual(self.hub.subagent_watcher._pending[child_sid]["parent"], sid_b)
        self.assertEqual(self.hub.nodes._pairings[pairing["code"]].session_id, sid_b)

        # User renames and toggles keepAlive while viewing sid_b, without sending any message.
        await self.call("POST", f"sessions/{sid_b}/rename", {"title": "改名后的会话"})
        await self.call("POST", f"sessions/{sid_b}/keep-alive", {"on": True})

        # Switch back fake_b -> fake_a without having sent a message: must return sid_a directly!
        restored = await self.call("POST", f"sessions/{sid_b}/handoff", {"harness": "fake_a"})
        self.assertEqual(restored["sessionId"], sid_a)

        # Unused shell sid_b is completely gone; sid_a is restored with original settings + updated title/keepAlive.
        self.assertNotIn(sid_b, self.hub.harnesses.records)
        self.assertFalse((self.hub.harnesses.cache_dir / f"{sid_b}.imported.json").exists())
        listed = {s["sessionId"]: s for s in (await self.call("GET", "sessions"))["sessions"]}
        self.assertIn(sid_a, listed)
        self.assertNotIn(sid_b, listed)
        self.assertIsNone(listed[sid_a]["handedOffTo"])
        self.assertEqual(listed[sid_a]["effort"], "xhigh")
        self.assertEqual(listed[sid_a]["permissionMode"], "go")
        self.assertEqual(listed[sid_a]["title"], "改名后的会话")
        self.assertTrue(listed[sid_a]["keepAlive"])

        # Transcript has no extra handoff divider notices stacked onto sid_a.
        items = (await self.call("GET", f"sessions/{sid_a}/items"))["items"]
        self.assertFalse(any(i.get("subtype") == "handoff" for i in items))
        self.assertEqual([i["kind"] for i in items], ["user", "assistant"])

        # Every session-bound link moved cleanly back to sid_a.
        self.assertEqual((self.hub.prefs.get(child_sid) or {}).get("subagentOf"), sid_a)
        self.assertEqual(self.hub.subagent_watcher._pending[child_sid]["parent"], sid_a)
        self.assertEqual([r["title"] for r in self.hub.memory.rows(sid_a, str(self.workspace))], ["目标"])
        self.assertEqual(self.hub.notes.get(note["id"])["sessionId"], sid_a)
        self.assertEqual((self.hub.task_status.view(sid_a) or {}).get("status"), "working")
        self.assertEqual(self.hub.nodes._pairings[pairing["code"]].session_id, sid_a)

    async def test_multihop_zero_message_switches_across_claude_and_seeded_cold_dsh(self) -> None:
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "多跳起点",
        })
        sid_a = created["sessionId"]

        # Hop 1: fake_a -> fake_b (0 messages)
        sid_b = (await self.call("POST", f"sessions/{sid_a}/handoff", {"harness": "fake_b"}))["sessionId"]
        # Hop 2: fake_b -> claude (0 messages) — unwinds sid_b and hands off straight from sid_a
        sid_c = (await self.call("POST", f"sessions/{sid_b}/handoff", {"harness": "claude"}))["sessionId"]
        self.assertNotIn(sid_b, self.hub.harnesses.records)
        self.assertEqual(self.hub.harnesses.records[sid_a]["handedOffTo"], sid_c)
        self.assertEqual((self.hub.prefs.get(sid_c) or {}).get("handoffFrom"), sid_a)
        claude_items = (await self.call("GET", f"sessions/{sid_c}/items"))["items"]
        self.assertEqual(sum(1 for i in claude_items if i.get("subtype") == "handoff"), 1)

        # Hop 3: claude -> dsh (dsh-seed populates driver.items, then we stop it to simulate idle reaping)
        sid_d = (await self.call("POST", f"sessions/{sid_c}/handoff", {"harness": "dsh"}))["sessionId"]
        self.assertIsNone(self.hub.store.get(sid_c))
        self.assertFalse(self.hub._handoff_file(sid_c).exists())
        self.assertEqual(self.hub.harnesses.records[sid_a]["handedOffTo"], sid_d)
        self.assertEqual(self.hub.harnesses.records[sid_d]["handoffFrom"], sid_a)
        dsh_log = self.hub.harnesses.drivers[sid_d].log_path()
        self.assertIsNotNone(dsh_log)
        self.assertGreater(len(self.hub.harnesses.drivers[sid_d].items.items), 0)
        await self.hub.harnesses.stop(sid_d)  # cold seeded DSH session on disk

        # Hop 4: cold dsh -> fake_a (0 own messages) — restores original sid_a and cleans DSH seed dir!
        restored = (await self.call("POST", f"sessions/{sid_d}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertEqual(restored, sid_a)
        self.assertNotIn(sid_d, self.hub.harnesses.records)
        assert dsh_log is not None
        self.assertFalse(dsh_log.parent.exists())
        listed_ids = [s["sessionId"] for s in (await self.call("GET", "sessions"))["sessions"]]
        self.assertEqual(listed_ids, [sid_a])

    async def test_legacy_preexisting_multihop_chain_on_disk_unwinds_to_anchor(self) -> None:
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "存量会话锚点",
        })
        u0 = created["sessionId"]
        base_items = self.hub.harnesses.items(u0)

        # Simulate a pre-existing 3-hop empty bounce chain written before this feature existed.
        self.hub.harnesses.cache_dir.mkdir(parents=True, exist_ok=True)
        u1, u2, u3 = (str(uuidlib.uuid4()) for _ in range(3))
        now = time.time()
        self.hub.harnesses.records[u0]["handedOffTo"] = u1
        for uid, h, prev, nxt in (
            (u1, "fake_b", u0, u2),
            (u2, "fake_a", u1, u3),
            (u3, "fake_b", u2, None),
        ):
            rec: dict[str, Any] = {
                "id": uid, "harness": h, "cwd": str(self.workspace),
                "createdAt": now, "updatedAt": now, "promptCount": 1,
                "handoffFrom": prev, "mode": "go",
            }
            if nxt:
                rec["handedOffTo"] = nxt
            self.hub.harnesses.records[uid] = rec
            shown = handoff.display_items(base_items, prev, h)
            (self.hub.harnesses.cache_dir / f"{uid}.imported.json").write_text(
                json.dumps({"items": shown}, ensure_ascii=False), encoding="utf-8",
            )
            base_items = shown
        self.hub.harnesses._save()

        restored = (await self.call("POST", f"sessions/{u3}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertEqual(restored, u0)
        for uid in (u1, u2, u3):
            self.assertNotIn(uid, self.hub.harnesses.records)
        self.assertIsNone(self.hub.harnesses.records[u0].get("handedOffTo"))

    async def test_startup_collapses_same_harness_empty_bounce_chain_but_keeps_cross_harness_tip(self) -> None:
        # 1. A pre-reload chain ending back on the anchor's harness (fake_a -> fake_b -> fake_a) auto-collapses on startup.
        u0 = (await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "已有长历史锚点",
        }))["sessionId"]
        base_items = self.hub.harnesses.items(u0)
        self.hub.harnesses.cache_dir.mkdir(parents=True, exist_ok=True)
        u1, u2 = str(uuidlib.uuid4()), str(uuidlib.uuid4())
        now = time.time()
        self.hub.harnesses.records[u0]["handedOffTo"] = u1
        for uid, h, prev, nxt in ((u1, "fake_b", u0, u2), (u2, "fake_a", u1, None)):
            rec: dict[str, Any] = {
                "id": uid, "harness": h, "cwd": str(self.workspace),
                "createdAt": now, "updatedAt": now, "promptCount": 1,
                "handoffFrom": prev, "mode": "go",
            }
            if nxt:
                rec["handedOffTo"] = nxt
            self.hub.harnesses.records[uid] = rec
            shown = handoff.display_items(base_items, prev, h)
            (self.hub.harnesses.cache_dir / f"{uid}.imported.json").write_text(
                json.dumps({"items": shown}, ensure_ascii=False), encoding="utf-8",
            )
            base_items = shown
        child = "88888888-8888-4888-8888-888888888888"
        self.hub.prefs.remember(child, subagentOf=u2, subagentTask="子任务")

        # 2. A session that switched to a DIFFERENT harness (fake_a -> fake_b) and awaits input stays on fake_b.
        v0 = (await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "另一条会话",
        }))["sessionId"]
        v1 = (await self.call("POST", f"sessions/{v0}/handoff", {"harness": "fake_b"}))["sessionId"]

        await self.hub._collapse_redundant_handoffs()

        self.assertIsNone(self.hub.harnesses.records[u0].get("handedOffTo"))
        self.assertEqual(self.hub.harnesses.records[u0]["effort"], "xhigh")
        self.assertNotIn(u1, self.hub.harnesses.records)
        self.assertNotIn(u2, self.hub.harnesses.records)
        self.assertEqual((self.hub.prefs.get(child) or {}).get("subagentOf"), u0)
        # Cross-harness empty shell v1 was intentionally chosen by the user and stays active.
        self.assertIn(v1, self.hub.harnesses.records)
        self.assertEqual(self.hub.harnesses.records[v0]["handedOffTo"], v1)

    async def test_sending_message_or_command_on_intermediate_session_creates_new_session(self) -> None:
        # 1. Sending a real message on intermediate harness session must preserve it and create a new session.
        sid_a = (await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "第一句",
        }))["sessionId"]
        sid_b = (await self.call("POST", f"sessions/{sid_a}/handoff", {"harness": "fake_b"}))["sessionId"]
        await self.call("POST", f"sessions/{sid_b}/messages", {"text": "在B里发的新消息"})
        sid_a2 = (await self.call("POST", f"sessions/{sid_b}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertNotEqual(sid_a2, sid_a)
        self.assertIn(sid_b, self.hub.harnesses.records)
        self.assertEqual(self.hub.harnesses.records[sid_b]["handedOffTo"], sid_a2)
        items_a2 = (await self.call("GET", f"sessions/{sid_a2}/items"))["items"]
        texts = [i.get("text") or "".join(b.get("text", "") for b in i.get("blocks") or ()) for i in items_a2]
        self.assertTrue(any("在B里发的新消息" in t for t in texts))

        # 2. Running a universal slash command on intermediate session also counts as activity.
        sid_b2 = (await self.call("POST", f"sessions/{sid_a2}/handoff", {"harness": "fake_b"}))["sessionId"]
        await self.call("POST", f"sessions/{sid_b2}/messages", {"text": "/compact 保留结论"})
        sid_a3 = (await self.call("POST", f"sessions/{sid_b2}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertNotEqual(sid_a3, sid_a2)
        self.assertIn(sid_b2, self.hub.harnesses.records)

        # 3. Non-handoff record appended to a Claude intermediate transcript also prevents unwinding.
        sid_c = (await self.call("POST", f"sessions/{sid_a3}/handoff", {"harness": "claude"}))["sessionId"]
        c_path = handoff.claude_project_dir(self.cfg.projects_dir, str(self.workspace)) / f"{sid_c}.jsonl"
        with c_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps({
                "type": "user", "uuid": str(uuidlib.uuid4()), "sessionId": sid_c,
                "cwd": str(self.workspace), "timestamp": "2026-12-28T00:00:00.000Z",
                "message": {"role": "user", "content": "Claude里的新提问"},
            }, ensure_ascii=False) + "\n")
        self.hub.store.refresh()
        sid_a4 = (await self.call("POST", f"sessions/{sid_c}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertNotEqual(sid_a4, sid_a3)
        self.assertIsNotNone(self.hub.store.get(sid_c))

    async def test_same_harness_compaction_rollover_is_never_unwound(self) -> None:
        sid_a = (await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "压缩前长对话",
        }))["sessionId"]
        sid_compact = await self.hub.handoff(sid_a, "fake_a", compact=True)
        self.assertNotEqual(sid_compact, sid_a)

        # Switching sid_compact -> fake_b -> fake_a without messages stops at sid_compact, never sid_a.
        sid_b = (await self.call("POST", f"sessions/{sid_compact}/handoff", {"harness": "fake_b"}))["sessionId"]
        restored = (await self.call("POST", f"sessions/{sid_b}/handoff", {"harness": "fake_a"}))["sessionId"]
        self.assertEqual(restored, sid_compact)
        self.assertEqual(self.hub.harnesses.records[sid_a]["handedOffTo"], sid_compact)

    async def test_failed_third_hop_leaves_current_unused_shell_intact(self) -> None:
        sid_a = (await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake_a", "text": "失败回滚测试",
        }))["sessionId"]
        sid_b = (await self.call("POST", f"sessions/{sid_a}/handoff", {"harness": "fake_b"}))["sessionId"]

        with patch.object(self.hub.harnesses, "set_imported", AsyncMock(side_effect=RuntimeError("boom"))):
            with self.assertRaises(RuntimeError):
                await self.hub.handoff(sid_b, "dsh")

        # sid_b remains the active continuation of sid_a when the hop to dsh fails.
        self.assertIn(sid_b, self.hub.harnesses.records)
        self.assertEqual(self.hub.harnesses.records[sid_a]["handedOffTo"], sid_b)
        self.assertEqual(self.hub.final_handoff_target(sid_a), sid_b)


if __name__ == "__main__":
    unittest.main()
