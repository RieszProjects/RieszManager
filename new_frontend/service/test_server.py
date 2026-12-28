"""Local-only integration tests with a fake Manager and a fake chat endpoint."""

import asyncio
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import quote

from aiohttp import web, WSServerHandshakeError
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

import campus
from server import Settings, create_app


SITE = "https://campus.example"
OFFICIAL = "https://manager.example"
AUTH = {"authenticated": True, "pendingTotp": False, "totpSetupRequired": False}
LOGIN = {"Cookie": "riesz_session=abc; riesz_csrf=secret; other=private"}
WRITE = {**LOGIN, "Origin": SITE, "X-CSRFToken": "secret"}
ASK = dict(question="画好了没？", title="插画", status="完成", excerpt="画好了。", name="小李")


class ConfigTest(unittest.TestCase):
    def test_env(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "CAMPUS_OFFICIAL_ORIGIN"):
                Settings.from_env()
            os.environ["CAMPUS_OFFICIAL_ORIGIN"] = OFFICIAL + "/"
            config = Settings.from_env()
            self.assertEqual(config.port, 18579)
            self.assertEqual(str(config.gateway), "http://127.0.0.1:18573")
            self.assertEqual(str(config.origin), "http://127.0.0.1:18579")
            self.assertEqual(config.dist, Path(__file__).resolve().parents[1] / "dist")
            self.assertEqual(config.profile, Path.home() / ".local/state/riesz-campus/profile-v2.json")
            os.environ["CAMPUS_PORT"] = "19001"
            self.assertEqual(str(Settings.from_env().origin), "http://127.0.0.1:19001")
            os.environ["CAMPUS_ORIGIN"] = SITE
            self.assertEqual(str(Settings.from_env().origin), SITE)
            for invalid in ("0", "-1", "65536", "invalid"):
                os.environ["CAMPUS_PORT"] = invalid
                with self.assertRaises(ValueError):
                    Settings.from_env()
            del os.environ["CAMPUS_PORT"]
            os.environ["CAMPUS_GATEWAY"] = "https://bad.example/path"
            with self.assertRaises(ValueError):
                Settings.from_env()


class ServiceTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        base = Path(__file__).resolve().parents[2] / "tmp/reboot/service"
        base.mkdir(exist_ok=True, parents=True)
        temp = self.enterContext(tempfile.TemporaryDirectory(dir=base))
        self.dist = Path(temp) / "dist"
        self.dist.mkdir()
        self.profile = Path(temp) / "private/profile-v2.json"
        self.seen = []
        self.state = AUTH
        self.chat = {"choices": [{"message": {"content": " 完成了。 "}}]}
        fake = web.Application(client_max_size=2 << 20)
        fake.router.add_route("*", "/{path:.*}", self.upstream)
        upstream = TestServer(fake)
        await upstream.start_server()
        self.addAsyncCleanup(upstream.close)
        self.target = upstream.make_url("/").origin()
        self.enterContext(patch.object(campus, "CHAT_URL", str(self.target) + "/chat"))
        self.client = await self.start("fake-key")

    async def start(self, key):
        config = Settings(URL(OFFICIAL), URL(SITE), self.target, 0, self.dist, self.profile, key)
        client = TestClient(TestServer(create_app(config)), headers={"Host": "campus.example"})
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def upstream(self, request):
        self.seen.append((request.raw_path, request.headers, await request.read()))
        if request.path == "/api/auth/state":
            if self.state is None:
                return web.Response(status=503)
            if request.cookies.get("riesz_session") != "abc":
                return web.json_response({**AUTH, "authenticated": False})
            return web.json_response(self.state)
        if request.path == "/api/auth/login":
            response = web.json_response({"ok": True})
            response.set_cookie("riesz_session", "abc", httponly=True, secure=True)
            response.set_cookie("riesz_csrf", "secret", secure=True)
            return response
        if request.path == "/chat":
            if self.chat is None:
                await asyncio.sleep(.1)
                return web.Response(status=503)
            return web.json_response(self.chat)
        if request.path.endswith("/redirect"):
            raise web.HTTPFound("/hidden")
        if request.path.startswith("/ws/"):
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_str(await ws.receive_str())
            await ws.send_bytes(await ws.receive_bytes())
            await ws.close(code=4001)
            return ws
        if request.path.startswith("/api/view/"):
            return web.Response(headers={"Content-Security-Policy": "sandbox", "Access-Control-Allow-Origin": "*"})
        return web.Response(body=b"fake")

    async def test_login_and_origin(self):
        for extra in ({}, {"Origin": "null"}, {"Origin": OFFICIAL}, {"Host": "bad", "Origin": SITE}):
            resp = await self.client.post("/api/auth/login", headers=extra, json={})
            self.assertEqual(resp.status, 403)
        self.assertFalse(self.seen)
        resp = await self.client.post("/api/auth/login", json={"username": "test"},
                                      headers={**WRITE, "X-Forwarded-Proto": "http", "X-Real-IP": "bad"})
        self.assertEqual(resp.status, 200)
        self.assertEqual(len(resp.headers.getall("Set-Cookie")), 2)
        self.assertIn("HttpOnly", resp.headers["Set-Cookie"])
        _, headers, body = self.seen[0]
        self.assertEqual(headers["Host"], "manager.example")
        self.assertEqual(headers["Origin"], OFFICIAL)
        self.assertEqual(headers["X-Forwarded-Proto"], "https")
        self.assertNotIn("X-Real-IP", headers)
        self.assertEqual(headers["X-CSRFToken"], "secret")
        self.assertNotIn("other", headers["Cookie"])
        self.assertEqual(json.loads(body), {"username": "test"})
        self.assertEqual((await self.client.get("/campus/profile")).status, 401)

    async def test_private(self):
        self.profile.parent.mkdir()
        self.profile.write_text('{"stamps":["private"]}')
        cases = [({**AUTH, "authenticated": False}, 401), ({**AUTH, "pendingTotp": True}, 401),
                 ({**AUTH, "totpSetupRequired": True}, 403), (None, 502)]
        for key in AUTH:
            incomplete = AUTH.copy()
            del incomplete[key]
            cases.extend([(incomplete, 502), ({**AUTH, key: int(AUTH[key])}, 502)])
        for state, expected in cases:
            self.state = state
            resp = await self.client.get("/campus/profile", headers=LOGIN)
            self.assertEqual(resp.status, expected)
            self.assertNotIn("stamps", await resp.text())
            self.assertIn("no-store", resp.headers["Cache-Control"])
            resp = await self.client.post("/campus/ask", headers=WRITE, json=ASK)
            self.assertEqual(resp.status, expected)
        self.assertTrue(all(path == "/api/auth/state" for path, _, _ in self.seen))

    async def test_csrf(self):
        for path in ("/campus/profile", "/campus/ask"):
            for headers in (LOGIN, {**LOGIN, "Origin": SITE}, {**WRITE, "Origin": "null"},
                            {**WRITE, "X-CSRFToken": "other"}, {**WRITE, "Cookie": "riesz_session=abc"}):
                self.assertEqual((await self.client.post(path, headers=headers, json={})).status, 403)
            self.assertEqual((await self.client.post(path, headers=WRITE, data="{}")).status, 415)
        self.assertFalse(self.seen)
        self.assertFalse(self.profile.exists())

    async def test_persistence(self):
        path = "/campus/profile"
        legacy = self.profile.with_name("profile.json")
        legacy.parent.mkdir()
        old = '{"player":null,"staff":{}}'
        legacy.write_text(old)
        initial = await self.client.get(path, headers=LOGIN)
        self.assertEqual(await initial.json(), {"askEnabled": True})
        player = dict(name="小明", look="blue")
        first = await self.client.post(path, headers=WRITE,
                                       json=dict(player=player, stamps=["a", "a"], askEnabled=False))
        self.assertEqual(await first.json(), dict(player=player, stamps=["a"], askEnabled=True))

        async def save(key):
            body = dict(people={key: dict(name=key, look="red")}, stamps=[key, "a"])
            resp = await self.client.post(path, headers=WRITE, json=body)
            self.assertEqual(resp.status, 200)
            self.assertIn(key, (await resp.json())["people"])

        await asyncio.gather(*(save(str(i)) for i in range(8)))
        client = await self.start("")
        resp = await client.get(path, headers=LOGIN)
        saved = await resp.json()
        self.assertEqual(saved["player"], player)
        self.assertEqual(len(saved["people"]), 8)
        self.assertEqual(saved["stamps"], ["a", *saved["people"]])
        self.assertFalse(saved.pop("askEnabled"))
        self.assertEqual(json.loads(self.profile.read_text()), saved)
        self.assertEqual(self.profile.stat().st_mode & 0o777, 0o600)
        self.assertEqual(legacy.read_text(), old)
        self.assertEqual((await client.post("/campus/ask", headers=WRITE, json=ASK)).status, 503)

    async def test_bad_data(self):
        for body in ([], {"stamps": [1]}, {"player": {"name": "X"}}, {"people": []},
                     {"people": {"x": None}}, {"key": "secret"}):
            result = await self.client.post("/campus/profile", headers=WRITE, json=body)
            self.assertEqual(result.status, 400)
        self.assertFalse(self.profile.exists())
        self.profile.parent.mkdir()
        for previous in ("invalid", '{"player":null,"staff":{}}'):
            self.profile.write_text(previous)
            result = await self.client.post("/campus/profile", headers=WRITE, json={"stamps": ["new"]})
            self.assertEqual(result.status, 500)
            self.assertEqual(self.profile.read_text(), previous)

    async def test_ask(self):
        path = "/campus/ask"
        resp = await self.client.post(path, headers=WRITE, json={**ASK, "question": ""})
        self.assertEqual(resp.status, 400)
        for _ in range(6):
            resp = await self.client.post(path, headers=WRITE, json=ASK)
            self.assertEqual(await resp.json(), {"reply": "完成了。"})
        url, headers, body = self.seen[-1]
        self.assertEqual(url, "/chat")
        self.assertEqual(headers["Authorization"], "Bearer fake-key")
        self.assertNotIn("Cookie", headers)
        data = json.loads(body)
        self.assertEqual(data["model"], "deepseek-flash")
        self.assertEqual(data["thinking"], {"type": "disabled"})
        self.assertEqual(json.loads(data["messages"][1]["content"]), ASK)
        resp = await self.client.post(path, headers=WRITE, json=ASK)
        self.assertEqual(resp.status, 429)
        self.assertIn("Retry-After", resp.headers)
        self.assertEqual(sum(url == "/chat" for url, _, _ in self.seen), 6)

    async def test_chat_failure(self):
        self.chat = {"error": "sensitive"}
        resp = await self.client.post("/campus/ask", headers=WRITE, json=ASK)
        self.assertEqual(resp.status, 502)
        self.assertNotIn("sensitive", await resp.text())
        self.chat = None
        with patch.object(campus, "CHAT_TIMEOUT", .02):
            resp = await self.client.post("/campus/ask", headers=WRITE, json=ASK)
            self.assertEqual(resp.status, 504)

    async def test_websocket(self):
        for headers in (LOGIN, {**WRITE, "Origin": OFFICIAL}):
            with self.assertRaises(WSServerHandshakeError) as caught:
                await self.client.ws_connect("/ws/events", headers=headers)
            self.assertEqual(caught.exception.status, 403)
        self.assertFalse(self.seen)
        with self.assertRaises(WSServerHandshakeError) as caught:
            await self.client.ws_connect("/ws/redirect", headers=WRITE)
        self.assertEqual(caught.exception.status, 502)
        self.assertEqual(len(self.seen), 1)
        ws = await self.client.ws_connect("/ws/browser?target=123", headers=WRITE)
        await ws.send_str("你好")
        self.assertEqual(await ws.receive_str(), "你好")
        await ws.send_bytes(b"audio")
        self.assertEqual(await ws.receive_bytes(), b"audio")
        await ws.receive()
        self.assertEqual(ws.close_code, 4001)
        url, headers, _ = self.seen[-1]
        self.assertEqual(url, "/ws/browser?target=123")
        self.assertEqual(headers["Origin"], OFFICIAL)
        self.assertIn("riesz_session=abc", headers["Cookie"])

    async def test_proxy(self):
        resp = await self.client.get("/api/redirect", allow_redirects=False)
        self.assertEqual(resp.status, 302)
        self.assertEqual(len(self.seen), 1)
        resp = await self.client.get("/api/view/token/file.js", headers={"Origin": "null"})
        self.assertEqual(resp.headers["Content-Security-Policy"], "sandbox")
        self.assertEqual(resp.headers["Access-Control-Allow-Origin"], "*")
        resp = await self.client.get("/api/files/raw?path=x%26y", headers={**LOGIN, "Range": "bytes=0-3"})
        self.assertEqual(await resp.read(), b"fake")
        self.assertEqual(self.seen[-1][0], "/api/files/raw?path=x%26y")
        self.assertEqual(self.seen[-1][1]["Range"], "bytes=0-3")
        for path in ("/push-sw.js?v=42", "/icons/icon-192.png", "/pcm-worklet.js"):
            resp = await self.client.get(path, headers=LOGIN)
            self.assertEqual(await resp.read(), b"fake")
            self.assertNotIn("Cookie", self.seen[-1][1])

    async def test_upload_and_size_limit(self):
        body = b"a" * (768 * 1024)
        resp = await self.client.post("/api/uploads", data=body, headers=WRITE)
        self.assertEqual(resp.status, 200)
        self.assertEqual(self.seen[-1][2], body)
        resp = await self.client.post("/campus/profile", headers=WRITE, json={"stamps": [body.decode()]})
        self.assertEqual(resp.status, 413)
        self.assertFalse(self.profile.exists())

    async def test_project_routes(self):
        for project in ("~root", "ext:abcd-_", "工作 区.2", "a+b & c=1?#%", "a%2Fb"):
            resp = await self.client.get("/p/" + quote(project, safe=""), allow_redirects=False)
            self.assertEqual(resp.status, 302)
            target = URL(resp.headers["Location"])
            self.assertEqual(target.path, "/desk.html")
            self.assertEqual(list(target.query.items()), [("new", project)])
            self.assertEqual(target.fragment, "")
        for path in ("/p/", "/p/a/b", "/p/a%2Fb", "/s/abc.def"):
            resp = await self.client.get(path, allow_redirects=False)
            self.assertEqual(resp.status, 404)
        self.assertFalse(self.seen)

    async def test_static(self):
        (self.dist / "assets").mkdir()
        for path in ("index.html", "desk.html", "music.mp3", "assets/main.js", "assets/main.js.map",
                     ".env", "server.py", "push-sw.js"):
            (self.dist / path).write_text(path)
        (self.dist / "assets/link.js").symlink_to(self.dist / ".env")
        for path in ("/.env", "/assets/link.js", "/assets/main.js.map", "/server.py", "/src/main.ts", "/unknown"):
            self.assertEqual((await self.client.get(path)).status, 404)
        for path, expected in (("/", "index.html"), ("/s/123", "desk.html"), ("/desk.html", "desk.html"),
                               ("/assets/main.js", "assets/main.js"), ("/push-sw.js", "push-sw.js")):
            self.assertEqual(await (await self.client.get(path)).text(), expected)
        resp = await self.client.get("/s/123", allow_redirects=False)
        self.assertEqual(resp.headers["Location"], "/desk.html?session=123")
        resp = await self.client.get("/music.mp3", headers={"Range": "bytes=0-4"})
        self.assertEqual(resp.status, 206)
        self.assertEqual(await resp.read(), b"music")
        self.assertFalse(self.seen)
