"""Binary-stamp cache invalidation for Claude Code capability and context-window probes."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

from riesz_runner.config import Config
from riesz_runner.context_limits import ContextLimits
from riesz_runner.probe import CapabilityProbe


class ClaudeBinaryStampCacheTest(unittest.IsolatedAsyncioTestCase):
    async def test_symlink_or_mtime_update_invalidates_probe_and_context_caches_at_once(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            v1 = tmp / "claude-2.1.322"
            v2 = tmp / "claude-2.1.358"
            v1.write_text("#!/bin/sh\n", encoding="utf-8")
            v2.write_text("#!/bin/sh\n", encoding="utf-8")
            os.utime(v1, ns=(1_000_000_000, 1_000_000_000))
            os.utime(v2, ns=(2_000_000_000, 2_000_000_000))
            link = tmp / "claude"
            link.symlink_to(v1)

            cfg = Config(
                workspace_root=tmp, claude_home=tmp / "home", claude_bin=str(link),
                state_dir=tmp / "state", socket_path=tmp / "r.sock",
                browser_enabled=False, token="t" * 32,
            )
            probe = CapabilityProbe(cfg)
            probe._probe = AsyncMock(side_effect=[
                {"commands": [], "models": [{"value": "opus", "resolvedModel": "claude-opus-5-5"}], "agents": [], "permissionMode": "default"},
                {"commands": [], "models": [{"value": "opus", "resolvedModel": "claude-opus-5-6"}], "agents": [], "permissionMode": "default"},
            ])
            limits = ContextLimits(cfg)
            limits._probe = AsyncMock(side_effect=[
                {"maxTokens": 200_000, "categories": [{"kind": "buffer", "tokens": 33_000}]},
                {"maxTokens": 1_000_000, "categories": [{"kind": "buffer", "tokens": 33_000}]},
            ])

            first = await probe.get(str(tmp))
            self.assertEqual(first["models"][0]["resolvedModel"], "claude-opus-5-5")
            # Second call with unchanged binary hits the cache.
            self.assertEqual((await probe.get(str(tmp)))["models"][0]["resolvedModel"], "claude-opus-5-5")
            self.assertEqual(probe._probe.await_count, 1)

            self.assertEqual((await limits.get("opus"))["maxTokens"], 200_000)
            self.assertEqual((await limits.get("opus"))["maxTokens"], 200_000)
            self.assertEqual(limits._probe.await_count, 1)

            # Simulate `claude update` atomically repointing ~/.local/bin/claude to a newer version binary.
            new_link = tmp / "claude.new"
            new_link.symlink_to(v2)
            new_link.replace(link)

            second = await probe.get(str(tmp))
            self.assertEqual(second["models"][0]["resolvedModel"], "claude-opus-5-6")
            self.assertEqual(probe._probe.await_count, 2)

            self.assertEqual((await limits.get("opus"))["maxTokens"], 1_000_000)
            self.assertEqual(limits._probe.await_count, 2)


if __name__ == "__main__":
    unittest.main()
