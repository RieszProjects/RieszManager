"""A stream must deliver the final words or request the complete recording."""

import asyncio
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from django.test import override_settings

from bridge.live_transcribe import BYTES_PER_SECOND, PENDING_SECONDS, TranscribeConsumer


class LiveTranscribeTests(unittest.IsolatedAsyncioTestCase):
    @override_settings(OPENAI_API_KEY="test", TRANSCRIBE_LIVE_MODEL="test")
    async def asyncSetUp(self):
        self.client = c = TranscribeConsumer()
        c.scope = {"user": SimpleNamespace(is_authenticated=True, username="test")}
        c.accept = AsyncMock()
        c.close = AsyncMock()
        c.send = AsyncMock()
        with patch("bridge.live_transcribe._totp_ok", return_value=True):
            await c.connect()
        c.started = True

    def events(self):
        return [json.loads(call.kwargs["text_data"]) for call in self.client.send.await_args_list]

    async def test_revisions_replace_the_live_preview(self):
        c = self.client
        for text in ["今天", "天汽"]:
            await c._event({"type": "conversation.item.input_audio_transcription.delta", "item_id": "1", "delta": text})
        await c._event({"type": "conversation.item.input_audio_transcription.completed",
                        "item_id": "1", "transcript": "今天天气"})
        self.assertEqual([e["text"] for e in self.events()], ["今天", "今天天汽", "今天天气"])

    async def test_failed_turn_requests_recording_instead_of_finalising_partial_text(self):
        await self.client._event({"type": "conversation.item.input_audio_transcription.failed", "item_id": "1"})
        self.assertEqual([e["type"] for e in self.events()], ["error"])

    async def test_error_during_stop_does_not_also_send_done(self):
        c = self.client
        c.stopping = True
        c.upstream = AsyncMock()
        c.turn_bytes = BYTES_PER_SECOND
        finishing = asyncio.create_task(c._finish())
        await asyncio.sleep(0)
        c.upstream.send_json.assert_awaited_once_with({"type": "input_audio_buffer.commit"})
        await c._event({"type": "error", "error": {"message": "transcription unavailable"}})
        await asyncio.wait_for(finishing, 1)
        self.assertEqual([e["type"] for e in self.events()], ["error"])

    async def test_full_queue_falls_back_instead_of_losing_audio(self):
        c = self.client
        c.pending_bytes = PENDING_SECONDS * BYTES_PER_SECOND
        await c._audio(b"\x00\x00")
        self.assertEqual([e["type"] for e in self.events()], ["error"])
