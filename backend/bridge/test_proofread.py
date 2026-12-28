"""A bad or unavailable text model must leave the speech transcript usable."""

import json
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import aiohttp
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import AsyncRequestFactory, override_settings

from bridge.proofread import proofread
from bridge.transcribe import transcribe


def response(text):
    return {"status": "completed", "output": [
        {"type": "reasoning"},
        {"type": "message", "content": [{"type": "output_text", "text": json.dumps({"text": text})}]},
    ]}


class ProofreadTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        config = override_settings(OPENAI_API_KEY="test", OPENAI_BASE_URL="https://example.org/v1",
                                   TRANSCRIBE_PROOFREAD_MODEL="gpt-5.4-mini",
                                   TRANSCRIBE_PROOFREAD_EFFORT="", TRANSCRIBE_PROOFREAD_FAST=False)
        config.enable()
        self.addCleanup(config.disable)
        self.client = MagicMock()
        self.reply = self.client.post.return_value.__aenter__.return_value
        self.reply.raise_for_status = MagicMock()
        self.raw = "嗯先别合并 get hub 上的 PR 42"

    async def test_only_dictation_and_spelling_hints_are_input(self):
        expected = "先别合并 GitHub 上的 PR 42。"
        self.reply.json.return_value = response(expected)
        self.assertEqual(await proofread(self.client, self.raw, ["GitHub"]), expected)
        self.client.post.assert_called_once()
        args, kwargs = self.client.post.call_args
        self.assertEqual(args, ("https://example.org/v1/responses",))
        payload = kwargs["json"]
        self.assertFalse(payload["store"])
        self.assertNotIn("service_tier", payload)
        self.assertEqual(payload["reasoning"], {"effort": "medium"})
        self.assertEqual(json.loads(payload["input"]), {"terms": ["GitHub"], "transcript": self.raw})

    @override_settings(TRANSCRIBE_PROOFREAD_MODEL="gpt-6.1-terra",
                       TRANSCRIBE_PROOFREAD_EFFORT="none", TRANSCRIBE_PROOFREAD_FAST=True)
    async def test_fast_and_reasoning_apply_only_to_proofreading(self):
        self.reply.json.return_value = response(self.raw)
        await proofread(self.client, self.raw, [])
        payload = self.client.post.call_args.kwargs["json"]
        self.assertEqual(payload["model"], "gpt-6.1-terra")
        self.assertEqual(payload["reasoning"], {"effort": "none"})
        self.assertEqual(payload["service_tier"], "fast")

    @override_settings(TRANSCRIBE_PROOFREAD_MODEL="gpt-4.1-mini")
    async def test_no_reasoning_or_tier_for_other_providers_by_default(self):
        self.reply.json.return_value = response(self.raw)
        await proofread(self.client, self.raw, [])
        payload = self.client.post.call_args.kwargs["json"]
        self.assertNotIn("reasoning", payload)
        self.assertNotIn("service_tier", payload)

    async def test_skip_when_disabled_silent_or_out_of_time(self):
        with override_settings(TRANSCRIBE_PROOFREAD_MODEL=""):
            self.assertEqual(await proofread(self.client, self.raw, []), self.raw)
        self.assertEqual(await proofread(self.client, "", []), "")
        self.assertEqual(await proofread(self.client, self.raw, [], budget=0), self.raw)
        self.client.post.assert_not_called()

    async def test_unusable_output_keeps_the_original(self):
        for data in (None, {}, response(""), response("合并 PR 24"),
                     {**response("PR 42"), "status": "incomplete"},
                     {"status": "completed", "output": [{"type": "message", "content": [{"type": "refusal"}]}]}):
            with self.subTest(data=data), self.assertLogs("bridge.proofread", level="WARNING"):
                self.reply.json.return_value = data
                self.assertEqual(await proofread(self.client, self.raw, []), self.raw)

    async def test_connection_failure_and_timeout_do_not_retry_or_log_text(self):
        for error in (aiohttp.ClientError(self.raw), TimeoutError(self.raw)):
            self.client.post.side_effect = error
            with self.assertLogs("bridge.proofread", level="WARNING") as logs:
                self.assertEqual(await proofread(self.client, self.raw, []), self.raw)
            self.assertNotIn(self.raw, str(logs.output))
        self.assertEqual(self.client.post.call_count, 2)

    async def test_uploaded_audio_uses_the_same_final_pass_after_transcription_retry(self):
        upload = SimpleUploadedFile("test.webm", b"audio", content_type="audio/webm")
        req = AsyncRequestFactory().post("/api/transcribe", {"audio": upload, "keywords": ["ExampleApp"]})
        req.user = SimpleNamespace(is_authenticated=True)
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        with override_settings(TRANSCRIBE_MODEL="gpt-transcribe", RIESZ_REQUIRE_TOTP=False), \
                patch("bridge.transcribe._request", side_effect=[(400, {}), (200, {"text": self.raw})]), \
                patch("bridge.transcribe.proofread", return_value="校对结果") as clean:
            result = await transcribe(req)
        self.assertEqual(json.loads(result.content), {"text": "校对结果"})
        clean.assert_awaited_once()
        self.assertEqual(clean.await_args.args[1], self.raw)
        self.assertIn("ExampleApp", clean.await_args.args[2])
