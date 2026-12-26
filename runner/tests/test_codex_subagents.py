"""Codex native child discovery, live status and read-only history."""
import unittest
from types import SimpleNamespace

from riesz_runner import codex_subagents as children
from riesz_runner.drivers.codex import map_item

from tests.helpers import FakePeer


def activity(kind, child="child", call="start", **fields):
    return map_item({"type": "subAgentActivity", "id": call, "kind": kind, "agentThreadId": child,
                     "agentPath": "/root/review", "startedAtMs": 1700000000000, **fields}, done=True)


class CodexSubagentsTest(unittest.IsolatedAsyncioTestCase):
    def test_one_child_across_turns_and_replay(self):
        record = {"id": "parent"}
        live = set()
        start = activity("started", model="example")
        interaction = activity("interacted", call="send")
        end = activity("completed", call="done")
        self.assertTrue(children.observe(record, [start, interaction], live))
        entry, = children.entries(record, live)
        self.assertTrue(entry["running"])
        self.assertEqual((entry["description"], entry["toolUseId"], entry["model"]), ("review", "start", "example"))
        self.assertTrue(children.observe(record, [end], live))
        self.assertFalse(children.observe(record, [start, interaction, end]))
        self.assertFalse(children.entries(record, live)[0]["running"])
        self.assertTrue(children.observe(record, [interaction], live))
        self.assertEqual(live, {"child"})
        self.assertFalse(children.entries(record, set())[0]["running"])

    def test_ignore_self_peers_and_unrelated_or_invalid_tools(self):
        record = {"id": "parent"}
        self.assertFalse(children.observe(record, [activity("started", "parent"), activity("interacted", "other"),
            activity("completed", "peer"), None, {"blocks": [None, {"type": "tool", "name": "Bash"}]}]))
        self.assertEqual(children.entries(record, set()), [])

    async def test_read_only_verified_child(self):
        thread = {"id": "child", "parentThreadId": "parent", "status": {"type": "active"}, "updatedAt": 123}
        turn = {"status": "completed", "items": [{"type": "agentMessage", "id": "reply", "text": "done"}]}
        peer = FakePeer({"thread/read": {"thread": thread}, "thread/turns/list": {"data": [turn]}})
        harnesses = SimpleNamespace(records={"parent": {"codexAgents": {"child": {}}}},
                                    drivers={"parent": SimpleNamespace(peer=peer, alive=True, cwd=".")})
        self.assertIsNone(await children.items(harnesses, "parent", "unknown"))
        self.assertFalse(peer.requests)
        rows, stamp, running = await children.items(harnesses, "parent", "child")
        self.assertEqual(rows[0]["blocks"][0]["text"], "done")
        self.assertEqual((stamp, running), (123, True))
        self.assertEqual([method for method, _ in peer.requests], ["thread/read", "thread/turns/list"])
        self.assertTrue(all(p["threadId"] == "child" for _, p in peer.requests))
        self.assertFalse(peer.stopped)

    async def test_parent_check_precedes_history_read(self):
        for thread in ({"id": "different", "parentThreadId": "parent"},
                       {"id": "child", "parentThreadId": "different"},
                       {"id": "child", "source": "cli"}):
            peer = FakePeer({"thread/read": {"thread": thread}})
            self.assertIsNone(await children.read_child(peer, "parent", "child", "."))
            self.assertFalse(peer.sent("thread/turns/list"))

    async def test_legacy_parent_metadata(self):
        source = {"subAgent": {"thread_spawn": {"parent_thread_id": "parent"}}}
        peer = FakePeer({"thread/read": {"thread": {"id": "child", "source": source}}})
        self.assertEqual(await children.read_child(peer, "parent", "child", "."), ([], 0, False))
