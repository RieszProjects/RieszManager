"""MiniMax Code (`mcode acp`) against the scripted ACP agent's mcode control state."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from aiohttp.test_utils import TestClient, TestServer

from riesz_runner import routes
from riesz_runner.config import Config
from riesz_runner.credentials import CredentialError, Credentials, PROVIDERS
from riesz_runner.drivers.jsonrpc import JsonRpcError
from riesz_runner.drivers.mcode import McodeDriver, probe_models, subscription_env
from riesz_runner.harnesses import Harnesses
from riesz_runner.server import HUB, build_app

from tests.helpers import Events

AGENT = str(Path(__file__).parent / "fake_acp_agent.py")


def mcode_env(**extra: str) -> dict[str, str]:
    env = {**os.environ, "FAKE_ACP_MODES": "mcode", **extra}
    if "FAKE_ACP_AUTH" not in extra:
        env.pop("FAKE_ACP_AUTH", None)
    return env


def make_config(tmp: Path) -> Config:
    return Config(workspace_root=tmp, claude_home=tmp / "claude", claude_bin="claude", state_dir=tmp / "state",
                  socket_path=tmp / "runner.sock", browser_enabled=False, token="t" * 32, login_shell=False)


class McodeDriverTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = tempfile.mkdtemp(prefix="rz-mcode-")
        self.events = Events()
        self.driver = McodeDriver(mcode=AGENT, cwd=self.tmp, sink=self.events, env=mcode_env())
        await self.driver.start()
        self.addAsyncCleanup(self.driver.stop)

    async def results(self, n: int, events: Events | None = None) -> list[dict]:
        events = events or self.events
        deadline = time.time() + 10
        while len(events.of("result")) < n:
            self.assertLess(time.time(), deadline, "no result")
            await asyncio.sleep(0.02)
        await self.driver.flush()
        return [e["result"] for e in events.of("result")]

    def texts(self) -> list[str]:
        return [b["text"] for i in self.driver.items.items if i["kind"] == "assistant"
                for b in i["blocks"] if b["type"] == "text"]

    async def test_control_state_and_models(self):
        d = self.driver
        self.assertEqual(d.session_id, "mvs_11111111222243338444555555555555")
        self.assertEqual([m.id for m in d.modes()], ["default", "auto", "bypassPermissions"])
        self.assertEqual([m.tier for m in d.modes()], ["ask", "auto", "full"])
        self.assertEqual(d.modes()[0].name, "逐项确认")
        self.assertEqual((d.mode, d.model, d.effort), ("default", "minimax/MiniMax-M2.5", "high"))
        models = await d.models()
        self.assertEqual([m["value"] for m in models], ["minimax/MiniMax-M2.5", "minimax/MiniMax-M3"])
        self.assertEqual(models[0]["supportedEffortLevels"], ["low", "high"])
        self.assertEqual(models[0]["defaultEffort"], "high")
        self.assertEqual(models[0]["contextWindow"], 200000)
        self.assertNotIn("supportedEffortLevels", models[1])
        self.assertEqual(models[1]["contextWindow"], 1000000)
        snap = d.snapshot()
        self.assertEqual((snap["permissionMode"], snap["model"], snap["effort"]),
                         ("default", "minimax/MiniMax-M2.5", "high"))

    async def test_mode_model_and_effort_switches(self):
        d = self.driver
        await d.set_mode("auto")
        self.assertEqual(d.mode, "auto")
        await d.set_effort("low")
        self.assertEqual(d.effort, "low")
        await d.send("first")
        await self.results(1)
        self.assertIn("permission=auto", self.texts()[-1])
        self.assertIn("model=minimax/MiniMax-M2.5", self.texts()[-1])
        self.assertIn("effort=low", self.texts()[-1])

        await d.set_model("minimax/MiniMax-M3")
        self.assertEqual(d.model, "minimax/MiniMax-M3")
        self.assertIsNone(d.effort)                    # M3 has no thinking-effort option
        with self.assertRaises(ValueError):
            await d.set_effort("high")
        await d.set_mode("bypassPermissions")
        self.assertEqual(d.mode, "bypassPermissions")
        await d.send("second")
        await self.results(2)
        self.assertIn("permission=bypassPermissions", self.texts()[-1])
        self.assertIn("model=minimax/MiniMax-M3", self.texts()[-1])

        await d.set_model("minimax/MiniMax-M2.5")
        self.assertEqual(d.effort, "high")
        with self.assertRaises(ValueError):
            await d.set_mode("not-a-mode")

    async def test_full_mode_auto_approves_permission_requests(self):
        d = self.driver
        await d.set_mode("bypassPermissions")
        self.assertEqual(self.events.of("permission"), [])
        await d.send("edit")
        await self.results(1)
        self.assertEqual(self.events.of("permission"), [])
        self.assertEqual(self.texts()[-1], "done proceed_once")
        tool = next(b for i in d.items.items for b in i.get("blocks") or () if b["type"] == "tool")
        self.assertEqual(tool["result"]["text"], "chose proceed_once")

    async def test_plan_interaction_mode_does_not_replace_permission_mode(self):
        d = self.driver
        await d.set_mode("auto")
        with mock.patch("riesz_runner.drivers.mcode.time", SimpleNamespace(monotonic=lambda: 4242.5)):
            await d._notification("session/update", {"update": {"sessionUpdate": "current_mode_update",
                                                                "currentModeId": "plan"}})
        self.assertEqual(d.mode, "auto")
        self.assertEqual(d._interaction_mode, "plan")
        self.assertEqual((d._last_update, d.last_event_at), (4242.5, 4242.5))

    async def test_config_option_update_changes_controls(self):
        d = self.driver
        with mock.patch("riesz_runner.drivers.mcode.time", SimpleNamespace(monotonic=lambda: 4243.5)):
            await d._notification("session/update", {"update": {"sessionUpdate": "config_option_update", "configOptions": [
                {"type": "select", "id": "permissionMode", "category": "_permission", "currentValue": "auto",
                 "options": [{"value": "default", "name": "Ask"}, {"value": "auto", "name": "Auto"}]},
                {"type": "select", "id": "model", "category": "model", "currentValue": "minimax/MiniMax-M3",
                 "options": [{"value": "minimax/MiniMax-M3", "name": "MiniMax M3"}]},
            ]}})
        self.assertEqual((d.mode, d.model, d.effort), ("auto", "minimax/MiniMax-M3", None))
        self.assertEqual((d._last_update, d.last_event_at), (4243.5, 4243.5))

    async def test_permission_for_the_session(self):
        def allow(driver, request):
            self.assertEqual(request["toolName"], "Edit")
            self.assertEqual(request["input"]["file_path"], "/w/notes.txt")
            driver.answer_permission(request["requestId"], allow=True, scope="session")
        self.events.on_permission = allow
        await self.driver.send("edit")
        await self.results(1)
        self.assertEqual(self.texts(), ["done proceed_always"])
        tool = next(b for i in self.driver.items.items for b in i.get("blocks") or () if b["type"] == "tool")
        self.assertEqual((tool["name"], tool["input"]["new_string"], tool["result"]["text"]),
                         ("Edit", "b\n", "chose proceed_always"))

    async def test_denied_permission(self):
        self.events.on_permission = lambda driver, req: driver.answer_permission(req["requestId"], allow=False)
        await self.driver.send("edit")
        await self.results(1)
        tool = next(b for i in self.driver.items.items for b in i.get("blocks") or () if b["type"] == "tool")
        self.assertTrue(tool["result"]["isError"])

    async def test_question(self):
        def answer(driver, request):
            self.assertEqual(request["toolName"], "AskUserQuestion")
            driver.answer_permission(request["requestId"], allow=True,
                                     answers={"q1": "Red, warm", "q2": ["Tea"]})
        self.events.on_permission = answer
        await self.driver.send("question")
        await self.results(1)
        self.assertIn('answers: {"action": "accept"', self.texts()[-1])
        self.assertIn('"q1": "1"', self.texts()[-1])

    async def test_interrupt_and_queue(self):
        await self.driver.send("wait")
        await asyncio.sleep(0.3)
        await self.driver.send("after", uuid="q1")
        self.assertEqual([q["uuid"] for q in self.driver.snapshot()["queue"]], ["q1"])
        await self.driver.interrupt()
        results = await self.results(2)
        self.assertEqual([r["subtype"] for r in results], ["interrupted", "success"])
        self.assertIn("interrupted", [i["kind"] for i in self.driver.items.items])
        self.assertTrue(self.texts()[-1].startswith("echo: after "))
        self.assertEqual(self.driver.snapshot()["queue"], [])

    async def test_resume_restores_history_and_applies_controls(self):
        d = self.driver
        await d.set_mode("auto")
        await d.set_effort("low")
        await d.send("remember")
        await self.results(1)
        sid = d.session_id
        await d.stop()

        events = Events()
        again = McodeDriver(mcode=AGENT, cwd=self.tmp, sink=events, env=mcode_env(), session_id=sid,
                            mode="auto", model="minimax/MiniMax-M2.5", effort="low")
        await again.start()
        self.addAsyncCleanup(again.stop)
        self.assertEqual([i["kind"] for i in again.items.items][:2], ["user", "assistant"])
        self.assertEqual(again.items.items[0].get("text"), "earlier question")
        self.assertEqual(again.last_assistant_text(), "earlier answer")
        self.assertTrue(events.of("reset"))
        self.assertEqual((again.mode, again.model, again.effort),
                         ("auto", "minimax/MiniMax-M2.5", "low"))
        await again.send("again")
        deadline = time.time() + 10
        while not events.of("result"):
            self.assertLess(time.time(), deadline, "no result after resume")
            await asyncio.sleep(0.02)
        reply = [b["text"] for i in again.items.items if i["kind"] == "assistant" for b in i["blocks"]
                 if b["type"] == "text"][-1]
        self.assertIn("permission=auto", reply)
        self.assertIn("effort=low", reply)

    async def test_signed_out_error_says_how_to_login(self):
        events = Events()
        d = McodeDriver(mcode=AGENT, cwd=self.tmp, sink=events, env=mcode_env(FAKE_ACP_AUTH="signed-out"))
        self.addAsyncCleanup(d.stop)
        with self.assertRaises(JsonRpcError) as caught:
            await d.start()
        self.assertIn("mcode login", caught.exception.message)
        self.assertIn("--region cn", caught.exception.message)
        self.assertIn("--region global", caught.exception.message)

    async def test_resume_applies_requested_model_and_drops_invalid_effort(self):
        d = self.driver
        await d.stop()
        events = Events()
        again = McodeDriver(mcode=AGENT, cwd=self.tmp, sink=events, env=mcode_env(), session_id=d.session_id,
                            mode="auto", model="minimax/MiniMax-M3", effort="low")
        await again.start()
        self.addAsyncCleanup(again.stop)
        self.assertEqual((again.mode, again.model, again.effort),
                         ("auto", "minimax/MiniMax-M3", None))


class McodeProbeTest(unittest.IsolatedAsyncioTestCase):
    async def test_probe_uses_official_login_and_lists_models(self):
        tmp = tempfile.mkdtemp(prefix="rz-mcode-probe-")
        models = await probe_models(AGENT, tmp, mcode_env(), timeout=5)
        self.assertIsNotNone(models)
        self.assertEqual([m["value"] for m in models], ["minimax/MiniMax-M2.5", "minimax/MiniMax-M3"])
        self.assertIsNone(await probe_models(AGENT, tmp, mcode_env(FAKE_ACP_AUTH="signed-out"), timeout=5))

    async def test_subscription_env_hides_key_variables(self):
        env = {"MCODE_PROVIDER_API_KEY": "secret", "MINIMAX_API_KEY": "secret", "MAVIS_REGION": "cn", "KEEP": "1"}
        self.assertEqual(subscription_env(env), {"MAVIS_REGION": "cn", "KEEP": "1"})

    async def test_credentials_probe_and_routes(self):
        tmp = Path(tempfile.mkdtemp(prefix="rz-mcode-cred-"))
        creds = Credentials(make_config(tmp))
        with mock.patch.dict(os.environ, {"FAKE_ACP_MODES": "mcode"}, clear=False):
            os.environ.pop("FAKE_ACP_AUTH", None)
            login = await creds.subscription("minimax", {"mcode": AGENT})
            self.assertIsNotNone(login)
            self.assertEqual(len(login["models"]), 2)
            described = await routes.describe("mcode", creds, {"mcode": AGENT})
            self.assertEqual([(r["id"], r["label"], r["available"]) for r in described],
                             [("minimax:subscription", "MiniMax 订阅", True)])

            harnesses = Harnesses.__new__(Harnesses)
            harnesses.records = {}
            harnesses.drivers = {}
            harnesses.hub = SimpleNamespace(credentials=creds, bins=lambda: {"mcode": AGENT})
            models = await harnesses.models(harness="mcode", route="minimax:subscription")
            self.assertEqual(len(models), 2)

        logged_out = Credentials(make_config(tmp))
        with mock.patch.dict(os.environ, {"FAKE_ACP_MODES": "mcode", "FAKE_ACP_AUTH": "signed-out"}, clear=False):
            login = await logged_out.subscription("minimax", {"mcode": AGENT})
            self.assertIsNone(login)
            route = (await routes.describe("mcode", logged_out, {"mcode": AGENT}))[0]
            self.assertFalse(route["available"])
            self.assertIn("mcode login", route["reason"])
            self.assertIn("--region cn", route["reason"])
            self.assertIn("--region global", route["reason"])

    def test_minimax_is_subscription_only(self):
        tmp = Path(tempfile.mkdtemp(prefix="rz-mcode-key-"))
        creds = Credentials(make_config(tmp))
        self.assertIn("minimax", PROVIDERS)
        self.assertNotIn("minimax", [p["id"] for p in creds.status()])
        with self.assertRaises(CredentialError):
            creds.set_key("minimax", "sk-not-a-generic-key")
        with self.assertRaises(CredentialError):
            creds.set_command("minimax", "echo sk-not-a-generic-key")

    def test_harness_entry(self):
        from riesz_runner.harnesses import HARNESSES
        spec = HARNESSES["mcode"]
        self.assertEqual((spec.bin, spec.native_provider, spec.resume_command),
                         ("mcode", "minimax", "mcode --session {id}"))
        self.assertEqual(spec.commands["compact"], "offered:/compact")
        self.assertEqual(spec.modes["full"], "bypassPermissions")
        self.assertEqual(spec.modes["readonly"], "default")
        self.assertTrue(spec.tools == "mcp")
        self.assertEqual(spec.mcp_tool_timeout, 120)


class McodeHarnessApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-mcode-api-"))
        self.workspace = self.tmp / "work"
        self.workspace.mkdir()
        patcher = mock.patch.dict(os.environ, {"FAKE_ACP_MODES": "mcode"}, clear=False)
        patcher.start()
        self.addCleanup(patcher.stop)
        os.environ.pop("FAKE_ACP_AUTH", None)
        self.cfg = make_config(self.tmp)
        self.cfg.mcode_bin = AGENT
        self.client = TestClient(TestServer(build_app(self.cfg)))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def call(self, method: str, path: str, body: dict | None = None) -> dict:
        response = await self.client.request(method, "/v1/" + path, json=body,
                                             headers={"Authorization": "Bearer " + "t" * 32})
        self.assertEqual(response.status, 200, await response.text())
        return await response.json()

    async def test_list_create_and_first_message_use_native_mcode_session(self):
        listed = {item["id"]: item for item in (await self.call("GET", "harnesses"))["harnesses"]}
        item = listed["mcode"]
        self.assertTrue(item["available"])
        self.assertEqual(item["resumeCommand"], "mcode --session {id}")
        self.assertEqual([r["id"] for r in item["routes"]], ["minimax:subscription"])
        self.assertEqual([m["id"] for m in item["modes"]], ["default", "auto", "bypassPermissions"])
        self.assertNotIn("rate_limits", item["capabilities"])

        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "mcode", "text": "hello from api",
        })
        sid = created["sessionId"]
        self.assertEqual(created["state"]["harness"], "mcode")
        self.assertEqual(created["state"]["model"], "minimax/MiniMax-M2.5")
        self.assertEqual(created["state"]["effort"], "high")
        self.assertEqual(created["state"]["permissionMode"], "default")
        deadline = time.time() + 10
        while True:
            detail = await self.call("GET", f"sessions/{sid}")
            items = (await self.call("GET", f"sessions/{sid}/items"))["items"]
            texts = [b.get("text", "") for it in items for b in it.get("blocks") or () if b.get("type") == "text"]
            if texts and "echo: hello from api" in texts[-1]:
                break
            self.assertLess(time.time(), deadline, "no mcode reply through the API")
            await asyncio.sleep(0.05)
        self.assertEqual(detail["state"]["model"], "minimax/MiniMax-M2.5")
        self.assertEqual(detail["state"]["effort"], "high")
        self.assertIn("permission=default", texts[-1])
        self.assertIn("effort=high", texts[-1])

        # The UI loads a session through both HTTP and the WebSocket snapshot.
        commands = await self.call("GET", f"sessions/{sid}/commands")
        self.assertEqual(commands["source"], "session")
        self.assertIsInstance(commands["commands"], list)
        ws = await self.client.ws_connect("/v1/ws", headers={"Authorization": "Bearer " + "t" * 32})
        self.addAsyncCleanup(ws.close)
        await ws.send_json({"op": "sub", "sessionId": sid})
        snapshot = None
        while snapshot is None:
            event = json.loads((await ws.receive(timeout=5)).data)
            if event.get("ev") == "snapshot":
                snapshot = event
        self.assertEqual(snapshot["sessionId"], sid)
        self.assertEqual(snapshot["session"]["harness"], "mcode")
        self.assertEqual(snapshot["state"]["harness"], "mcode")
        self.assertIn("echo: hello from api", json.dumps(snapshot["items"], ensure_ascii=False))
        rejected = await self.client.get("/v1/sessions/not-a-session/items",
                                         headers={"Authorization": "Bearer " + "t" * 32})
        self.assertEqual(rejected.status, 400)

    async def test_default_effort_is_readable_but_not_manually_selectable(self):
        auth = {"Authorization": "Bearer " + "t" * 32}
        with mock.patch.dict(os.environ, {"FAKE_ACP_MCODE_DEFAULT": "1"}, clear=False):
            listed = await self.call("GET", "harnesses/mcode/models?route=minimax%3Asubscription")
            model = next(m for m in listed["models"] if m["value"] == "minimax/MiniMax-M2.5")
            self.assertEqual(model["supportedEffortLevels"], ["low", "medium", "high", "xhigh", "max", "default"])
            self.assertEqual(model["defaultEffort"], "default")

            created = await self.call("POST", "sessions", {
                "cwd": str(self.workspace), "harness": "mcode", "model": "minimax/MiniMax-M2.5",
            })
            sid = created["sessionId"]
            self.assertEqual(created["state"]["effort"], "default")

            for path, body in (
                (f"sessions/{sid}/effort", {"effort": "default"}),
                (f"sessions/{sid}/messages", {"text": "refused default", "effort": "default"}),
                ("sessions", {"cwd": str(self.workspace), "harness": "mcode", "effort": "default"}),
            ):
                refused = await self.client.post("/v1/" + path, json=body, headers=auth)
                self.assertEqual(refused.status, 400, (path, await refused.text()))

            changed = await self.call("POST", f"sessions/{sid}/effort", {"effort": "low"})
            self.assertEqual(changed["state"]["effort"], "low")
            refused = await self.client.post(f"/v1/sessions/{sid}/effort", json={"effort": "default"}, headers=auth)
            self.assertEqual(refused.status, 400)
            state = (await self.call("GET", f"sessions/{sid}"))["state"]
            self.assertEqual(state["effort"], "low")

    async def test_full_permission_mode_is_available_without_allow_bypass(self):
        self.assertFalse(self.cfg.allow_bypass)
        listed = {item["id"]: item for item in (await self.call("GET", "harnesses"))["harnesses"]}
        self.assertEqual([m["id"] for m in listed["mcode"]["modes"]], ["default", "auto", "bypassPermissions"])
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "mcode", "permissionMode": "bypassPermissions",
        })
        sid = created["sessionId"]
        self.assertEqual(created["state"]["permissionMode"], "bypassPermissions")
        self.assertEqual([m["id"] for m in created["state"]["modes"]], ["default", "auto", "bypassPermissions"])
        detail = await self.call("GET", f"sessions/{sid}")
        self.assertEqual(detail["state"]["permissionMode"], "bypassPermissions")
        changed = await self.call("POST", f"sessions/{sid}/mode", {"mode": "auto"})
        self.assertEqual(changed["state"]["permissionMode"], "auto")
        changed = await self.call("POST", f"sessions/{sid}/mode", {"mode": "bypassPermissions"})
        self.assertEqual(changed["state"]["permissionMode"], "bypassPermissions")

    async def test_saved_full_mode_resumes_when_bypass_is_disabled(self):
        self.cfg.allow_bypass = True
        created = await self.call("POST", "sessions", {
            "cwd": str(self.workspace), "harness": "mcode", "permissionMode": "bypassPermissions",
        })
        sid = created["sessionId"]
        self.assertTrue((await self.call("POST", f"sessions/{sid}/stop"))["stopped"])
        self.cfg.allow_bypass = False
        resumed = await self.call("POST", f"sessions/{sid}/start", {})
        self.assertEqual(resumed["state"]["permissionMode"], "bypassPermissions")
        self.assertEqual([m["id"] for m in resumed["state"]["modes"]], ["default", "auto", "bypassPermissions"])
        self.assertEqual(self.client.server.app[HUB].harnesses.records[sid]["mode"], "bypassPermissions")


if __name__ == "__main__":
    unittest.main()
