"""Session summaries distinguish managed work from native transcript activity."""
import unittest

from riesz_runner.subagents import child_activity


class ChildActivityTest(unittest.TestCase):
    def test_idle_native_history_is_not_running(self):
        self.assertEqual(child_activity([], 2, 1700000000), {
            "subagents": 2, "subagentsActive": 1700000000, "runningChildren": [],
        })

    def test_running_children_are_managed_sessions_only(self):
        children = [
            {"running": True, "sessionId": "managed"},
            {"running": False, "sessionId": "done"},
            {"running": True, "agentId": "native"},
        ]
        self.assertEqual(child_activity(children), {
            "subagents": 3, "subagentsActive": 2, "runningChildren": ["managed"],
        })
        self.assertEqual(child_activity(children[:2], 5, 1700000000), {
            "subagents": 7, "subagentsActive": 1700000001, "runningChildren": ["managed"],
        })
