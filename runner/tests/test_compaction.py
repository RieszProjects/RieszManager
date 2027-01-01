import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from riesz_runner import compaction
from riesz_runner.drivers.antigravity import AntigravityDriver
from riesz_runner.drivers.codex import CodexDriver, DEFAULT_MODEL, context_window_args
from riesz_runner.drivers.gemini import settings_file


class CompactionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.enterContext(patch.dict(os.environ, CODEX_HOME=tmp.name))

    def test_persist_partial_update_reset_and_reject_invalid_batch(self):
        data = {"codex": "135000", "antigravity": "62%"}
        self.assertEqual(compaction.read(self.folder), {})
        compaction.update(self.folder, data)
        for key, bad in [("codex", "20%"), ("claude", "-100"), ("gemini", "101%"),
                         ("dsh", "0%"), ("dsh", "42"), ("unknown", ""), ("claude", True),
                         ("antigravity", "80%%"), ("codex", "123\n")]:
            with self.assertRaises(ValueError):
                compaction.update(self.folder, {"antigravity": "50000", key: bad})
            self.assertEqual(compaction.read(self.folder), data)
        compaction.update(self.folder, {"codex": ""})
        self.assertEqual(compaction.read(self.folder), {"antigravity": "62%"})

    def test_claude_reserve_and_cap(self):
        limits = {"maxTokens": 200000, "autocompactBuffer": 33000}
        self.assertEqual(compaction.claude_window("120000", limits), 153000)
        self.assertEqual(compaction.claude_window("280000", limits), 200000)

    def test_references_distinguish_defaults_from_window_size(self):
        refs = compaction.defaults("gemini-4-carbon-high")
        self.assertEqual(refs["codex"], {"value": "360000", "cap": 784800})
        self.assertEqual(refs["antigravity"]["value"], "512000")
        self.assertEqual(compaction.threshold("50%", refs["antigravity"]["window"]), 524288)
        self.assertEqual(refs["gemini"]["value"], "50%")
        self.assertEqual(refs["dsh"]["value"], "80%")
        self.assertNotIn("antigravity", compaction.defaults("unknown-model"))
        self.assertNotIn("claude", refs)
        self.assertEqual(compaction.read(self.folder), {})

    def test_codex_threshold_expands_window_and_checks_catalog_before_saving(self):
        self.assertEqual(context_window_args(None, "500000"), ["-c", "model_context_window=555556"])
        self.assertEqual(context_window_args(None, "120000"), ["-c", "model_context_window=400000"])
        models = [{"slug": DEFAULT_MODEL, "context_window": 272000, "max_context_window": 600000}]
        (self.folder / "models_cache.json").write_text(json.dumps({"models": models}))
        self.assertEqual(compaction.codex_reference(), {"value": "360000", "cap": 540000})
        compaction.update(self.folder, {"codex": "540000"})
        with self.assertRaisesRegex(ValueError, "540,000"):
            compaction.update(self.folder, {"codex": "540001"})
        self.assertEqual(compaction.read(self.folder), {"codex": "540000"})
        self.assertEqual(context_window_args(None, "540000"), ["-c", "model_context_window=600000"])
        self.assertEqual(context_window_args("unknown", "500000"), [])

    def test_gemini_and_dsh_overrides_do_not_replace_defaults(self):
        default = Path(settings_file(self.folder))
        custom = Path(settings_file(self.folder, "65%"))
        self.assertNotIn("model", json.loads(default.read_text()))
        self.assertEqual(json.loads(custom.read_text())["model"]["compressionThreshold"], .65)
        patch = Path(compaction.dsh_patch(self.folder, "70%"))
        self.assertEqual(json.loads(patch.read_text()), [{"id": "compaction-basic", "config": {"thresholdRatio": .7}}])

    async def test_acp_usage_updates_follow_current_model(self):
        driver = AntigravityDriver(cwd=str(self.folder), sink=AsyncMock(), compact_limit="65%")
        self.assertEqual(driver._env()["AGY_CLI_AUTO_COMPACT_OVERRIDE"], "65%")
        for window in (1000000, 200000):
            await driver._notification("session/update", {"update": {"sessionUpdate": "usage_update",
                                                                     "used": 3000, "size": window}})
            self.assertEqual(driver.context["compactAt"], window * 65 // 100)

    async def test_codex_respects_native_ceiling(self):
        for value, expected in ((None, 180000), ("100000", 100000), ("500000", 180000)):
            driver = CodexDriver(cwd=str(self.folder), sink=AsyncMock(), compact_limit=value)
            await driver._notification("thread/tokenUsage/updated", {"tokenUsage": {"modelContextWindow": 190000}})
            self.assertEqual(driver.context["compactAt"], expected)
