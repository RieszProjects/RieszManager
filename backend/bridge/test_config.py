"""Tests for runner timeout handling and /api/config resilience."""

from __future__ import annotations

import asyncio
import json
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from django.test import AsyncRequestFactory, override_settings
from django.urls import resolve

from bridge import runner, views


class RunnerConfigTests(unittest.IsolatedAsyncioTestCase):
    async def test_concurrent_session_reads_share_only_the_inflight_response(self) -> None:
        reading, release = asyncio.Event(), asyncio.Event()

        async def read():
            reading.set()
            await release.wait()
            return b'{"sessions":[]}'

        response = MagicMock(status=200)
        response.read = read
        with patch.object(runner, "request", AsyncMock(return_value=response)) as request:
            first = asyncio.create_task(runner.read_index("/v1/sessions"))
            await reading.wait()
            second = asyncio.create_task(runner.read_index("/v1/sessions"))
            await asyncio.sleep(0)
            first.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await first
            release.set()
            self.assertEqual(await second, (200, b'{"sessions":[]}'))
            request.assert_awaited_once()
            await runner.read_index("/v1/sessions")
            self.assertEqual(request.await_count, 2)

    async def test_timeout_after_headers_returns_503_and_next_read_retries(self) -> None:
        response = MagicMock(status=200)
        response.read = AsyncMock(side_effect=[asyncio.TimeoutError(), b'{"sessions":[]}'])
        req = AsyncRequestFactory().get("/api/sessions")
        req.user = SimpleNamespace(is_authenticated=True, username="dev")
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        with patch.object(runner, "request", AsyncMock(return_value=response)):
            self.assertEqual((await views.proxy(req, "sessions")).status_code, 503)
            self.assertEqual((await views.proxy(req, "sessions")).status_code, 200)

    async def test_runner_request_converts_timeout_to_runner_unavailable(self) -> None:
        fake_session = MagicMock()
        fake_session.request.side_effect = asyncio.TimeoutError("timed out")
        with patch.object(runner, "session", return_value=fake_session):
            with self.assertRaises(runner.RunnerUnavailable):
                await runner.request("GET", "/v1/health", timeout=5)

    @override_settings(OPENAI_API_KEY="sk-test", TRANSCRIBE_LIVE_MODEL="")
    async def test_app_config_returns_200_with_transcription_when_runner_times_out(self) -> None:
        fake_session = MagicMock()
        fake_session.request.side_effect = asyncio.TimeoutError("timed out")
        req = AsyncRequestFactory().get("/api/config")
        req.user = SimpleNamespace(is_authenticated=True, username="dev")
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        with patch.object(runner, "session", return_value=fake_session):
            resp = await views.app_config(req)
        self.assertEqual(resp.status_code, 200)
        body = json.loads(resp.content)
        self.assertFalse(body["runner"])
        self.assertTrue(body["transcription"])
        self.assertFalse(body["transcriptionLive"])

    async def test_app_config_survives_a_bad_health_body(self) -> None:
        class _Resp:
            status = 200

            def __init__(self, error: Exception | None, value: object = None) -> None:
                self.error, self.value = error, value

            async def json(self):
                if self.error:
                    raise self.error
                return self.value

            async def __aenter__(self):
                return self

            async def __aexit__(self, *exc):
                return False

        import aiohttp
        cases = [_Resp(asyncio.TimeoutError()), _Resp(aiohttp.ContentTypeError(MagicMock(), ())),
                 _Resp(ValueError("not json")), _Resp(None, ["not", "an", "object"])]
        for fake in cases:
            req = AsyncRequestFactory().get("/api/config")
            req.user = SimpleNamespace(is_authenticated=True, username="dev")
            req.auser = AsyncMock(return_value=req.user)
            req.session = {"_seen": time.time()}
            with patch.object(runner, "request", new=AsyncMock(return_value=fake)):
                resp = await views.app_config(req)
            self.assertEqual(resp.status_code, 200)
            self.assertFalse(json.loads(resp.content)["runner"])

    async def test_streamed_requests_limit_silence_not_the_whole_transfer(self) -> None:
        fake_session = MagicMock()
        fake_session.request = AsyncMock(return_value="resp")
        with patch.object(runner, "session", return_value=fake_session):
            await runner.request("GET", "/v1/files/raw", timeout=600, stream=True)
        limit = fake_session.request.await_args.kwargs["timeout"]
        self.assertIsNone(limit.total)
        self.assertEqual(limit.sock_read, 600)


class DshProviderProxyRouteTests(unittest.TestCase):
    def test_provider_management_routes_are_forwarded(self) -> None:
        self.assertEqual(views._match("GET", "dsh/providers"), "/v1/dsh/providers")
        self.assertEqual(views._match("POST", "dsh/providers/save"), "/v1/dsh/providers/save")
        self.assertEqual(views._match("POST", "dsh/providers/my-provider/key"), "/v1/dsh/providers/my-provider/key")
        self.assertIsNone(views._match("POST", "dsh/providers/my-provider/unknown"))

    def test_compaction_routes(self) -> None:
        for method in ("GET", "POST"):
            self.assertEqual(views._match(method, "compaction"), "/v1/compaction")

    def test_tools_management_routes_are_forwarded(self) -> None:
        self.assertEqual(views._match("GET", "tools/manage"), "/v1/tools/manage")
        self.assertEqual(views._match("POST", "tools/manage"), "/v1/tools/manage")
        self.assertIsNone(views._match("GET", "tools"))


class McodeSessionProxyRouteTests(unittest.TestCase):
    SID = "mvs_11111111222243338444555555555555"

    def test_native_mcode_session_routes_are_forwarded(self) -> None:
        cases = [
            ("GET", "", "/v1/sessions/" + self.SID),
            ("GET", "/items", "/v1/sessions/" + self.SID + "/items"),
            ("GET", "/commands", "/v1/sessions/" + self.SID + "/commands"),
            ("GET", "/context-limits", "/v1/sessions/" + self.SID + "/context-limits"),
            ("POST", "/messages", "/v1/sessions/" + self.SID + "/messages"),
        ]
        for method, suffix, expected in cases:
            with self.subTest(method=method, suffix=suffix):
                self.assertEqual(views._match(method, f"sessions/{self.SID}{suffix}"), expected)
        self.assertIsNone(views._match("GET", f"sessions/{self.SID}/not-a-route"))
        self.assertIsNone(views._match("GET", "sessions/mvs_../items"))

    def test_native_mcode_session_image_uses_stream_route(self) -> None:
        self.assertIs(resolve(f"/api/sessions/{self.SID}/image").func, views.stream)
        self.assertEqual(views.STREAM_ROUTES[0][0].match(f"sessions/{self.SID}/image").group("sid"), self.SID)


class EventHandshakeTests(unittest.IsolatedAsyncioTestCase):
    async def test_authenticated_handshake_precedes_upstream_timeout(self):
        from bridge.consumers import EventsConsumer
        consumer = EventsConsumer()
        consumer.scope = {"user": SimpleNamespace(is_authenticated=True, username="demo")}
        consumer.accept, consumer.close, consumer.send = AsyncMock(), AsyncMock(), AsyncMock()

        async def timeout():
            consumer.accept.assert_awaited_once()
            raise asyncio.TimeoutError

        with patch("bridge.consumers._totp_ok", AsyncMock(return_value=True)), patch.object(runner, "ws_connect", timeout):
            await consumer.connect()
        consumer.accept.assert_awaited_once()
        consumer.close.assert_awaited_once_with(code=4503)
        self.assertEqual(json.loads(consumer.send.await_args.kwargs["text_data"])["ev"], "runner_unavailable")

    async def test_reject_before_accept_or_upstream_when_auth_incomplete(self):
        from bridge.consumers import EventsConsumer
        consumer = EventsConsumer()
        consumer.scope = {"user": SimpleNamespace(is_authenticated=True, username="demo")}
        consumer.accept, consumer.close = AsyncMock(), AsyncMock()
        with patch("bridge.consumers._totp_ok", AsyncMock(return_value=False)), patch.object(runner, "ws_connect") as connect:
            await consumer.connect()
        consumer.accept.assert_not_awaited()
        connect.assert_not_called()
        consumer.close.assert_awaited_once_with(code=4401)


class McodeEventsConsumerTests(unittest.IsolatedAsyncioTestCase):
    SID = "mvs_11111111222243338444555555555555"

    async def test_native_mcode_id_is_forwarded_on_events_socket(self) -> None:
        from bridge.consumers import EventsConsumer
        consumer = EventsConsumer()
        consumer.channel_name = "test-channel"
        consumer.upstream = SimpleNamespace(send_str=AsyncMock())
        await consumer.receive(text_data=json.dumps({"op": "sub", "sessionId": self.SID}))
        self.assertEqual(json.loads(consumer.upstream.send_str.await_args.args[0]),
                         {"op": "sub", "sessionId": self.SID})
        with patch("bridge.consumers.presence.report") as report:
            await consumer.receive(text_data=json.dumps({"op": "presence", "sessionId": self.SID, "active": True}))
        report.assert_called_once_with("test-channel", self.SID, True)
        await consumer.receive(text_data=json.dumps({"op": "sub", "sessionId": "not a session"}))
        self.assertEqual(consumer.upstream.send_str.await_count, 1)


class _ProviderPayloadResponse:
    status = 200

    def __init__(self, payload: dict[str, object]) -> None:
        self.payload = payload

    async def read(self) -> bytes:
        return json.dumps(self.payload).encode("utf-8")

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class DshProviderProxyApiTests(unittest.IsolatedAsyncioTestCase):
    """Django proxy contract for Riesz-owned DSH provider management."""

    @staticmethod
    def _request(query: dict[str, str] | None = None):
        req = AsyncRequestFactory().get("/api/dsh/providers", data=query or {})
        req.user = SimpleNamespace(is_authenticated=True, username="dev")
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        return req

    async def test_provider_list_is_forwarded(self) -> None:
        payload = {"providers": [{"id": "managed", "key": {"configured": False}}]}
        request = AsyncMock(return_value=_ProviderPayloadResponse(payload))
        with patch.object(runner, "request", new=request):
            resp = await views.proxy(self._request(), "dsh/providers")

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(json.loads(resp.content), payload)
        request.assert_awaited_once_with(
            "GET", "/v1/dsh/providers", params=[], json=None, headers={"X-Riesz-From": "web"},
        )


class NotesProxyRouteTests(unittest.IsolatedAsyncioTestCase):
    def test_note_update_and_delete_routes_are_forwarded(self) -> None:
        self.assertEqual(views._match("POST", "notes/abc123/update"), "/v1/notes/abc123/update")
        self.assertEqual(views._match("POST", "notes/abc123/delete"), "/v1/notes/abc123/delete")
        self.assertIsNone(views._match("GET", "notes/abc123/update"))
        self.assertIsNone(views._match("POST", "notes/abc123/unknown"))
        self.assertIsNone(views._match("POST", "notes/abc123/extra/update"))

    async def test_note_update_body_is_forwarded(self) -> None:
        payload = {"note": {"id": "abc123", "content": "已更新"}}
        request = AsyncMock(return_value=_ProviderPayloadResponse(payload))
        req = AsyncRequestFactory().post("/api/notes/abc123/update", data={"content": "已更新"}, content_type="application/json")
        req.user = SimpleNamespace(is_authenticated=True, username="dev")
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        with patch.object(runner, "request", new=request):
            resp = await views.proxy(req, "notes/abc123/update")

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(json.loads(resp.content), payload)
        request.assert_awaited_once_with(
            "POST", "/v1/notes/abc123/update", params=[], json={"content": "已更新"}, headers={"X-Riesz-From": "web"},
        )

    async def test_note_update_conflict_status_and_note_are_forwarded(self) -> None:
        latest = {"id": "abc123", "content": "远端最新", "updatedAt": 123.5}
        payload: dict[str, object] = {
            "error": "便签刚被更新（可能是 agent 写入）",
            "code": "note_conflict",
            "note": latest,
        }
        upstream = _ProviderPayloadResponse(payload)
        upstream.status = 409
        request = AsyncMock(return_value=upstream)
        req = AsyncRequestFactory().post(
            "/api/notes/abc123/update", data={"content": "本地草稿", "baseUpdatedAt": 100.0}, content_type="application/json",
        )
        req.user = SimpleNamespace(is_authenticated=True, username="dev")
        req.auser = AsyncMock(return_value=req.user)
        req.session = {"_seen": time.time()}
        with patch.object(runner, "request", new=request):
            resp = await views.proxy(req, "notes/abc123/update")

        self.assertEqual(resp.status_code, 409)
        self.assertEqual(json.loads(resp.content), payload)
