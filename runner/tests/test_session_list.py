"""The session list returns every session: a cap would silently drop the oldest from the web page."""

from __future__ import annotations

import json
import tempfile
import time
import unittest
from pathlib import Path

import aiohttp
from aiohttp import web

from riesz_runner.config import Config
from riesz_runner.server import build_app

TOKEN = "t" * 32
COUNT = 2100                                  # past every cap the list ever had (500, 1000, 2000)


class SessionListTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-session-list-"))
        work = self.tmp / "work"
        work.mkdir()
        state = self.tmp / "state"
        state.mkdir()
        now = time.time()
        records = [{"id": f"00000000-0000-4000-8000-{i:012d}", "harness": "codex", "cwd": str(work),
                    "createdAt": now - 86400 * i, "updatedAt": now - 86400 * i, "promptCount": 1}
                   for i in range(COUNT)]
        (state / "harness_sessions.json").write_text(json.dumps({"sessions": records}), encoding="utf-8")
        socket = self.tmp / "r.sock"
        cfg = Config(workspace_root=self.tmp, claude_home=self.tmp / "claude", claude_bin="claude",
                     state_dir=state, socket_path=socket, browser_enabled=False, token=TOKEN)
        runner = web.AppRunner(build_app(cfg))
        await runner.setup()
        await web.UnixSite(runner, str(socket)).start()
        self.addAsyncCleanup(runner.cleanup)
        self.http = aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(socket)))
        self.addAsyncCleanup(self.http.close)

    async def listing(self, query: str = "") -> list[dict]:
        async with self.http.get("http://runner/v1/sessions" + query, headers={"Authorization": f"Bearer {TOKEN}"}) as res:
            self.assertEqual(res.status, 200)
            return (await res.json())["sessions"]

    async def test_every_session_including_the_oldest(self) -> None:
        sessions = await self.listing()
        self.assertEqual(len(sessions), COUNT)
        self.assertIn(f"00000000-0000-4000-8000-{COUNT - 1:012d}", {s["sessionId"] for s in sessions})

    async def test_an_explicit_limit_still_applies(self) -> None:
        self.assertEqual(len(await self.listing("?limit=5")), 5)


if __name__ == "__main__":
    unittest.main()
