"""Sessions of other harnesses through the runner's own endpoints (harnesses.py, server.py), with a fake driver."""

from __future__ import annotations

import asyncio
import json
import tempfile
import time
import unittest
import uuid as uuidlib
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer

from riesz_runner import harnesses as harnesses_mod
from riesz_runner.config import Config
from riesz_runner.drivers.base import Capabilities, Driver, Mode, assistant_item, user_item
from riesz_runner.server import HUB, build_app

TOKEN = "t" * 32


class FakeDriver(Driver):
    """Answers every message with "echo: <text>"; "ask" asks a permission first, "question" asks a question."""

    harness = "fake"
    capabilities = Capabilities(steer=True, approve_for_session=True, user_questions=True)
    started = 0
    compacted: list[str] = []

    def __init__(self, *, fake_bin: str | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.fake_pid: int | None = None          # the process the runner takes as this session's harness

    @property
    def pid(self) -> int | None:
        return self.fake_pid

    def mount_tools(self, server: Any) -> list[str]:
        return [server.command, *server.args]

    async def compact(self, args: str) -> None:
        FakeDriver.compacted.append(args)

    def modes(self) -> list[Mode]:
        return [Mode("ask", "问", "ask"), Mode("go", "不问", "full")]

    async def start(self) -> None:
        FakeDriver.started += 1
        self.session_id = self.session_id or str(uuidlib.uuid4())
        self.mode = self.mode or "ask"
        self.alive = self.ready = True
        await self.emit_state()

    async def stop(self) -> None:
        self.cancel_permissions()
        self.alive = False
        await self.emit({"ev": "exit", "code": 0, "stderr": []})

    async def send(self, text: str, images: list[dict[str, Any]] | None = None, uuid: str | None = None) -> None:
        n = len(self.items.items)
        self.items.put(user_item(f"u{n}", text, uuid=uuid))
        self.turn_started()
        await self.flush()
        asyncio.get_running_loop().create_task(self._reply(text, n))

    async def _reply(self, text: str, n: int) -> None:
        answer = ""
        if text == "ask":
            got = await self.ask({"requestId": f"r{n}", "toolName": "Bash", "input": {"command": "ls"}})
            answer = f" allow={got['allow']} scope={got['scope']}"
        elif text == "question":
            got = await self.ask({"requestId": f"r{n}", "toolName": "AskUserQuestion",
                                  "input": {"questions": [{"id": "q1", "question": "哪个？", "options": [{"label": "甲"}, {"label": "乙"}]}]}})
            answer = f" answers={json.dumps(got['answers'], ensure_ascii=False)}"
        self.items.put(assistant_item(f"a{n}", [{"type": "text", "text": f"echo: {text}{answer}"}], model=self.model))
        await self.flush()
        result = self.turn_finished("success")
        await self.emit({"ev": "result", "result": result, "text": self.last_assistant_text()})
        await self.emit_state()

    async def interrupt(self) -> None:
        self.cancel_permissions()

    async def models(self) -> list[dict[str, Any]]:
        return [{"value": "fake-1", "displayName": "Fake 1"}]


class HarnessRoutesTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-harness-"))
        self.workspace = self.tmp / "work"
        self.workspace.mkdir()
        harnesses_mod.HARNESSES["fake"] = harnesses_mod.HarnessSpec(
            id="fake", name="Fake", label="Fake", bin="sh", driver=FakeDriver, arg="fake_bin", native_provider="deepseek",
            resume_command=None, handoff="first-message", fork="copy", commands={"compact": "method:compact"},
            modes={"readonly": "ask", "ask": "ask", "edits": "ask", "auto": "go", "full": "go"}, tools="mcp")
        self.addCleanup(harnesses_mod.HARNESSES.pop, "fake", None)
        self.cfg = Config(workspace_root=self.tmp, claude_home=self.tmp / "claude", claude_bin="claude",
                          state_dir=self.tmp / "state", socket_path=self.tmp / "runner.sock", browser_enabled=False, token=TOKEN)
        self.client = TestClient(TestServer(build_app(self.cfg)))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def call(self, method: str, path: str, body: Any = None, status: int = 200) -> Any:
        resp = await self.client.request(method, f"/v1/{path}", json=body, headers={"Authorization": f"Bearer {TOKEN}"})
        data = await resp.json() if resp.content_type == "application/json" else await resp.text()
        self.assertEqual(resp.status, status, data)
        return data

    async def until(self, predicate, what: str) -> None:
        deadline = time.time() + 5
        while not await predicate():
            if time.time() > deadline:
                self.fail(f"timed out waiting for {what}")
            await asyncio.sleep(0.02)

    async def texts(self, sid: str) -> list[str]:
        items = (await self.call("GET", f"sessions/{sid}/items"))["items"]
        return [i.get("text") or "".join(b.get("text", "") for b in i.get("blocks") or ()) for i in items]

    async def new_session(self, text: str = "hi") -> str:
        res = await self.call("POST", "sessions", {"cwd": str(self.workspace), "harness": "fake", "text": text})
        self.assertEqual(res["state"]["harness"], "fake")
        return res["sessionId"]

    async def test_lists_harnesses(self):
        listed = {h["id"]: h for h in (await self.call("GET", "harnesses"))["harnesses"]}
        self.assertIn("codex", listed)
        self.assertIn("dsh", listed)
        self.assertTrue(listed["fake"]["available"])
        self.assertEqual([m["id"] for m in listed["fake"]["modes"]], ["ask", "go"])

    async def test_agy_subscription_default_only_for_available_new_sessions(self):
        hub = self.client.server.app[HUB]
        catalog = [{"value": "original", "isDefault": True}, {"value": "preferred"}]
        route = "gemini:subscription"
        self.cfg.agy_default_model = "preferred"
        with patch.object(hub.credentials, "subscription", AsyncMock(return_value={"models": catalog})), \
                patch.object(hub.harnesses, "_env", AsyncMock(return_value={})):
            listed = await self.call("GET", f"harnesses/antigravity/models?route={route}")
            self.assertEqual([m["value"] for m in listed["models"] if m.get("isDefault")], ["preferred"])
            self.assertTrue(catalog[0]["isDefault"])  # keep the cached native catalog unchanged

            async def pick(model=None, sid=None, api=route):
                driver = await hub.harnesses._make("antigravity", cwd=str(self.workspace), session_id=sid,
                                                    route=api, model=model, effort=None, mode=None)
                return driver.model

            self.assertEqual(await pick(), "preferred")
            self.assertEqual(await pick("original"), "original")
            self.assertIsNone(await pick(sid="existing"))
            self.assertIsNone(await pick(api="gemini:key"))
            self.cfg.agy_default_model = "unavailable"
            self.assertIsNone(await pick())
            self.assertEqual(await hub.harnesses.models(harness="antigravity", route=route), catalog)

    async def test_existing_driver_full_mode_is_not_gated_by_the_bypass_switch(self):
        self.cfg.allow_bypass = False
        listed = {h["id"]: h for h in (await self.call("GET", "harnesses"))["harnesses"]}
        self.assertEqual([m["id"] for m in listed["fake"]["modes"]], ["ask", "go"])
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "fake", "text": "hi", "permissionMode": "go",
        })
        sid = created["sessionId"]
        detail = await self.call("GET", f"sessions/{sid}")
        self.assertEqual((detail["state"]["permissionMode"], [m["id"] for m in detail["state"]["modes"]]),
                         ("go", ["ask", "go"]))
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "ask"})
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "go"})
        self.assertEqual((await self.call("GET", f"sessions/{sid}"))["state"]["permissionMode"], "go")

    async def test_conversation(self):
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        sessions = (await self.call("GET", "sessions"))["sessions"]
        summary = next(s for s in sessions if s["sessionId"] == sid)
        self.assertEqual((summary["harness"], summary["promptCount"], summary["firstPrompt"]), ("fake", 1, "hi"))
        self.assertTrue(summary["live"]["hosted"])

        await self.call("POST", f"sessions/{sid}/messages", {"text": "again"})
        await self.until(lambda: self._has_text(sid, "echo: again"), "second reply")
        detail = await self.call("GET", f"sessions/{sid}")
        self.assertEqual(detail["session"]["promptCount"], 2)
        self.assertEqual([m["id"] for m in detail["state"]["modes"]], ["ask", "go"])

        await self.call("POST", f"sessions/{sid}/mode", {"mode": "go"})
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "acceptEdits"}, status=400)
        await self.call("POST", f"sessions/{sid}/model", {"model": "fake-2"})
        state = (await self.call("GET", f"sessions/{sid}"))["state"]
        self.assertEqual((state["permissionMode"], state["model"]), ("go", "fake-2"))
        self.assertEqual((await self.call("GET", f"sessions/{sid}/commands"))["models"][0]["value"], "fake-1")
        await self.call("POST", f"sessions/{sid}/fork", {}, status=409)
        await self.call("POST", f"sessions/{sid}/rename", {"title": "新名字"})
        self.assertEqual((await self.call("GET", f"sessions/{sid}"))["session"]["customTitle"], "新名字")

    async def test_full_mode_session_resumes_after_bypass_switch_is_turned_off(self):
        self.cfg.allow_bypass = True
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "go"})
        self.assertTrue((await self.call("POST", f"sessions/{sid}/stop"))["stopped"])
        self.cfg.allow_bypass = False
        before = FakeDriver.started
        await self.call("POST", f"sessions/{sid}/messages", {"text": "after restart"})
        self.assertEqual(FakeDriver.started, before + 1)
        await self.until(lambda: self._has_text(sid, "echo: after restart"), "reply after restoring an existing full-mode session")
        detail = await self.call("GET", f"sessions/{sid}")
        self.assertEqual((detail["state"]["permissionMode"], [m["id"] for m in detail["state"]["modes"]]),
                         ("go", ["ask", "go"]))

    async def test_full_mode_fork_handoff_keeps_native_full_mode_when_bypass_is_disabled(self):
        from unittest import mock
        from riesz_runner import handoff
        from riesz_runner.server import HUB
        self.cfg.allow_bypass = False
        sid = await self.new_session("earlier")
        await self.until(lambda: self._has_text(sid, "echo: earlier"), "first reply")
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "go"})
        hub = self.client.server.app[HUB]
        with mock.patch.object(handoff, "TARGETS", (*handoff.TARGETS, "fake")):
            new_id = await hub.handoff(sid, "fake", fork=True)
        self.assertNotEqual(new_id, sid)
        self.assertEqual(hub.harnesses.records[new_id]["mode"], "go")

    async def test_permission_for_the_session(self):
        sid = await self.new_session("ask")
        await self.until(lambda: self._pending(sid), "the permission request")
        rid = (await self.call("GET", f"sessions/{sid}"))["state"]["permissions"][0]["requestId"]
        await self.call("POST", f"sessions/{sid}/permissions/{rid}",
                        {"behavior": "allow", "updatedPermissions": [{"type": "session"}]})
        await self.until(lambda: self._has_text(sid, "echo: ask allow=True scope=session"), "the reply")
        await self.call("POST", f"sessions/{sid}/permissions/{rid}", {"behavior": "allow"}, status=409)

    async def test_question_answers_by_id(self):
        sid = await self.new_session("question")
        await self.until(lambda: self._pending(sid), "the question")
        rid = (await self.call("GET", f"sessions/{sid}"))["state"]["permissions"][0]["requestId"]
        await self.call("POST", f"sessions/{sid}/permissions/{rid}",
                        {"behavior": "allow", "updatedInput": {"answers": {"哪个？": "甲, 乙"}}})
        await self.until(lambda: self._has_text(sid, 'echo: question answers={"q1": ["甲", "乙"]}'), "the reply")

    async def test_stopped_session_keeps_its_conversation_and_resumes(self):
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        self.assertTrue((await self.call("POST", f"sessions/{sid}/stop"))["stopped"])
        state = (await self.call("GET", f"sessions/{sid}"))["state"]
        self.assertFalse(state["alive"])
        self.assertIn("echo: hi", await self.texts(sid))
        before = FakeDriver.started
        await self.call("POST", f"sessions/{sid}/messages", {"text": "back"})
        self.assertEqual(FakeDriver.started, before + 1)
        # The fake driver forgets on restart (a real one reads its history back).
        await self.until(lambda: self._has_text(sid, "echo: back"), "reply after resuming")

    async def test_websocket_snapshot(self):
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        ws = await self.client.ws_connect("/v1/ws", headers={"Authorization": f"Bearer {TOKEN}"})
        await ws.send_json({"op": "sub", "sessionId": sid})
        snap = json.loads((await ws.receive()).data)
        self.assertEqual((snap["ev"], snap["session"]["harness"]), ("snapshot", "fake"))
        self.assertEqual([i["kind"] for i in snap["items"]], ["user", "assistant"])
        await self.call("POST", f"sessions/{sid}/messages", {"text": "live"})
        kinds = set()
        deadline = time.time() + 5
        while not {"result", "state"} <= kinds and time.time() < deadline:
            kinds.add(json.loads((await ws.receive(timeout=5)).data)["ev"])
        self.assertTrue({"items", "state", "result"} <= kinds, kinds)
        await ws.close()

    async def test_system_messages_live_snapshot_and_pagination(self):
        from riesz_runner.server import HUB
        from riesz_runner.system_messages import SystemMessages

        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        hub = self.client.server.app[HUB]
        ws = await self.client.ws_connect("/v1/ws", headers={"Authorization": f"Bearer {TOKEN}"})
        await ws.send_json({"op": "sub", "sessionId": sid})
        snap = await ws.receive_json(timeout=5)
        self.assertNotEqual(snap["items"][0].get("origin"), "system")
        await hub.broadcast_session(sid, {"ev": "notice", "text": "retry", "level": "warning"})
        self.assertEqual((await ws.receive_json(timeout=5))["items"][0]["text"], "retry")
        text = "自动提醒" * 500
        await hub.delivery.send(sid, text, [], str(uuidlib.uuid4()))
        while True:
            event = await ws.receive_json(timeout=5)
            if event["ev"] == "items":
                break
        self.assertEqual(event["items"][0]["origin"], "system")
        await self.until(lambda: self._has_text(sid, "echo: " + text), "reply")
        hub.system_messages = SystemMessages(self.cfg.state_dir)
        await ws.send_json({"op": "sub", "sessionId": sid})
        while (snap := await ws.receive_json(timeout=5))["ev"] != "snapshot":
            pass
        self.assertEqual([i["kind"] for i in snap["items"]], ["user", "assistant", "notice", "user", "assistant"])
        self.assertEqual(snap["items"][3]["text"], text)
        self.assertEqual(snap["items"][3]["origin"], "system")
        replay = {**snap["items"][3], "uuid": None, "origin": "user"}
        repeated = {**replay, "seq": replay["seq"] + 2}
        self.assertEqual([it["origin"] for it in hub.system_messages.annotate(sid, [replay, repeated])],
                         ["system", "user"])
        last = await self.call("GET", f"sessions/{sid}/items?limit=2")
        older = await self.call("GET", f"sessions/{sid}/items?limit=2&before={last['items'][0]['seq']}")
        self.assertEqual(older["items"] + last["items"], snap["items"])
        await ws.close()

    async def test_overflow_closes_socket_instead_of_losing_subscription(self):
        from unittest.mock import patch
        from riesz_runner.server import HUB

        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        ws = await self.client.ws_connect("/v1/ws", headers={"Authorization": f"Bearer {TOKEN}"})
        await ws.send_json({"op": "sub", "sessionId": sid})
        await ws.receive_json(timeout=5)
        with patch("riesz_runner.server.WS_QUEUE_LIMIT", 0):
            await self.client.server.app[HUB].broadcast_session(sid, {"ev": "state"})
            await ws.receive(timeout=5)
            self.assertTrue(ws.closed)
        await ws.close()

    async def test_records_survive_a_restart(self):
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        await self.client.close()
        client = TestClient(TestServer(build_app(self.cfg)))
        await client.start_server()
        self.client = client
        sessions = (await self.call("GET", "sessions"))["sessions"]
        self.assertIn(sid, [s["sessionId"] for s in sessions])
        self.assertIn("echo: hi", await self.texts(sid))

    async def test_history_handed_over_with_the_first_message(self):
        from riesz_runner import handoff
        from riesz_runner.server import HUB
        hub = self.client.server.app[HUB]
        sid = await self.new_session("earlier")
        await self.until(lambda: self._has_text(sid, "echo: earlier"), "first reply")
        other = (await hub.harnesses.create("fake", str(self.workspace))).session_id
        history = handoff.history_text([{"role": "user", "text": "旧问题"}, {"role": "assistant", "text": "旧回答"}],
                                       handoff.preface("codex", None))
        shown = handoff.display_items(hub.harnesses.items(sid), sid, "fake")
        await hub.harnesses.set_imported(other, shown, sid, "原标题", pending=history)
        await self.call("POST", f"sessions/{other}/messages", {"text": "/plan"})       # a command first: no history on it
        await self.until(lambda: self._has_text(other, "echo: /plan"), "the command's reply")
        self.assertTrue(hub.harnesses.records[other].get("pendingHandoff"))
        await self.call("POST", f"sessions/{other}/messages", {"text": "接着做"})
        await self.until(lambda: self._has_text(other, "接着做"), "the reply")
        texts = await self.texts(other)
        self.assertIn("从这里起改用 fake 继续", texts)
        self.assertIn("接着做", texts)                                     # the user's own words
        reply = next(t for t in texts if t.startswith("echo: [以下是从"))     # the harness got the history too
        self.assertIn("旧回答", reply)
        self.assertEqual((await self.call("GET", f"sessions/{other}"))["session"]["title"], "原标题")
        self.assertFalse(hub.harnesses.records[other].get("pendingHandoff"))

    async def test_mode_tables(self):
        from riesz_runner.server import HUB
        hub = self.client.server.app[HUB]
        self.assertEqual(hub._closest_mode("codex", "ask"), "read-only")
        self.assertEqual(hub._closest_mode("dsh", "full"), "danger-full-access")
        self.assertEqual(hub._closest_mode("gemini", "full"), "yolo")
        self.assertEqual(hub._closest_mode("antigravity", "full"), "rz-bypass")
        self.assertEqual(hub._closest_mode("mcode", "full"), "bypassPermissions")
        self.assertEqual(hub._closest_mode("gemini", "edits"), "autoEdit")
        self.assertEqual(hub._closest_mode("claude", "full"), "auto")          # bypass is not allowed on this runner
        self.cfg.allow_bypass = True
        self.assertEqual(hub._closest_mode("mcode", "full"), "bypassPermissions")
        self.assertEqual(hub._closest_mode("dsh", "full"), "danger-full-access")
        sid = await self.new_session()
        await self.call("POST", f"sessions/{sid}/mode", {"mode": "go"})
        self.assertEqual(hub._mode_tier(sid, hub.session_summary(sid)), "full")

    async def test_universal_command_runs_the_harness_way(self):
        sid = await self.new_session()
        await self.until(lambda: self._has_text(sid, "echo: hi"), "first reply")
        FakeDriver.compacted.clear()
        await self.call("POST", f"sessions/{sid}/messages", {"text": "/compact 留下要点"})
        self.assertEqual(FakeDriver.compacted, ["留下要点"])
        names = [c["name"] for c in (await self.call("GET", f"sessions/{sid}/commands"))["commands"]]
        self.assertEqual(names[0], "compact")

    async def test_credentials_never_come_back(self):
        from riesz_runner.server import HUB

        async def no_login(provider, bins):
            return None
        async def offline_test(provider):
            return {"ok": True, "detail": "not checked"}
        self.client.server.app[HUB].credentials.subscription = no_login
        self.client.server.app[HUB].credentials.test = offline_test
        res = await self.call("POST", "credentials/openai/set", {"key": "sk-secret-value"})
        self.assertNotIn("sk-secret-value", json.dumps(res))
        listed = await self.call("GET", "credentials")
        self.assertNotIn("sk-secret-value", json.dumps(listed))
        openai = next(p for p in listed["providers"] if p["id"] == "openai")
        self.assertEqual((openai["configured"], openai["source"]), (True, "key"))
        self.assertFalse(any(s["loggedIn"] for s in listed["subscriptions"]))
        await self.call("POST", "credentials/openai/clear", {})
        openai = next(p for p in (await self.call("GET", "credentials"))["providers"] if p["id"] == "openai")
        self.assertFalse(openai["configured"])
        await self.call("POST", "credentials/nobody/set", {"key": "x"}, status=404)
        await self.call("POST", "credentials/openai/set", {}, status=400)

    async def test_credentials_checks_subscriptions_together(self):
        from riesz_runner.credentials import SUBSCRIPTIONS
        from riesz_runner.server import HUB
        started: set[str] = set()
        all_started = asyncio.Event()

        async def login(provider, bins):
            started.add(provider)
            if started == set(SUBSCRIPTIONS):
                all_started.set()
            # A sequential implementation never gets past the first provider.
            await asyncio.wait_for(all_started.wait(), 1)
            return {"plan": f"plan-{provider}"}

        self.client.server.app[HUB].credentials.subscription = login
        listed = await self.call("GET", "credentials")
        self.assertEqual([s["provider"] for s in listed["subscriptions"]], list(SUBSCRIPTIONS))
        self.assertEqual([s["plan"] for s in listed["subscriptions"]], [f"plan-{p}" for p in SUBSCRIPTIONS])

    async def _has_text(self, sid: str, text: str) -> bool:
        return text in await self.texts(sid)

    async def _pending(self, sid: str) -> bool:
        return bool((await self.call("GET", f"sessions/{sid}"))["state"]["permissions"])


if __name__ == "__main__":
    unittest.main()
