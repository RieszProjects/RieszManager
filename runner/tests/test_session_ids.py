"""Native mcode session IDs must work wherever a Riesz/Claude UUID works."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest import mock

from riesz_runner import client
from riesz_runner.schedules import validate
from riesz_runner.session_ids import SESSION_ID_RE, UUID_RE
from riesz_runner.shares import Shares
from riesz_runner.tools import Call, ToolError

SID = "mvs_6ff7f847b35f43c990541227b7b9fc46"
UUID = "6e0f5a52-0000-4000-8000-000000000001"


class SessionIdShapeTests(unittest.TestCase):
    def test_mcode_native_and_uuid_ids_are_accepted(self):
        self.assertTrue(SESSION_ID_RE.match(SID))
        self.assertTrue(SESSION_ID_RE.match(UUID))
        self.assertTrue(UUID_RE.match(UUID))
        self.assertFalse(UUID_RE.match(SID))

    def test_non_id_shapes_are_rejected(self):
        for value in ("mvs_" + "a" * 31, "mvs_" + "a" * 33, "mvs_" + "g" * 32,
                      SID + "/items", "../" + SID):
            with self.subTest(value=value):
                self.assertFalse(SESSION_ID_RE.match(value))

    def test_cli_resolves_native_mcode_id_and_unique_prefix(self):
        self.assertEqual(client.resolve(None, SID.upper()), SID)
        with mock.patch.object(client, "all_sessions", return_value=[{"sessionId": SID}]):
            self.assertEqual(client.resolve(None, "mvs_6ff7"), SID)
        with self.assertRaises(client.CliError):
            client.resolve(None, "mvs_")

    def test_schedule_accepts_native_mcode_session_id(self):
        schedule = validate({"sessionId": SID, "prompt": "remind", "after": 10})
        self.assertEqual(schedule["sessionId"], SID)

    def test_share_path_accepts_native_mcode_session_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            shares = Shares(Path(tmp))
            self.assertEqual(shares.root(SID), Path(tmp) / "shared" / SID)



class ToolResolverSessionIdTests(unittest.IsolatedAsyncioTestCase):
    async def test_tool_resolver_accepts_native_mcode_id_and_prefix(self):
        for ident in (SID, "mvs_6ff7"):
            call = object.__new__(Call)
            call.sessions = mock.AsyncMock(return_value=[{"sessionId": SID}])
            self.assertEqual(await call.resolve(ident), SID)
        with self.assertRaises(ToolError):
            await call.resolve("mvs_")


if __name__ == "__main__":
    unittest.main()
