"""Model names given to subagent_start / session_new are checked against what the harness offers (tools.py)."""

from __future__ import annotations

import unittest
from typing import Any

from riesz_runner import tools as tools_mod

CODEX = [{"value": "gpt-6.3-astra", "displayName": "GPT-6.3-Astra", "isDefault": True},
         {"value": "gpt-6.2-sol", "displayName": "GPT-6.2-Sol"}]
CLAUDE = [{"value": "default", "displayName": "Default (recommended)"}, {"value": "opus", "displayName": "Opus 5.5"}]


class _Harnesses:
    def __init__(self, models: list[dict[str, Any]]) -> None:
        self._models = models

    async def models(self, harness: str | None = None, **_: Any) -> list[dict[str, Any]]:
        return self._models


class _Hub:
    def __init__(self, models: list[dict[str, Any]]) -> None:
        self.harnesses = _Harnesses(models)


class _Call:
    """Just what _check_model uses: the harness lists, and the runner API for Claude Code's."""

    def __init__(self, models: list[dict[str, Any]] | None = None) -> None:
        self.hub = _Hub(CODEX if models is None else models)
        self.session_id = "11111111-1111-1111-1111-111111111111"

    async def api(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        assert path == "/v1/commands"
        return {"models": CLAUDE}


class CheckModelTest(unittest.IsolatedAsyncioTestCase):
    async def test_id_or_display_name(self):
        self.assertEqual(await tools_mod._check_model(_Call(), "codex", "gpt-6.2-sol"), "gpt-6.2-sol")
        self.assertEqual(await tools_mod._check_model(_Call(), "codex", "GPT-6.3-Astra"), "gpt-6.3-astra")
        self.assertIsNone(await tools_mod._check_model(_Call(), "codex", "  "))

    async def test_a_guess_is_refused_with_the_list(self):
        with self.assertRaises(tools_mod.ToolError) as ctx:
            await tools_mod._check_model(_Call(), "codex", "gpt-5-codex")
        self.assertIn("gpt-6.3-astra", str(ctx.exception))
        self.assertIn("默认", str(ctx.exception))

    async def test_claude_code_takes_full_ids_and_alias_variants(self):
        self.assertEqual(await tools_mod._check_model(_Call(), "claude", "Opus 5.5"), "opus")
        self.assertEqual(await tools_mod._check_model(_Call(), "claude", "claude-opus-5-5"), "claude-opus-5-5")
        self.assertEqual(await tools_mod._check_model(_Call(), "claude", "opus[1m]"), "opus[1m]")
        with self.assertRaises(tools_mod.ToolError):
            await tools_mod._check_model(_Call(), "claude", "gpt-6.3-astra")

    async def test_no_list_lets_the_name_through(self):
        self.assertEqual(await tools_mod._check_model(_Call(models=[]), "gemini", "gemini-x"), "gemini-x")


if __name__ == "__main__":
    unittest.main()
