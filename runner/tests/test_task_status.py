"""Tests for session task status management and the 15-minute interrupted reminder."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any

import aiohttp
from aiohttp import web

from riesz_runner import harnesses as harnesses_mod
from riesz_runner import tools as tools_mod
from riesz_runner.config import Config, load_env_file
from riesz_runner.server import HUB, build_app
from riesz_runner.task_status import (
    DEFAULT_REMINDER_TEMPLATE,
    MAX_REASON_CHARS,
    TaskStatusError,
    TaskStatusManager,
    normalize_reason,
    normalize_status,
    render_reminder,
)
from tests.test_harnesses import TOKEN, FakeDriver
from tests.test_tools import RELAY, Relay


class FakeDelivery:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []
        self.fail_with: Exception | None = None

    async def send(self, session_id: str, text: str, attachments: list[dict[str, Any]], message_uuid: str, **_: Any) -> dict[str, Any]:
        if self.fail_with is not None:
            raise self.fail_with
        self.sent.append((session_id, text, message_uuid))
        return {"uuid": message_uuid, "held": False}


class FakeHub:
    def __init__(self, state_dir: Path, *, reminder_minutes: int = 15, reminder_message: str = "") -> None:
        self.cfg = Config(
            workspace_root=state_dir,
            claude_home=state_dir / "claude",
            claude_bin="claude",
            state_dir=state_dir,
            socket_path=state_dir / "r.sock",
            token=TOKEN,
            task_interrupted_reminder_minutes=reminder_minutes,
            task_interrupted_reminder_message=reminder_message,
        )
        self.closing = False
        self.reload_ready = asyncio.Event()
        self.delivery = FakeDelivery()
        self.working: dict[str, bool | None] = {}
        self.handoff_map: dict[str, str] = {}
        self.global_events: list[dict[str, Any]] = []
        self.session_events: list[tuple[str, dict[str, Any]]] = []
        self.task_status: TaskStatusManager | None = None

    def final_handoff_target(self, sid: str) -> str:
        cur = sid
        while cur in self.handoff_map:
            cur = self.handoff_map[cur]
        return cur

    def session_working(self, sid: str) -> bool | None:
        return self.working.get(sid, False)

    def session_summary(self, sid: str) -> dict[str, Any]:
        return {"sessionId": sid, "taskStatus": self.task_status.view(sid) if self.task_status else None}

    def session_state(self, sid: str) -> dict[str, Any]:
        return {"alive": True, "busy": bool(self.working.get(sid)), "taskStatus": self.task_status.view(sid) if self.task_status else None}

    async def broadcast_global(self, event: dict[str, Any]) -> None:
        self.global_events.append(event)

    async def broadcast_session(self, sid: str, event: dict[str, Any]) -> None:
        self.session_events.append((sid, event))


class TaskStatusUnitTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-task-status-"))
        self.hub = FakeHub(self.tmp)
        self.mgr = TaskStatusManager(self.hub)  # type: ignore[arg-type]
        self.hub.task_status = self.mgr
        self.sid = "11111111-1111-1111-1111-111111111111"

    def test_validation_and_normalization(self) -> None:
        self.assertEqual(normalize_status("working"), "working")
        self.assertEqual(normalize_status("工作中"), "working")
        self.assertEqual(normalize_status("completed"), "completed")
        self.assertEqual(normalize_status("已完成"), "completed")
        self.assertEqual(normalize_status("interrupted"), "interrupted")
        self.assertEqual(normalize_status("未完成而中断"), "interrupted")
        with self.assertRaises(TaskStatusError):
            normalize_status("unknown")
        with self.assertRaises(TaskStatusError):
            normalize_reason("")
        with self.assertRaises(TaskStatusError):
            normalize_reason("   ")
        with self.assertRaises(TaskStatusError):
            normalize_reason("x" * (MAX_REASON_CHARS + 1))

    def test_env_file_utf8_double_quotes_and_template_rendering(self) -> None:
        env_path = self.tmp / ".env"
        env_path.write_text(
            'RUNNER_TASK_INTERRUPTED_REMINDER_MESSAGE="请重新阅读规则（原因：{reason}，{minutes}分钟）"\n',
            encoding="utf-8",
        )
        parsed = load_env_file(env_path)
        rendered = render_reminder(parsed["RUNNER_TASK_INTERRUPTED_REMINDER_MESSAGE"], minutes=15, reason="等待确认")
        self.assertEqual(rendered, "请重新阅读规则（原因：等待确认，15分钟）")
        # Default template stays generic and uncoupled from host-specific paths.
        self.assertIn("工作区与项目规则文档", DEFAULT_REMINDER_TEMPLATE)
        self.assertNotIn("/home/", DEFAULT_REMINDER_TEMPLATE)

    async def test_set_persist_and_reload(self) -> None:
        info = await self.mgr.set_status(self.sid, "working", "正在实现核心模块")
        self.assertEqual(info["status"], "working")
        self.assertEqual(info["label"], "工作中")
        self.assertEqual(info["reason"], "正在实现核心模块")
        self.assertIsNone(info["reminderAt"])

        reloaded = TaskStatusManager(self.hub)  # type: ignore[arg-type]
        got = reloaded.view(self.sid)
        self.assertIsNotNone(got)
        self.assertEqual(got["status"], "working")
        self.assertEqual(got["reason"], "正在实现核心模块")

    async def test_interrupted_auto_reminder_fires_once_and_never_repeats(self) -> None:
        info = await self.mgr.set_status(self.sid, "interrupted", "等待用户确认部署窗口")
        self.assertEqual(info["status"], "interrupted")
        self.assertIsNotNone(info["reminderAt"])

        # Before 15 minutes: no reminder.
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 14 * 60
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 0)

        # Past 15 minutes: sends exactly once.
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 16 * 60
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)
        sent_sid, sent_text, _ = self.hub.delivery.sent[0]
        self.assertEqual(sent_sid, self.sid)
        self.assertIn("15", sent_text)
        self.assertIn("等待用户确认部署窗口", sent_text)
        self.assertIsNotNone(self.mgr.view(self.sid)["nudgedAt"])
        self.assertIsNone(self.mgr.view(self.sid)["reminderAt"])

        # Subsequent ticks never repeat.
        await self.mgr._tick()
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)

        # Updating reason while staying in interrupted still does NOT reset nudgedAt or repeat.
        await self.mgr.set_status(self.sid, "interrupted", "复核后确认仍需等待用户")
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)

        # Leaving interrupted -> working -> interrupted starts a fresh episode.
        await self.mgr.set_status(self.sid, "working", "继续推进另一部分")
        await self.mgr.set_status(self.sid, "interrupted", "遇到新的阻塞点")
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 16 * 60
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 2)
        self.assertIn("遇到新的阻塞点", self.hub.delivery.sent[1][1])

    async def test_user_message_suppresses_stale_reminder_and_allows_future_episode(self) -> None:
        await self.mgr.set_status(self.sid, "interrupted", "等待用户输入")
        await self.mgr.on_user_message(self.sid)
        self.assertIsNone(self.mgr.view(self.sid)["reminderAt"])

        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 20 * 60
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 0)

        # If the agent enters interrupted again after the user's reply, that is a new episode.
        await self.mgr.set_status(self.sid, "interrupted", "新问题需要再次确认")
        self.assertIsNotNone(self.mgr.view(self.sid)["reminderAt"])
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 20 * 60
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)

    async def test_busy_session_defers_until_idle_and_stopped_session_still_wakes(self) -> None:
        await self.mgr.set_status(self.sid, "interrupted", "等待审核")
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 20 * 60
        self.hub.working[self.sid] = True
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 0)

        # Stopped (None) means runner can transparently resume it via delivery.send.
        self.hub.working[self.sid] = None
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)

    async def test_transient_retry_and_permanent_drop(self) -> None:
        await self.mgr.set_status(self.sid, "interrupted", "暂缓")
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 20 * 60
        self.hub.delivery.fail_with = RuntimeError("temporary transport error")
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 0)
        self.assertEqual(self.mgr._items[self.sid]["retryCount"], 1)
        self.assertIsNotNone(self.mgr._items[self.sid]["nextRetryAt"])

        # Backoff not elapsed yet.
        await self.mgr._tick()
        self.assertEqual(self.mgr._items[self.sid]["retryCount"], 1)

        # Backoff elapsed and delivery recovers -> succeeds once.
        self.mgr._items[self.sid]["nextRetryAt"] = time.time() - 1
        self.hub.delivery.fail_with = None
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)

        # Permanent error suppresses immediately without further retries.
        sid2 = "22222222-2222-2222-2222-222222222222"
        await self.mgr.set_status(sid2, "interrupted", "目录已删")
        self.mgr._items[sid2]["interruptedAt"] = time.time() - 20 * 60
        self.hub.delivery.fail_with = RuntimeError("working directory no longer exists")
        await self.mgr._tick()
        self.assertTrue(self.mgr._items[sid2]["reminderSuppressed"])

    async def test_reassign_across_handoff_and_disabled_threshold(self) -> None:
        new_sid = "33333333-3333-3333-3333-333333333333"
        await self.mgr.add_checklist_item(self.sid, "回归测试", description="跑通全量测试")
        await self.mgr.set_status(self.sid, "interrupted", "切换工具前中断")
        self.mgr._items[self.sid]["interruptedAt"] = time.time() - 20 * 60
        self.hub.handoff_map[self.sid] = new_sid
        moved = await self.mgr.reassign(self.sid, new_sid)
        self.assertTrue(moved)
        self.assertEqual(self.mgr.view(new_sid)["reason"], "切换工具前中断")
        self.assertEqual([it["title"] for it in self.mgr.get_checklist(new_sid)], ["信息真实性核对", "回归测试"])
        await self.mgr._tick()
        self.assertEqual(len(self.hub.delivery.sent), 1)
        self.assertEqual(self.hub.delivery.sent[0][0], new_sid)

        # Disabled when threshold is 0.
        hub_off = FakeHub(self.tmp / "off", reminder_minutes=0)
        mgr_off = TaskStatusManager(hub_off)  # type: ignore[arg-type]
        hub_off.task_status = mgr_off
        await mgr_off.set_status(self.sid, "interrupted", "关闭提醒")
        mgr_off._items[self.sid]["interruptedAt"] = time.time() - 3600
        await mgr_off._tick()
        self.assertEqual(len(hub_off.delivery.sent), 0)

    async def test_default_checklist_crud_and_mandatory_completion_gate(self) -> None:
        # Default factual-verification item exists automatically.
        initial = self.mgr.get_checklist(self.sid)
        self.assertEqual(len(initial), 1)
        self.assertEqual(initial[0]["id"], "fact_check")
        self.assertEqual(initial[0]["title"], "信息真实性核对")
        self.assertIn("真实的证据", initial[0]["description"])

        # Add, update, and persist checklist items.
        added = await self.mgr.add_checklist_item(self.sid, "运行单测", description="全部通过")
        self.assertEqual(added["id"], "c1")
        updated = await self.mgr.update_checklist_item(self.sid, "c1", description="全部通过且无报错")
        self.assertEqual(updated["description"], "全部通过且无报错")

        # Attempting to mark completed without checklist_completions is rejected and keeps previous status.
        await self.mgr.set_status(self.sid, "working", "开发中")
        with self.assertRaises(TaskStatusError) as ctx:
            await self.mgr.set_status(self.sid, "completed", "做完了")
        self.assertIn("fact_check", str(ctx.exception))
        self.assertIn("c1", str(ctx.exception))
        self.assertEqual(self.mgr.view(self.sid)["status"], "working")

        # Partial or blank completion is still rejected.
        with self.assertRaises(TaskStatusError) as ctx:
            await self.mgr.set_status(
                self.sid,
                "completed",
                "做完了",
                checklist_completions=[
                    {"id": "fact_check", "how": "逐项核对了命令输出"},
                    {"id": "c1", "how": "   "},
                ],
            )
        self.assertIn("c1", str(ctx.exception))
        self.assertEqual(self.mgr.view(self.sid)["status"], "working")

        # Unknown checklist ID is rejected.
        with self.assertRaises(TaskStatusError):
            await self.mgr.set_status(
                self.sid,
                "completed",
                "做完了",
                checklist_completions=[
                    {"id": "fact_check", "how": "核对完毕"},
                    {"id": "c1", "how": "单测全绿"},
                    {"id": "ghost", "how": "不存在"},
                ],
            )

        # Answering every item succeeds and persists structured completions across reload.
        done = await self.mgr.set_status(
            self.sid,
            "completed",
            "全部完成",
            checklist_completions=[
                {"id": "fact_check", "how": "所有结论均核对真实命令输出"},
                {"id": "c1", "how": "运行 unittest 282 项全绿"},
            ],
        )
        self.assertEqual(done["status"], "completed")
        self.assertEqual(len(done["checklistCompletions"]), 2)
        self.assertEqual(done["checklistCompletions"][0]["id"], "fact_check")

        reloaded = TaskStatusManager(self.hub)  # type: ignore[arg-type]
        self.assertEqual(len(reloaded.view(self.sid)["checklistCompletions"]), 2)

        # The default standard can be neither removed nor changed: the list is never empty, so a completion is never free.
        with self.assertRaises(TaskStatusError):
            await reloaded.remove_checklist_item(self.sid, "fact_check")
        with self.assertRaises(TaskStatusError):
            await reloaded.update_checklist_item(self.sid, "fact_check", title="改掉")
        await reloaded.remove_checklist_item(self.sid, "c1")
        reloaded2 = TaskStatusManager(self.hub)  # type: ignore[arg-type]
        self.assertEqual([it["id"] for it in reloaded2.get_checklist(self.sid)], ["fact_check"])

        # Nothing stays checked: every later completion answers every standard again.
        await reloaded2.set_status(self.sid, "working", "下一个任务")
        self.assertEqual(reloaded2.view(self.sid)["checklistCompletions"], [])
        with self.assertRaises(TaskStatusError) as again:
            await reloaded2.set_status(self.sid, "completed", "又做完了")
        self.assertIn("fact_check", str(again.exception))
        with self.assertRaises(TaskStatusError):
            await reloaded2.set_status(self.sid, "completed", "已经完成的任务再次标记完成也要重答")
        done_again = await reloaded2.set_status(self.sid, "completed", "这次也逐条核对了",
                                                checklist_completions=[{"id": "fact_check", "how": "这次的结论都对照了命令输出"}])
        self.assertEqual(done_again["checklistCompletions"][0]["how"], "这次的结论都对照了命令输出")
        with self.assertRaises(TaskStatusError):
            await reloaded2.set_status(self.sid, "completed", "完成后再标一次完成，不带说明")

    async def test_stored_checklist_without_the_default_gets_it_back(self):
        """A list saved before the default became fixed (with it removed) still has it on load."""
        import json as _json
        self.hub.cfg.state_dir.mkdir(parents=True, exist_ok=True)
        (self.hub.cfg.state_dir / "task_status.json").write_text(_json.dumps({
            "statuses": {}, "checklists": {self.sid: {"initialized": True, "items": [
                {"id": "c1", "title": "界面实测", "description": "", "default": False}]}}}), encoding="utf-8")
        mgr = TaskStatusManager(self.hub)  # type: ignore[arg-type]
        self.assertEqual([it["id"] for it in mgr.get_checklist(self.sid)], ["fact_check", "c1"])
        with self.assertRaises(TaskStatusError):
            await mgr.set_status(self.sid, "completed", "只答了自己加的",
                                 checklist_completions=[{"id": "c1", "how": "截图核对"}])


class TaskStatusMcpAndApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-task-mcp-"))
        self.workspace = self.tmp / "work"
        self.workspace.mkdir()
        harnesses_mod.HARNESSES["fake"] = harnesses_mod.HarnessSpec(
            id="fake", name="Fake", label="Fake", bin="sh", driver=FakeDriver, arg="fake_bin", native_provider="deepseek",
            resume_command=None, handoff="first-message", fork="copy", commands={"compact": "method:compact"},
            modes={"readonly": "ask", "ask": "ask", "edits": "ask", "auto": "go", "full": "go"}, tools="mcp")
        self.addCleanup(harnesses_mod.HARNESSES.pop, "fake", None)
        self.socket = self.tmp / "r.sock"
        self.cfg = Config(workspace_root=self.tmp, claude_home=self.tmp / "claude", claude_bin="claude",
                          state_dir=self.tmp / "state", socket_path=self.socket, browser_enabled=False, token=TOKEN)
        self.app = build_app(self.cfg)
        self.site_runner = web.AppRunner(self.app)
        await self.site_runner.setup()
        await web.UnixSite(self.site_runner, str(self.socket)).start()
        self.addAsyncCleanup(self.site_runner.cleanup)
        self.http = aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(self.socket)))
        self.addAsyncCleanup(self.http.close)

    async def api(self, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None) -> tuple[int, Any]:
        hdrs = {"Authorization": f"Bearer {TOKEN}", **(headers or {})}
        async with self.http.request(method, "http://runner/v1/" + path, json=body, headers=hdrs) as res:
            return res.status, await res.json()

    async def test_mcp_relay_and_http_api(self) -> None:
        status, created = await self.api("POST", "sessions", {"cwd": str(self.workspace), "harness": "fake", "text": "hi"})
        self.assertEqual(status, 200)
        sid = created["sessionId"]
        self.app[HUB].harnesses.drivers[sid].fake_pid = os.getpid()

        proc = await asyncio.create_subprocess_exec(
            sys.executable, "-I", str(RELAY), "--socket", str(self.socket),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        )
        try:
            relay = Relay(proc)
            await relay.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})
            listed = (await relay.request("tools/list"))["result"]["tools"]
            names = {t["name"] for t in listed}
            self.assertIn("task_status_set", names)
            self.assertIn("task_status_get", names)
            self.assertIn("task_checklist_list", names)
            self.assertIn("task_checklist_add", names)
            self.assertIn("task_checklist_update", names)
            self.assertIn("task_checklist_remove", names)

            text, is_err = await relay.call("task_checklist_list")
            self.assertFalse(is_err)
            self.assertIn("fact_check", text)
            self.assertIn("信息真实性核对", text)

            text, is_err = await relay.call("task_checklist_add", title="前端构建", description="tsc 与 vite build 通过")
            self.assertFalse(is_err)
            self.assertIn("[c1]", text)

            text, is_err = await relay.call("task_checklist_update", id="c1", description="含真机验证")
            self.assertFalse(is_err)
            self.assertIn("含真机验证", text)

            # Completing without checklist_completions fails repeatedly until every item is answered.
            text, is_err = await relay.call("task_status_set", status="completed", reason="完成了")
            self.assertTrue(is_err)
            self.assertIn("fact_check", text)
            self.assertIn("c1", text)

            text, is_err = await relay.call(
                "task_status_set",
                status="completed",
                reason="全部验收通过",
                checklist_completions=[
                    {"id": "fact_check", "how": "全部数据均核实命令输出"},
                    {"id": "c1", "how": "构建与 Chrome 实测通过"},
                ],
            )
            self.assertFalse(is_err)
            self.assertIn("已完成", text)
            self.assertIn("本次验收说明", text)

            text, is_err = await relay.call("task_checklist_remove", id="c1")
            self.assertFalse(is_err)
            status, cl_data = await self.api("GET", f"sessions/{sid}/task-checklist")
            self.assertEqual(status, 200)
            self.assertEqual([it["id"] for it in cl_data["items"]], ["fact_check"])

            text, is_err = await relay.call("task_status_get")
            self.assertFalse(is_err)
            self.assertIn("已完成", text)

            # Empty reason rejected.
            text, is_err = await relay.call("task_status_set", status="working", reason="   ")
            self.assertTrue(is_err)
            self.assertIn("reason", text)

            # Valid interrupted status persisted & visible in session state & HTTP endpoint (not in the list summary).
            text, is_err = await relay.call("task_status_set", status="interrupted", reason="等待用户提供凭证")
            self.assertFalse(is_err)
            self.assertIn("未完成而中断", text)
            self.assertIn("等待用户提供凭证", text)

            status, detail = await self.api("GET", f"sessions/{sid}")
            self.assertEqual(status, 200)
            self.assertNotIn("taskStatus", detail["session"])
            self.assertEqual(detail["state"]["taskStatus"]["reason"], "等待用户提供凭证")

            status, ts_data = await self.api("GET", f"sessions/{sid}/task-status")
            self.assertEqual(status, 200)
            self.assertEqual(ts_data["taskStatus"]["status"], "interrupted")

            # Web user message suppresses pending reminder.
            status, _ = await self.api("POST", f"sessions/{sid}/messages", {"text": "我回来了"}, headers={"X-Riesz-From": "web"})
            self.assertEqual(status, 200)
            status, ts_data = await self.api("GET", f"sessions/{sid}/task-status")
            self.assertEqual(status, 200)
            self.assertIsNone(ts_data["taskStatus"]["reminderAt"])

            # Clear via HTTP.
            status, cleared = await self.api("POST", f"sessions/{sid}/task-status", {"clear": True})
            self.assertEqual(status, 200)
            self.assertIsNone(cleared["taskStatus"])

            # Without a status the session state still carries the standards (the web app's task button shows them).
            status, detail = await self.api("GET", f"sessions/{sid}")
            self.assertEqual(status, 200)
            self.assertIsNone(detail["state"]["taskStatus"])
            self.assertEqual([it["id"] for it in detail["state"]["taskChecklist"]], ["fact_check"])
        finally:
            proc.stdin.close()
            await proc.wait()


if __name__ == "__main__":
    unittest.main()
