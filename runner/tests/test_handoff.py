"""Moving a conversation to another harness (handoff.py)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from riesz_runner import handoff
from riesz_runner.transcript import TranscriptView

ITEMS = [
    {"kind": "user", "key": "u1", "seq": 1, "text": "看看目录", "images": []},
    {"kind": "assistant", "key": "a1", "seq": 2, "blocks": [
        {"type": "thinking", "text": "secret reasoning", "redacted": False},
        {"type": "text", "text": "我先列一下。"},
        {"type": "tool", "id": "t1", "name": "Bash", "input": {"command": "ls"}, "result": {"text": "a.txt\nb.txt", "isError": False}},
    ]},
    {"kind": "assistant", "key": "a2", "seq": 3, "blocks": [{"type": "text", "text": "有两个文件。"}]},
    {"kind": "notice", "key": "n1", "seq": 4, "text": "overloaded — retrying"},
    {"kind": "user", "key": "u2", "seq": 5, "text": "删掉 b", "images": [{"ref": "x", "mediaType": "image/png"}]},
    {"kind": "assistant", "key": "a3", "seq": 6, "blocks": [
        {"type": "tool", "id": "t2", "name": "Bash", "input": {"command": "rm b.txt"}, "result": None}]},
    {"kind": "interrupted", "key": "i1", "seq": 7},
]


class ConversationTest(unittest.TestCase):
    def test_alternating_without_thinking(self):
        msgs = handoff.conversation(ITEMS)
        self.assertEqual([m["role"] for m in msgs], ["user", "assistant", "user", "assistant"])
        self.assertNotIn("secret reasoning", json.dumps(msgs, ensure_ascii=False))
        self.assertIn("【调用工具 Bash】ls\n【结果】a.txt\nb.txt", msgs[1]["text"])
        self.assertIn("有两个文件。", msgs[1]["text"])
        self.assertIn("[附图 1 张，没有转过来]", msgs[2]["text"])
        self.assertIn("【没有结果", msgs[3]["text"])
        self.assertIn("被用户中断", msgs[3]["text"])

    def test_long_output_is_cut(self):
        item = {"kind": "assistant", "blocks": [{"type": "tool", "name": "Read", "input": {"file_path": "/a"},
                                                 "result": {"text": "x" * 5000, "isError": False}}]}
        text = handoff.conversation([{"kind": "user", "text": "hi"}, item])[1]["text"]
        self.assertLess(len(text), 2000)
        self.assertIn("省略 3500 字", text)


class ClaudeTranscriptTest(unittest.TestCase):
    def test_written_transcript_reads_back(self):
        projects = Path(tempfile.mkdtemp())
        msgs = handoff.conversation(ITEMS)
        records = handoff.claude_records(msgs, "11111111-2222-4333-8444-555555555555", "/w/my_proj", "gpt-6.2-sol", "整理目录")
        path = handoff.write_claude_transcript(projects, "/w/my_proj", records, "11111111-2222-4333-8444-555555555555")
        self.assertEqual(path.parent.name, "-w-my-proj")
        view = TranscriptView()
        offset = 0
        for line in path.read_text().splitlines():
            view.feed_line(line, offset)
            offset += len(line) + 1
        self.assertEqual(view.items, [])                    # the web app shows the source's own items instead
        self.assertTrue(all(r.get("rzHandoff") for r in records if r.get("type") in ("user", "assistant")))
        parents = [r.get("parentUuid") for r in records if r.get("type") in ("user", "assistant")]
        uuids = [r.get("uuid") for r in records if r.get("type") in ("user", "assistant")]
        self.assertEqual(parents[1:], uuids[:-1])          # one chain
        with self.assertRaises(FileExistsError):
            handoff.write_claude_transcript(projects, "/w/my_proj", records, "11111111-2222-4333-8444-555555555555")


class CodexItemsTest(unittest.TestCase):
    def test_responses_items(self):
        items = handoff.responses_items([{"role": "user", "text": "a"}, {"role": "assistant", "text": "b"}])
        self.assertEqual(items[0], {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "a"}]})
        self.assertEqual(items[1]["content"][0]["type"], "output_text")

    def test_display_items_come_first(self):
        shown = handoff.display_items(ITEMS, "abcdef12-0000", "codex")
        self.assertTrue(all(i["seq"] < 1 for i in shown))
        self.assertEqual([i["seq"] for i in shown], sorted(i["seq"] for i in shown))
        self.assertEqual(shown[-1]["text"], "从这里起改用 Codex 继续")       # the divider, last
        again = handoff.display_items(shown, "11112222-0000", "dsh")     # handed on again: keys stay unique
        self.assertEqual(len({i["key"] for i in again}), len(again))


class PlainHistoryTest(unittest.TestCase):
    def test_history_in_front_of_a_message_is_hidden(self):
        msgs = handoff.conversation(ITEMS)
        text = handoff.history_text(msgs, handoff.preface("claude", "claude-opus-5-5")) + "\n\n接着做"
        self.assertEqual(handoff.strip_history(text), "接着做")
        self.assertEqual(handoff.strip_history(handoff.history_text(msgs, handoff.preface("codex", None))), "")
        self.assertEqual(handoff.strip_history("普通消息"), "普通消息")
        self.assertEqual(handoff.strip_history(" " + text), "接着做")          # handed back with leading space
        from riesz_runner.harnesses import _shown
        shown = _shown([{"kind": "user", "text": "/plan"}, {"kind": "user", "text": " " + text}])
        self.assertEqual([i["text"] for i in shown], ["/plan", "接着做"])     # what the web app shows

    def test_fit_keeps_the_latest(self):
        msgs = [{"role": "user", "text": "a" * 100}, {"role": "assistant", "text": "b" * 100},
                {"role": "user", "text": "c" * 100}, {"role": "assistant", "text": "d" * 100}]
        kept = handoff.fit(msgs, 250, "/rec.md")
        self.assertEqual(kept[0]["role"], "user")
        self.assertIn("更早的 2 条消息", kept[0]["text"])
        self.assertIn("/rec.md", kept[0]["text"])
        self.assertTrue(kept[-1]["text"].startswith("d"))

    def test_long_history_in_several_messages(self):
        msgs = [{"role": "user" if i % 2 == 0 else "assistant", "text": f"第{i}条，" + "中文内容" * 4000} for i in range(12)]
        history = handoff.history_text(msgs, handoff.preface("claude", None))
        parts = handoff.split_message(history, "新消息")
        self.assertGreater(len(parts), 1)
        self.assertTrue(all(len(part.encode()) <= handoff.MESSAGE_BYTES for part in parts))
        self.assertTrue(all(part.startswith(handoff.PREFACE_START) for part in parts))        # the web app hides them
        self.assertTrue(all(part.endswith(handoff.PART_NOTE) for part in parts[:-1]))
        self.assertTrue(parts[-1].endswith("新消息"))                                          # the user's words, whole
        self.assertEqual([handoff.strip_history(part) for part in parts], [""] * (len(parts) - 1) + ["新消息"])
        self.assertTrue(all(f"第{i}条" in "".join(parts) for i in range(12)))
        self.assertEqual(handoff.split_message("[以下是从 X]\n\n【用户】hi\n\n" + handoff.HISTORY_END, "ok"),
                         ["[以下是从 X]\n\n【用户】hi\n\n" + handoff.HISTORY_END + "\n\nok"])

    def test_one_record_bigger_than_a_message(self):
        history = handoff.history_text([{"role": "user", "text": "长" * 200_000}], "[以下是从 X 会话转过来的历史记录。]")
        parts = handoff.split_message(history, "末尾")
        self.assertTrue(all(len(part.encode()) <= handoff.MESSAGE_BYTES for part in parts))
        self.assertEqual(sum(part.count("长") for part in parts), 200_000)
        self.assertTrue(parts[-1].endswith("末尾"))

    def test_parts_and_their_replies_hidden(self):
        from riesz_runner.harnesses import _shown
        part = "[以下是从 X 会话转过来的历史记录。]\n（第 1/2 部分）\n\n【用户】旧\n\n" + handoff.PART_NOTE
        last = "[以下是从 X 会话转过来的历史记录。]\n（第 2/2 部分）\n\n" + handoff.HISTORY_END + "\n\n新问题"
        items = [{"kind": "user", "text": part}, {"kind": "assistant", "blocks": [{"type": "text", "text": "收到"}]},
                 {"kind": "user", "text": last}, {"kind": "assistant", "blocks": [{"type": "text", "text": "回答"}]}]
        self.assertEqual([(i["kind"], i.get("text") or i["blocks"][0]["text"]) for i in _shown(items)],
                         [("user", "新问题"), ("assistant", "回答")])

    def test_since_last_compaction(self):
        items = [{"kind": "user", "text": "old"}, {"kind": "compact", "summary": "摘要"}, {"kind": "user", "text": "new"}]
        self.assertEqual([i.get("text") for i in handoff.since_last_compaction(items)], [None, "new"])

    def test_display_items_tags_transcript_image_refs(self):
        items = [
            {"kind": "user", "key": "u1", "text": "pic", "images": [
                {"ref": "123:message.content.0", "mediaType": "image/png"},
                {"ref": "file:/tmp/up/a.png", "mediaType": "image/png"},
            ]},
        ]
        shown = handoff.display_items(items, "11111111-1111-4111-8111-111111111111", "codex")
        self.assertEqual(shown[0]["images"][0]["ref"], "sid:11111111-1111-4111-8111-111111111111:123:message.content.0")
        self.assertEqual(shown[0]["images"][1]["ref"], "file:/tmp/up/a.png")
        # Multi-hop preserves the original owner sid and never mutates the input.
        hop2 = handoff.display_items(shown, "22222222-2222-4222-8222-222222222222", "antigravity")
        self.assertEqual(hop2[0]["images"][0]["ref"], "sid:11111111-1111-4111-8111-111111111111:123:message.content.0")
        self.assertEqual(items[0]["images"][0]["ref"], "123:message.content.0")


class HandoffImageAndHoldTest(unittest.IsolatedAsyncioTestCase):
    async def test_serve_image_across_handoff_chain(self):
        import base64
        from types import SimpleNamespace
        from riesz_runner.server import _serve_image
        from riesz_runner.store import SessionStore

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            projects = root / "projects"
            uploads = root / "uploads"
            uploads.mkdir()
            pdir = projects / "-w-proj"
            pdir.mkdir(parents=True)
            png = b"\x89PNG\r\n\x1a\nfake"
            sid_claude = "11111111-1111-4111-8111-111111111111"
            sid_codex = "22222222-2222-4222-8222-222222222222"
            sid_other = "33333333-3333-4333-8333-333333333333"
            rec = {"type": "user", "message": {"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": base64.b64encode(png).decode()}},
            ]}}
            (pdir / f"{sid_claude}.jsonl").write_text(json.dumps(rec) + "\n", encoding="utf-8")
            store = SessionStore(projects)
            store.refresh()

            up = uploads / "a.png"
            up.write_bytes(png)
            hub = SimpleNamespace(
                cfg=SimpleNamespace(uploads_dir=uploads),
                store=store,
                prefs=SimpleNamespace(get=lambda s: {}),
                harnesses=SimpleNamespace(records={sid_codex: {"handoffFrom": sid_claude}}),
            )
            # Tagged ref resolves through the chain
            r1 = _serve_image(hub, sid_codex, f"sid:{sid_claude}:0:message.content.0")
            self.assertEqual(r1.status, 200)
            self.assertEqual(r1.body, png)
            # Legacy untagged ref also resolves through the chain
            r2 = _serve_image(hub, sid_codex, "0:message.content.0")
            self.assertEqual(r2.status, 200)
            self.assertEqual(r2.body, png)
            # Unrelated session cannot read another session's image
            r3 = _serve_image(hub, sid_other, f"sid:{sid_claude}:0:message.content.0")
            self.assertEqual(r3.status, 404)
            # Uploaded file works on Claude session too
            r4 = _serve_image(hub, sid_claude, f"file:{up}")
            self.assertEqual(r4.status, 200)

    async def test_message_sent_during_handoff_is_held_and_forwarded(self):
        from unittest.mock import AsyncMock
        from types import SimpleNamespace
        from riesz_runner.delivery import Delivery

        held_list: dict[str, list] = {}
        forwarded: list[tuple] = []

        class FakeHub:
            def __init__(self):
                self._handing_off = {"src"}
                self._handoff_held = held_list
                self.prefs = SimpleNamespace(get=lambda s: {"handedOffTo": "dst"} if s == "src_done" else {})
                self.harnesses = SimpleNamespace(records={"dst": {"cwd": "/w"}}, has=lambda s: s == "dst", send=AsyncMock(
                    side_effect=lambda sid, text, att, uid, **kw: forwarded.append((sid, text, att, uid)) or {"uuid": uid, "held": False}
                ))
                self.broadcast_session = AsyncMock()
                self.clear_interrupted = AsyncMock()

            def final_handoff_target(self, sid):
                return "dst" if sid == "src_done" else sid

            def session_state(self, sid):
                return {"queue": []}

            async def hold_during_handoff(self, sid, uid, text, att, opts):
                self._handoff_held.setdefault(sid, []).append({"uuid": uid, "text": text, "attachments": att, "preview": text, "options": opts, "ts": 0})

        hub = FakeHub()
        from unittest.mock import Mock
        hub.system_messages = Mock()
        history = SimpleNamespace(record=lambda *a, **kw: None)
        delivery = Delivery(hub, history)

        res = await delivery.send("src", "带着截图的消息", [{"path": "/up/a.png", "mime": "image/png"}], "u-1")
        self.assertTrue(res["held"])
        self.assertEqual(len(held_list["src"]), 1)
        self.assertEqual(forwarded, [])

        # Once handed off, messages to the old id redirect to the new target
        hub._handing_off.clear()
        res2 = await delivery.send("src_done", "补发", [], "u-2")
        self.assertFalse(res2["held"])
        self.assertEqual(forwarded[0][:2], ("dst", "补发"))
        hub.system_messages.prompt.assert_called_once_with("dst", "u-2")


class WorkspaceContextHandoffTest(unittest.TestCase):
    def test_claude_to_antigravity_carries_claude_memory_and_rules_without_duplicating_gemini(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            home = root / "home"
            projects = home / ".claude/projects"
            ws_root = root / "work"
            proj = ws_root / "app"
            sub = proj / "pkg"
            (proj / ".git").mkdir(parents=True)
            (proj / ".claude/rules").mkdir(parents=True)
            sub.mkdir(parents=True)
            (proj / "CLAUDE.md").write_text("始终运行 pytest。", encoding="utf-8")
            (proj / ".claude/rules/style.md").write_text("保持函数简短。", encoding="utf-8")
            (proj / "GEMINI.md").write_text("Antigravity 原生规则", encoding="utf-8")
            (sub / "CLAUDE.local.md").write_text("子目录本地偏好", encoding="utf-8")

            mem_dir = handoff.claude_project_dir(projects, str(proj.resolve())) / "memory"
            mem_dir.mkdir(parents=True)
            (mem_dir / "MEMORY.md").write_text("- [偏好](prefs.md) — 核心偏好\n", encoding="utf-8")
            (mem_dir / "prefs.md").write_text("不要修改数据库迁移文件。", encoding="utf-8")

            ctx = handoff.collect_workspace_context(
                str(sub), "antigravity", source="claude",
                projects_dir=projects, workspace_root=ws_root, claude_home=home / ".claude", home_dir=home,
            )
            self.assertIn("始终运行 pytest。", ctx)
            self.assertIn("保持函数简短。", ctx)
            self.assertIn("子目录本地偏好", ctx)
            self.assertIn("核心偏好", ctx)
            self.assertIn("不要修改数据库迁移文件。", ctx)
            self.assertNotIn("Antigravity 原生规则", ctx)

            no_memory = handoff.collect_workspace_context(
                str(sub), "antigravity", source="claude", private_memory=False,
                projects_dir=projects, workspace_root=ws_root, claude_home=home / ".claude", home_dir=home,
            )
            self.assertIn("始终运行 pytest。", no_memory)
            self.assertNotIn("核心偏好", no_memory)
            self.assertNotIn("不要修改数据库迁移文件。", no_memory)

            # Embedded in preface -> still hidden from web UI bubbles and not repeated across split chunks.
            head = handoff.preface("claude", "opus", workspace_context=ctx)
            msgs = [{"role": "user", "text": "a" * 90_000}, {"role": "assistant", "text": "b" * 90_000}]
            hist = handoff.history_text(msgs, head)
            self.assertEqual(handoff.strip_history(hist + "\n\n继续"), "继续")
            parts = handoff.split_message(hist, "继续")
            self.assertGreater(len(parts), 1)
            self.assertEqual("".join(parts).count("不要修改数据库迁移文件。"), 1)
            self.assertEqual([handoff.strip_history(p) for p in parts], [""] * (len(parts) - 1) + ["继续"])

    def test_antigravity_to_claude_carries_gemini_rules_and_artifacts_without_duplicating_claude(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            home = root / "home"
            projects = home / ".claude/projects"
            proj = root / "proj"
            (proj / ".git").mkdir(parents=True)
            (proj / "CLAUDE.md").write_text("Claude 原生规则", encoding="utf-8")
            (proj / "GEMINI.md").write_text("Antigravity 项目规则", encoding="utf-8")
            mem_dir = handoff.claude_project_dir(projects, str(proj.resolve())) / "memory"
            mem_dir.mkdir(parents=True)
            (mem_dir / "MEMORY.md").write_text("Claude 原生记忆", encoding="utf-8")
            sid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
            brain = home / ".gemini/antigravity-cli/brain" / sid
            brain.mkdir(parents=True)
            (brain / "implementation_plan.md").write_text("先做 A 再做 B。", encoding="utf-8")

            ctx = handoff.collect_workspace_context(
                str(proj), "claude", source="antigravity", source_session_id=sid,
                projects_dir=projects, claude_home=home / ".claude", home_dir=home,
            )
            self.assertIn("Antigravity 项目规则", ctx)
            self.assertIn("先做 A 再做 B。", ctx)
            self.assertNotIn("Claude 原生规则", ctx)
            self.assertNotIn("Claude 原生记忆", ctx)

    def test_same_harness_fork_returns_empty_and_budget_lists_omitted_paths(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            home = root / "home"
            projects = home / ".claude/projects"
            proj = root / "proj"
            (proj / ".git").mkdir(parents=True)
            (proj / "CLAUDE.md").write_text("规则", encoding="utf-8")
            self.assertEqual(
                handoff.collect_workspace_context(str(proj), "claude", source="claude", projects_dir=projects, home_dir=home),
                "",
            )
            mem_dir = handoff.claude_project_dir(projects, str(proj.resolve())) / "memory"
            mem_dir.mkdir(parents=True)
            (mem_dir / "MEMORY.md").write_text("- [a](a.md)\n- [b](b.md)\n", encoding="utf-8")
            (mem_dir / "a.md").write_text("甲" * 600, encoding="utf-8")
            (mem_dir / "b.md").write_text("乙" * 600, encoding="utf-8")
            ctx = handoff.collect_workspace_context(
                str(proj), "codex", source="claude",
                projects_dir=projects, home_dir=home, budget=950, file_limit=700,
            )
            self.assertIn("MEMORY.md", ctx)
            self.assertIn("其余未展开的记忆/规则文件", ctx)
            self.assertIn("b.md", ctx)


if __name__ == "__main__":
    unittest.main()
