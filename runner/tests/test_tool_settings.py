"""Tests for global agent tool settings, MCP filtering, and management API."""

from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from aiohttp.test_utils import TestClient, TestServer

from riesz_runner import tools as tools_mod
from riesz_runner.config import Config
from riesz_runner.drivers.base import ToolServer
from riesz_runner.drivers.dsh import native_patch
from riesz_runner.process import ClaudeProcess
from riesz_runner.server import HUB, build_app
from riesz_runner.tool_settings import ToolSettings, ToolSettingsError

TOKEN = "t" * 32
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def _config(tmp: Path) -> Config:
    return Config(
        workspace_root=tmp,
        claude_home=tmp / "claude",
        claude_bin="claude",
        state_dir=tmp / "state",
        socket_path=tmp / "runner.sock",
        token=TOKEN,
        login_shell=False,
        browser_enabled=False,
    )


class ToolSettingsUnitTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-tool-settings-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.path = self.tmp / "tool_settings.json"

    def test_native_overrides_are_scoped_and_do_not_replace_mcp(self):
        settings = ToolSettings(self.path)
        settings.set_native("all", False)
        settings = ToolSettings(self.path)
        self.assertEqual(settings.native_off("dsh"), {"subagents", "schedules"})
        self.assertEqual(settings.native_off("codex"), {"subagents", "memory"})
        self.assertEqual(settings.native_off("gemini"), {"subagents", "memory"})
        self.assertFalse(settings.native_off("antigravity"))
        self.assertFalse(settings.native_off("mcode"))
        self.assertFalse(settings.private_memory_enabled())
        self.assertTrue(settings.is_browser_enabled())
        self.assertTrue(all(settings.is_tool_enabled(t.name) for t in tools_mod.TOOLS))
        cfg = _config(self.tmp)
        cfg.chrome = "on"
        proc = ClaudeProcess(cfg, session_id="s", cwd=str(self.tmp), resume_from="s",
                             tools=tools_mod.server(cfg), sink=None)
        self.assertIn("--chrome", proc._command())
        self.assertNotIn("--disallowedTools", proc._command())
        proc.native_off = settings.native_off("claude")
        cmd = proc._command()
        self.assertIn("--no-chrome", cmd)
        self.assertNotIn("--chrome", cmd)
        self.assertIn("--mcp-config", cmd)
        self.assertFalse(proc.flag_settings()["autoMemoryEnabled"])
        denied = set(cmd[cmd.index("--disallowedTools")+1].split(","))
        self.assertEqual(denied, {"Agent", "Task", "ListAgents", "SendMessage", "Workflow", "CronCreate", "CronList", "CronDelete", "ScheduleWakeup"})
        settings.reset()
        self.assertFalse(ToolSettings(self.path).native_off("claude"))
        self.assertTrue(settings.private_memory_enabled())

    def test_dsh_native_patch_only_disables_tool_plugins(self):
        self.assertIsNone(native_patch(self.tmp, frozenset()))
        def read(name):
            patch = Path(native_patch(self.tmp, frozenset([name])))
            return {row["id"] for row in json.loads(patch.read_text()) if row["disabled"]}
        self.assertEqual(read("schedules"), {"tool-schedule"})
        self.assertEqual(read("subagents"), {"tool-subagent", "tool-subagent-fork", "tool-subagent-control", "tool-workflow"})

    def test_every_builtin_tool_has_valid_group_and_label(self) -> None:
        self.assertGreater(len(tools_mod.TOOLS), 0)
        for tool in tools_mod.TOOLS:
            self.assertIn(tool.group, tools_mod.TOOL_GROUPS_BY_ID, f"{tool.name} has unknown group {tool.group!r}")
            self.assertTrue(tool.label.strip(), f"{tool.name} is missing a label")

    def test_toggle_persist_and_reload(self) -> None:
        settings = ToolSettings(self.path)
        self.assertTrue(settings.is_tool_enabled("note_write"))
        self.assertTrue(settings.is_browser_enabled())

        settings.set_tool("note_write", False)
        self.assertFalse(settings.is_tool_enabled("note_write"))
        self.assertTrue(settings.is_tool_enabled("note_list"))

        settings.set_group("schedules", False)
        self.assertFalse(settings.is_tool_enabled("schedule_add"))
        self.assertFalse(settings.is_tool_enabled("schedule_list"))
        self.assertFalse(settings.is_tool_enabled("schedule_change"))

        settings.set_group("browser", False)
        self.assertFalse(settings.is_browser_enabled())

        reloaded = ToolSettings(self.path)
        self.assertFalse(reloaded.is_tool_enabled("note_write"))
        self.assertTrue(reloaded.is_tool_enabled("note_list"))
        self.assertFalse(reloaded.is_tool_enabled("schedule_add"))
        self.assertFalse(reloaded.is_browser_enabled())

        reloaded.reset()
        self.assertTrue(reloaded.is_tool_enabled("note_write"))
        self.assertTrue(reloaded.is_tool_enabled("schedule_add"))
        self.assertTrue(reloaded.is_browser_enabled())

    def test_unknown_tool_or_group_raises(self) -> None:
        settings = ToolSettings(self.path)
        with self.assertRaises(ToolSettingsError):
            settings.set_tool("nonexistent_tool", False)
        with self.assertRaises(ToolSettingsError):
            settings.set_group("nonexistent_group", False)

    def test_listing_filters_tools_and_instructions(self) -> None:
        settings = ToolSettings(self.path)
        full = tools_mod.listing(settings, browser_enabled=True)
        self.assertEqual(len(full["tools"]), len(tools_mod.TOOLS))
        self.assertIn("schedule_add", full["instructions"])
        self.assertIn("chrome-devtools-mcp", full["instructions"])

        settings.set_group("schedules", False)
        filtered = tools_mod.listing(settings, browser_enabled=False)
        names = {item["name"] for item in filtered["tools"]}
        self.assertNotIn("schedule_add", names)
        self.assertNotIn("schedule_list", names)
        self.assertNotIn("schedule_change", names)
        self.assertIn("note_write", names)
        self.assertNotIn("schedule_add", filtered["instructions"])
        self.assertNotIn("chrome-devtools-mcp", filtered["instructions"])


class ToolSettingsApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-tool-api-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.cfg = _config(self.tmp)
        self.app = build_app(self.cfg)
        self.client = TestClient(TestServer(self.app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def test_compaction_settings_and_idle_context_meter(self) -> None:
        url = "/v1/compaction"
        self.assertEqual((await self.client.get(url)).status, 401)
        response = await self.client.post(url, json={"claude": "120000"}, headers=AUTH)
        self.assertEqual(response.status, 200)
        self.assertEqual((await self.client.post(url, json={"claude": "84%"}, headers=AUTH)).status, 400)
        saved = await self.client.get(url, headers=AUTH)
        self.assertEqual((await saved.json())["values"], {"claude": "120000"})
        limits = {"maxTokens": 200000, "autocompactBuffer": 33000}

        async def probe(model):
            return limits

        self.app[HUB].context_limits.get = probe
        settings = await (await self.client.get(url + "?probe=claude", headers=AUTH)).json()
        self.assertEqual(settings["defaults"]["claude"], {"value": "167000", "cap": 167000})
        self.assertEqual(settings["values"], {"claude": "120000"})
        meter = "/v1/sessions/00000000-0000-4000-8000-000000000001/context-limits?model=test"
        result = await self.client.get(meter, headers=AUTH)
        self.assertEqual((await result.json())["maxTokens"], 153000)
        await self.client.post(url, json={"claude": ""}, headers=AUTH)
        result = await self.client.get(meter, headers=AUTH)
        self.assertEqual((await result.json())["maxTokens"], 200000)

    async def test_manage_endpoints_require_auth_and_update_live_tools(self) -> None:
        unauth = await self.client.get("/v1/tools/manage")
        self.assertEqual(unauth.status, 401)

        resp = await self.client.get("/v1/tools/manage", headers=AUTH)
        self.assertEqual(resp.status, 200)
        initial = await resp.json()
        self.assertEqual(initial["summary"]["totalBuiltin"], len(tools_mod.TOOLS))
        self.assertEqual(initial["summary"]["enabledBuiltin"], len(tools_mod.TOOLS))
        self.assertFalse(initial["summary"]["hasDisabled"])

        # Disable a single tool and verify both /v1/tools listing and /v1/tools/call enforcement.
        r = await self.client.post("/v1/tools/manage", json={"tool": "note_list", "enabled": False}, headers=AUTH)
        self.assertEqual(r.status, 200)
        body = await r.json()
        self.assertEqual(body["summary"]["enabledBuiltin"], len(tools_mod.TOOLS) - 1)
        self.assertTrue(body["summary"]["hasDisabled"])
        notes_group = next(g for g in body["groups"] if g["id"] == "notes")
        self.assertTrue(notes_group["partial"])
        self.assertFalse(notes_group["enabled"])

        listed = await (await self.client.get("/v1/tools", headers=AUTH)).json()
        self.assertNotIn("note_list", {t["name"] for t in listed["tools"]})

        sid = "11111111-2222-4333-8444-555555555555"
        called = await (await self.client.post(
            "/v1/tools/call",
            json={"sessionId": sid, "name": "note_list", "arguments": {}},
            headers=AUTH,
        )).json()
        self.assertTrue(called["isError"])
        self.assertIn("已", called["content"][0]["text"])

        # Invalid requests return 400.
        bad = await self.client.post("/v1/tools/manage", json={"tool": "nope", "enabled": False}, headers=AUTH)
        self.assertEqual(bad.status, 400)
        bad2 = await self.client.post("/v1/tools/manage", json={"group": "notes", "enabled": "yes"}, headers=AUTH)
        self.assertEqual(bad2.status, 400)

        # Reset restores all built-in tools.
        reset = await (await self.client.post("/v1/tools/manage", json={"reset": True}, headers=AUTH)).json()
        self.assertEqual(reset["summary"]["enabledBuiltin"], len(tools_mod.TOOLS))
        self.assertFalse(reset["summary"]["hasDisabled"])

    async def test_native_controls_do_not_change_riesz_switches(self):
        url = "/v1/tools/manage"
        for change in ({"native": "unknown", "enabled": False}, {"native": "memory", "enabled": "yes"}):
            self.assertEqual((await self.client.post(url, json=change, headers=AUTH)).status, 400)
        async def change(body):
            return await (await self.client.post(url, json=body, headers=AUTH)).json()
        result = await change({"native": "memory", "enabled": False})
        self.assertLessEqual({tool["name"] for tool in result["nativeGroup"]["tools"]},
                             {group["id"] for group in result["groups"]})
        self.assertTrue(result["nativeGroup"]["partial"])
        self.assertTrue(result["summary"]["hasDisabled"])
        self.assertTrue(next(g for g in result["groups"] if g["id"] == "memory")["enabled"])
        result = await change({"native": "all", "enabled": False})
        self.assertEqual(result["nativeGroup"]["enabledCount"], 0)
        result = await change({"reset": True})
        self.assertTrue(result["nativeGroup"]["enabled"])
        self.assertFalse(result["summary"]["hasDisabled"])

    async def test_browser_toggle_controls_hub_extra_tools(self) -> None:
        hub = self.app[HUB]
        async def _noop() -> None:
            return None
        hub.browser = SimpleNamespace(enabled=True, chrome_bin="/usr/bin/chrome", available=True, mcp_ready=True, stop=_noop)
        hub._browser_mcp = ToolServer(name="browser", command="chrome-devtools-mcp", args=(), config_dir=str(self.tmp))

        self.assertEqual(len(hub.extra_tools), 1)
        self.assertTrue(hub.browser_mcp_active())

        res = await (await self.client.post("/v1/tools/manage", json={"group": "browser", "enabled": False}, headers=AUTH)).json()
        browser_group = next(g for g in res["groups"] if g["id"] == "browser")
        self.assertTrue(browser_group["available"])
        self.assertFalse(browser_group["enabled"])
        self.assertEqual(hub.extra_tools, ())
        self.assertFalse(hub.browser_mcp_active())

        res2 = await (await self.client.post("/v1/tools/manage", json={"group": "browser", "enabled": True}, headers=AUTH)).json()
        browser_group2 = next(g for g in res2["groups"] if g["id"] == "browser")
        self.assertTrue(browser_group2["enabled"])
        self.assertEqual(len(hub.extra_tools), 1)
        self.assertTrue(hub.browser_mcp_active())


if __name__ == "__main__":
    unittest.main()
