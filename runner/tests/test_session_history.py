"""Tests for unified conversation history search and reading (`session_history.py` & `tools.py`)."""

from __future__ import annotations

import io
import json
import shutil
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from aiohttp.test_utils import TestServer

from riesz_runner import client as cli_client
from riesz_runner import handoff, tools as tools_mod
from riesz_runner.config import Config
from riesz_runner.drivers.base import assistant_item, command_item, notice_item, output_item, tool_block, tool_result, user_item
from riesz_runner.memory import END, MARKER
from riesz_runner.server import HUB, build_app

TOKEN = "h" * 32


def _config(tmp: Path) -> Config:
    return Config(
        workspace_root=tmp / "ws",
        claude_home=tmp / "claude",
        claude_bin="claude",
        state_dir=tmp / "state",
        socket_path=tmp / "state" / "run" / "runner.sock",
        token=TOKEN,
        login_shell=False,
        browser_enabled=False,
    )


class SessionHistoryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-history-test-"))
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        (self.tmp / "ws" / "demo").mkdir(parents=True, exist_ok=True)
        self.cfg = _config(self.tmp)
        self.cfg.socket_path.parent.mkdir(parents=True, exist_ok=True)
        self.app = build_app(self.cfg)
        self.server = TestServer(self.app)
        await self.server.start_server()
        self.addAsyncCleanup(self.server.close)
        self.hub = self.app[HUB]

        # Build a realistic 3-hop handed-off session chain:
        #   sid_claude (claude) -> sid_codex (codex) -> sid_agy (antigravity)
        # where sid_codex and sid_agy also share an 8-char UUIDv7-style prefix "01a2ba14"!
        self.sid_claude = "11111111-1111-4111-8111-111111111111"
        self.sid_codex = "01a2ba14-1111-7111-8111-111111111111"
        self.sid_agy = "01a2ba14-2222-7222-8222-222222222222"
        self.cwd = str(self.tmp / "ws" / "demo")

        # 1) Write Claude transcript + built-in Claude subagent transcript on disk
        proj_dir = handoff.claude_project_dir(self.cfg.projects_dir, self.cwd)
        proj_dir.mkdir(parents=True, exist_ok=True)
        claude_jsonl = proj_dir / f"{self.sid_claude}.jsonl"
        long_output = "LINE-" + ("0123456789" * 650) + "-END_MARKER_ALPHA"
        claude_records = [
            {
                "type": "user",
                "uuid": "u-1",
                "timestamp": "2026-12-25T10:00:00.000Z",
                "cwd": self.cwd,
                "message": {
                    "role": "user",
                    "content": "请检查 alpha_secret_config 的初始端口配置" + MARKER + '[{"scope":"project","title":"规范"}]' + END,
                },
            },
            {
                "type": "assistant",
                "uuid": "a-1",
                "timestamp": "2026-12-25T10:00:05.000Z",
                "cwd": self.cwd,
                "message": {
                    "role": "assistant",
                    "model": "claude-opus-4-6",
                    "content": [
                        {"type": "thinking", "thinking": "先读取配置文件核对端口 18573 与 18579"},
                        {"type": "tool_use", "id": "toolu_alpha_01", "name": "Bash", "input": {"command": "cat config.yml"}},
                    ],
                },
            },
            {
                "type": "user",
                "uuid": "u-1-res",
                "timestamp": "2026-12-25T10:00:06.000Z",
                "cwd": self.cwd,
                "message": {
                    "role": "user",
                    "content": [{"type": "tool_result", "tool_use_id": "toolu_alpha_01", "content": long_output}],
                },
            },
            {
                "type": "assistant",
                "uuid": "a-2",
                "timestamp": "2026-12-25T10:00:08.000Z",
                "cwd": self.cwd,
                "message": {
                    "role": "assistant",
                    "model": "claude-opus-4-6",
                    "content": [{"type": "text", "text": "初始端口核对完毕：主站 18573，园区 18579。"}],
                },
            },
            {
                "type": "user",
                "uuid": "u-compact",
                "isCompactSummary": True,
                "timestamp": "2026-12-25T11:00:00.000Z",
                "cwd": self.cwd,
                "message": {"role": "user", "content": "早期压缩摘要：记录了端口 18573 与 COMPACT_BADGE_99"},
            },
        ]
        claude_jsonl.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in claude_records) + "\n", encoding="utf-8")

        sub_dir = proj_dir / self.sid_claude / "subagents"
        sub_dir.mkdir(parents=True, exist_ok=True)
        (sub_dir / "agent-sub1.meta.json").write_text(
            json.dumps({"toolUseId": "toolu_sub_01", "description": "独立盲审子代理", "agentType": "Explore", "finished": True}),
            encoding="utf-8",
        )
        (sub_dir / "agent-sub1.jsonl").write_text(
            "\n".join([
                json.dumps({
                    "type": "user", "isSidechain": True, "uuid": "su-1",
                    "timestamp": "2026-12-25T10:05:00.000Z",
                    "message": {"role": "user", "content": "请盲审报告 28 的表格"},
                }, ensure_ascii=False),
                json.dumps({
                    "type": "assistant", "isSidechain": True, "uuid": "sa-1",
                    "timestamp": "2026-12-25T10:05:10.000Z",
                    "message": {"role": "assistant", "model": "claude-sonnet-4-6",
                                "content": [{"type": "text", "text": "盲审结论：SUBAGENT_VERDICT_PASS"}]},
                }, ensure_ascii=False),
            ]) + "\n",
            encoding="utf-8",
        )

        self.hub.store.refresh()
        claude_view = await self.hub.catch_up(self.sid_claude)
        assert claude_view is not None

        # 2) Hand off Claude -> Codex -> Antigravity
        codex_imported = handoff.display_items(claude_view.items, self.sid_claude, "codex")
        codex_own = [
            user_item("cx-u1", "第二阶段：测试 gpt-6.1-terra 的校对延迟", ts="2026-12-27T20:15:00Z"),
            assistant_item(
                "cx-a1",
                [
                    {"type": "thinking", "text": "比较 800 条口述样本的中位延迟"},
                    tool_block("call_codex_bench", "Bash", {"command": "python bench.py"}, tool_result("median=1.18s BENCH_OK")),
                    {"type": "text", "text": "800 次校对实测完成，中位耗时 1.18 秒。"},
                ],
                ts="2026-12-27T20:16:00Z",
                model="gpt-6.3-astra",
            ),
            command_item("cx-cmd", "/status", ""),
            output_item("cx-out", "codex status clean"),
        ]
        self.hub.prefs.remember(self.sid_claude, handedOffTo=self.sid_codex)
        self.hub.harnesses.records[self.sid_codex] = {
            "id": self.sid_codex, "harness": "codex", "cwd": self.cwd,
            "handoffFrom": self.sid_claude, "handedOffTo": self.sid_agy,
            "promptCount": 2, "createdAt": 1798400000, "updatedAt": 1798400100,
        }
        self.hub.harnesses.cache_dir.mkdir(parents=True, exist_ok=True)
        (self.hub.harnesses.cache_dir / f"{self.sid_codex}.imported.json").write_text(
            json.dumps({"items": codex_imported}, ensure_ascii=False), encoding="utf-8"
        )
        (self.hub.harnesses.cache_dir / f"{self.sid_codex}.json").write_text(
            json.dumps({"items": codex_own}, ensure_ascii=False), encoding="utf-8"
        )

        agy_imported = handoff.display_items(codex_imported + codex_own, self.sid_codex, "antigravity")
        prefaced_first = (
            handoff.preface("codex", "gpt-6.3-astra")
            + "\n\n【用户】旧历史\n\n"
            + handoff.HISTORY_END
            + "\n\n第三阶段：在 Antigravity 中检查能否找回第一阶段的端口配置"
        )
        agy_own = [
            user_item("ag-part1", handoff.preface("codex", "gpt-6.3-astra") + "\n（第 1/2 部分）\n\n旧历史\n\n" + handoff.PART_NOTE,
                      ts="2026-12-31T01:00:00Z"),
            assistant_item("ag-ack", [{"type": "text", "text": "收到"}], ts="2026-12-31T01:00:01Z", model="gemini-4-neon-high"),
            user_item("ag-u1", prefaced_first, ts="2026-12-31T01:00:02Z"),
            assistant_item(
                "ag-a1",
                [{"type": "text", "text": "正在调用 history_search 检索跨交接完整记录。"}],
                ts="2026-12-31T01:00:10Z",
                model="gemini-4-neon-high",
            ),
        ]
        self.hub.harnesses.records[self.sid_agy] = {
            "id": self.sid_agy, "harness": "antigravity", "cwd": self.cwd,
            "handoffFrom": self.sid_codex, "promptCount": 3,
            "title": "跨工具历史测试会话", "createdAt": 1798600000, "updatedAt": 1798600200,
        }
        (self.hub.harnesses.cache_dir / f"{self.sid_agy}.imported.json").write_text(
            json.dumps({"items": agy_imported}, ensure_ascii=False), encoding="utf-8"
        )
        (self.hub.harnesses.cache_dir / f"{self.sid_agy}.json").write_text(
            json.dumps({"items": agy_own}, ensure_ascii=False), encoding="utf-8"
        )

    async def _call(self, name: str, caller: str | None = None, **kwargs: object) -> tuple[str, bool]:
        res = await tools_mod.run(self.hub, caller or self.sid_agy, name, kwargs)
        return res["content"][0]["text"], bool(res["isError"])

    async def test_outline_spans_compactions_and_handoffs_without_memory_or_carrier_noise(self) -> None:
        out, err = await self._call("history_search")
        self.assertFalse(err, out)
        self.assertIn("共 4 轮", out)
        self.assertIn("跨工具交接 2 次", out)
        self.assertIn("上下文压缩 1 次", out)
        self.assertIn("子代理 1 个", out)
        # Injected shared-memory wrapper and multi-part handoff carrier "收到" must be stripped
        self.assertNotIn("共享记忆", out)
        self.assertNotIn("以下是从 Codex", out)
        self.assertIn("#1 [claude/claude-opus-4-6", out)
        self.assertIn("#2 [codex/gpt-6.3-astra", out)
        self.assertIn("#4 [antigravity/gemini-4-neon-high", out)

    async def test_search_across_scopes_tools_thinking_and_compactions(self) -> None:
        # 1) Search pre-compaction, pre-handoff user prompt from Turn #1
        u_hit, err = await self._call("history_search", query="alpha_secret_config", scope="user")
        self.assertFalse(err, u_hit)
        self.assertIn("轮次 #1", u_hit)

        # 2) Search inside tool output across handoff chain
        t_hit, err = await self._call("history_search", query="END_MARKER_ALPHA", tool_name="bash")
        self.assertFalse(err, t_hit)
        self.assertIn("tool_id=toolu_alpha_01", t_hit)

        # 3) Thinking is excluded from scope=all by default, included when include_thinking=True or scope='thinking'
        no_th, _ = await self._call("history_search", query="800 条口述样本")
        self.assertIn("未找到匹配项", no_th)
        th_hit, err = await self._call("history_search", query="800 条口述样本", scope="thinking")
        self.assertFalse(err, th_hit)
        self.assertIn("轮次 #2", th_hit)

        # 4) Compaction summary search
        c_hit, err = await self._call("history_search", query="COMPACT_BADGE_99", scope="compact")
        self.assertFalse(err, c_hit)
        self.assertIn("压缩摘要", c_hit)

        # 5) Invalid regex returns clean ToolError
        bad_re, err = await self._call("history_search", query="[unclosed", regex=True)
        self.assertTrue(err)
        self.assertIn("正则表达式无效", bad_re)

    async def test_read_turn_item_and_paginated_full_tool_output(self) -> None:
        # Read Turn #1 with thinking; large tool output is clipped at tool_output_chars with exact continuation hint
        t1, err = await self._call("history_read", turn=1, include_thinking=True, tool_output_chars=300)
        self.assertFalse(err, t1)
        self.assertIn("先读取配置文件核对端口 18573 与 18579", t1)
        self.assertIn("tool_id='toolu_alpha_01'", t1)

        # Paginate full tool output via tool_id + char_offset + max_chars and reconstruct end marker
        p1, err = await self._call("history_read", tool_id="toolu_alpha_01", char_offset=0, max_chars=2500)
        self.assertFalse(err, p1)
        self.assertIn("char_offset=2500", p1)
        p2, err = await self._call("history_read", tool_id="toolu_alpha_01", char_offset=5000, max_chars=3000)
        self.assertFalse(err, p2)
        self.assertIn("END_MARKER_ALPHA", p2)

        # Negative turn index (-1 = latest turn) and dialogue-only mode (include_tools=False)
        latest, err = await self._call("history_read", turn=-1, include_tools=False)
        self.assertFalse(err, latest)
        self.assertIn("第三阶段：在 Antigravity 中检查能否找回第一阶段的端口配置", latest)

    async def test_subagent_discovery_across_handoff_chain_and_shared_prefix_resolution(self) -> None:
        # Subagent spawned back in the original Claude segment is still discoverable & readable from Antigravity!
        listing, err = await self._call("history_search", subagent_id="list")
        self.assertFalse(err, listing)
        self.assertIn("sub1", listing)
        self.assertIn("独立盲审子代理", listing)

        sub_body, err = await self._call("history_read", subagent_id="toolu_sub_01", turn=1)
        self.assertFalse(err, sub_body)
        self.assertIn("SUBAGENT_VERDICT_PASS", sub_body)

        # Another session querying shared 8-char UUIDv7 prefix "01a2ba14" resolves cleanly because
        # sid_codex handed off to sid_agy (same final_handoff_target)!
        peer_sid = "99999999-9999-4999-8999-999999999999"
        self.hub.harnesses.records[peer_sid] = {
            "id": peer_sid, "harness": "codex", "cwd": self.cwd, "promptCount": 1,
            "createdAt": 1798600300, "updatedAt": 1798600300,
        }
        cross, err = await self._call("history_search", caller=peer_sid, session_id="01a2ba14", query="BENCH_OK")
        self.assertFalse(err, cross)
        self.assertIn("call_codex_bench", cross)

    async def test_cli_history_subcommand_over_unix_socket(self) -> None:
        env_file = self.tmp / ".env"
        env_file.write_text(
            f"RUNNER_TOKEN={TOKEN}\nRUNNER_SOCKET_DIR={self.cfg.socket_path.parent}\n",
            encoding="utf-8",
        )
        from aiohttp import web
        runner = web.AppRunner(self.app)
        await runner.setup()
        site = web.UnixSite(runner, str(self.cfg.socket_path))
        await site.start()
        self.addAsyncCleanup(runner.cleanup)

        buf = io.StringIO()
        import asyncio
        with redirect_stdout(buf):
            rc = await asyncio.to_thread(
                cli_client.main,
                ["--env-file", str(env_file), "history", "01a2ba14", "-q", "18579"],
            )
        self.assertEqual(rc, 0)
        self.assertIn("18579", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
