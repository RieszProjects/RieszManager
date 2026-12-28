import asyncio
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from aiohttp import DummyCookieJar, web, WSServerHandshakeError
from aiohttp.test_utils import TestClient, TestServer

import campus
from gateway import Gateway

EXTERNAL = "https://campus.example"
OFFICIAL = "https://gateway.example"
TOKEN = "a" * 32
READ = {"Host": "campus.example", "Cookie": f"riesz_session=test; riesz_csrf={TOKEN}"}
WRITE = {**READ, "Origin": EXTERNAL, "X-CSRFToken": TOKEN, "Sec-Fetch-Site": "same-origin"}
AVATAR = {"name": "小李", "hair": 0, "skin": 1, "dye": 31, "outfit": 12, "accessory": 4}
ASK = {"question": "progress", "name": "小李", "context": "正在画校园"}


class CampusTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.seen = []
        self.state = {"authenticated": True, "pendingTotp": False, "totpSetupRequired": False}
        fake = web.Application()
        fake.router.add_route("*", "/{path:.*}", self.receive)
        server = TestServer(fake)
        await server.start_server()
        self.addAsyncCleanup(server.close)
        self.enterContext(patch.object(campus, "DEEPSEEK", str(server.make_url("/chat/completions"))))
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        dist = root / "dist"
        dist.mkdir()
        for name in ("index.html", "screen.html", "arrival.webp", "other.html", ".hidden.js"):
            (dist / name).write_text(name)
        (dist / "link.js").symlink_to(dist / "other.html")
        self.profile = root / "data" / "profile.json"
        gateway = Gateway(EXTERNAL, OFFICIAL, str(server.make_url("/")).rstrip("/"))
        self.client = TestClient(TestServer(campus.create_app(gateway, dist, self.profile, "fake")),
                                 cookie_jar=DummyCookieJar())
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def receive(self, request):
        self.seen.append((request.path_qs, request.headers, await request.read()))
        if request.path == "/api/auth/state":
            return web.json_response(self.state)
        if request.path == "/chat/completions":
            return web.json_response({"choices": [{"message": {"content": "画校园。"}}]})
        if request.path == "/ws/denied":
            raise web.HTTPForbidden()
        if request.path == "/ws/events":
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_str(await ws.receive_str())
            await ws.send_bytes(await ws.receive_bytes())
            await ws.close(code=4401)
            return ws
        if request.path == "/api/redirect":
            raise web.HTTPFound("/private")
        response = web.Response(body=self.seen[-1][-1], status=201)
        response.set_cookie("riesz_session", "new", secure=True, httponly=True)
        response.set_cookie("riesz_csrf", TOKEN, secure=True)
        return response

    async def test_static(self):
        for path, name in [("/", "index.html"), ("/screen.html", "screen.html"),
                           ("/arrival.webp", "arrival.webp")]:
            self.assertEqual(await (await self.client.get(path, headers=READ)).text(), name)
        for path in ("/other.html", "/.hidden.js", "/link.js", "/campus.py", "/index.html"):
            self.assertEqual((await self.client.get(path, headers=READ)).status, 404)

    async def test_reject_before_forwarding(self):
        for bad in ({"Host": "other.example"}, {"Origin": "null"}, {"Origin": EXTERNAL + ".evil"},
                    {"Sec-Fetch-Site": "same-site"}, {"Sec-Fetch-Site": "cross-site"},
                    {"Referer": "https://campus.example@other.example/"}):
            for path in ("/campus/profile", "/campus/ask", "/api/auth/login"):
                result = await self.client.post(path, headers={**WRITE, **bad}, json={})
                self.assertEqual(result.status, 403)
        self.assertEqual((await self.client.post("/api/auth/login", headers=READ)).status, 403)
        for path in ("/campus/ask", "/campus/profile"):
            result = await self.client.post(path, json=ASK, headers={**WRITE, "X-CSRFToken": "b"*32})
            self.assertEqual(result.status, 403)
        with self.assertRaises(WSServerHandshakeError) as ctx:
            await self.client.ws_connect("/ws/events", headers=READ)
        self.assertEqual(ctx.exception.status, 403)
        self.assertFalse(self.seen)

    async def test_api(self):
        body = b"hello" * 100000
        response = await self.client.post("/api/auth/login?a=1&a=2", data=body, headers={
            **WRITE, "Referer": EXTERNAL + "/screen.html", "X-Forwarded-Proto": "http",
            "X-Forwarded-Host": "other.example"})
        self.assertEqual(response.status, 201)
        self.assertEqual(await response.read(), body)
        self.assertEqual(len(response.headers.getall("Set-Cookie")), 2)
        self.assertIn("HttpOnly", response.headers.getall("Set-Cookie")[0])
        path, headers, sent = self.seen[-1]
        self.assertEqual(path, "/api/auth/login?a=1&a=2")
        self.assertEqual(headers["Cookie"], READ["Cookie"])
        self.assertEqual(headers["Host"], "gateway.example")
        self.assertEqual(headers["Origin"], OFFICIAL)
        self.assertEqual(headers["Referer"], OFFICIAL + "/")
        self.assertEqual(headers["X-CSRFToken"], TOKEN)
        self.assertEqual(headers["X-Forwarded-Proto"], "https")
        self.assertNotIn("X-Forwarded-Host", headers)
        response = await self.client.get("/api/redirect", headers={"Host": READ["Host"]}, allow_redirects=False)
        self.assertEqual(response.status, 302)
        self.assertNotIn("Cookie", self.seen[-1][1])

    async def test_upstream_failures(self):
        with self.assertRaises(WSServerHandshakeError) as ctx:
            await self.client.ws_connect("/ws/denied", headers=WRITE)
        self.assertEqual(ctx.exception.status, 403)
        self.state = []
        result = await self.client.post("/campus/ask", headers=WRITE, json=ASK)
        self.assertEqual(result.status, 502)
        self.assertEqual(self.seen[-1][0], "/api/auth/state")
        self.assertEqual(result.headers["Cache-Control"], "no-store")

    async def test_ws(self):
        async with self.client.ws_connect("/ws/events", headers=WRITE) as ws:
            await ws.send_str("你好")
            self.assertEqual(await ws.receive_str(), "你好")
            await ws.send_bytes(b"test")
            self.assertEqual(await ws.receive_bytes(), b"test")
            self.assertEqual((await ws.receive()).data, 4401)
        headers = self.seen[-1][1]
        self.assertEqual(headers["Origin"], OFFICIAL)
        self.assertEqual(headers["Cookie"], READ["Cookie"])

    async def test_auth(self):
        for field, value, status in [("authenticated", False, 401), ("pendingTotp", True, 401),
                                     ("totpSetupRequired", True, 403)]:
            with patch.dict(self.state, {field: value}):
                for method, path in (("GET", "profile"), ("POST", "profile"), ("POST", "ask")):
                    result = await self.client.request(method, "/campus/" + path, headers=WRITE, json=ASK)
                    self.assertEqual(result.status, status)
        self.assertTrue(all(x[0] == "/api/auth/state" for x in self.seen))
        self.assertFalse(self.profile.exists())

    async def test_profiles(self):
        def get():
            return self.client.get("/campus/profile", headers=READ)

        self.assertEqual(await (await get()).json(), {"player": None, "staff": {}})
        async def save(key, **changes):
            return await self.client.post("/campus/profile", headers=WRITE,
                                          json={"id": key, "avatar": {**AVATAR, **changes}})
        for value in (True, 1.5, 32, -1, None):
            self.assertEqual((await save("player", dye=value)).status, 400)
        self.assertFalse(self.profile.exists())
        keys = ["s:1", "s:2", "s:3"]
        results = await asyncio.gather(*(save(k) for k in [*keys, "player"]))
        self.assertTrue(all(result.status == 200 for result in results))
        expected = {"player": AVATAR, "staff": dict.fromkeys(keys, AVATAR)}
        self.assertEqual(await (await get()).json(), expected)
        self.assertEqual(json.loads(self.profile.read_text()), expected)
        self.assertEqual(self.profile.stat().st_mode & 0o777, 0o600)

    async def test_failed_replace_preserves_previous_profile(self):
        data = {"id": "player", "avatar": AVATAR}
        await self.client.post("/campus/profile", headers=WRITE, json=data)
        old = self.profile.read_bytes()
        with patch.object(campus.os, "replace", side_effect=OSError()), self.assertRaises(OSError):
            campus.profile_file(self.profile, ("other", AVATAR))
        self.assertEqual(self.profile.read_bytes(), old)
        self.assertEqual(list(self.profile.parent.iterdir()), [self.profile])

    async def test_ask(self):
        async def ask(**changes):
            return await self.client.post("/campus/ask", headers=WRITE, json={**ASK, **changes})
        self.assertEqual((await ask(question="unknown")).status, 400)
        self.assertEqual((await ask(context="a"*4097)).status, 400)
        for _ in range(10):
            self.assertEqual(await (await ask()).json(), {"reply": "画校园。"})
        path, headers, body = self.seen[-1]
        self.assertEqual(path, "/chat/completions")
        self.assertNotIn("Cookie", headers)
        self.assertEqual(headers["Authorization"], "Bearer fake")
        self.assertEqual(json.loads(body)["model"], "deepseek-flash")
        self.assertEqual(json.loads(body)["thinking"], {"type": "disabled"})
        self.assertEqual((await ask()).status, 429)
