"""Same-origin adapter for the existing HTTP and browser WebSocket gateway."""

import asyncio
from dataclasses import dataclass
import hmac
import re
from urllib.parse import urlsplit

from aiohttp import ClientError, ClientSession, ClientTimeout, WSMsgType, web
from multidict import CIMultiDict
from yarl import URL


def check_origin(value: str, *, local=False):
    url = urlsplit(value)
    loopback = url.hostname in {"127.0.0.1", "::1", "localhost"}
    if (not url.hostname or url.username is not None or url.port == 0
            or value != f"{url.scheme}://{url.netloc}"
            or not re.fullmatch(r"[a-zA-Z0-9.\[\]:-]+", url.netloc)
            or (url.scheme != "https" and not (loopback and url.scheme == "http"))
            or (local and not loopback)):
        raise ValueError("Expected a bare HTTPS origin or loopback URL")
    return url


def single(request, key):
    values = request.headers.getall(key, [])
    if len(values) > 1:
        raise web.HTTPBadRequest()
    return values[0] if values else None


@dataclass(frozen=True)
class Gateway:
    external: str
    official: str
    upstream: str

    def __post_init__(self):
        check_origin(self.external)
        check_origin(self.official)
        check_origin(self.upstream, local=True)

    @web.middleware
    async def validate(self, request, handler):
        if single(request, "Host") != urlsplit(self.external).netloc:
            raise web.HTTPForbidden()
        origin = single(request, "Origin")
        if origin is not None and origin != self.external:
            raise web.HTTPForbidden()
        if request.path.startswith(("/api/", "/ws/", "/campus/")):
            if single(request, "Sec-Fetch-Site") not in (None, "same-origin", "none"):
                raise web.HTTPForbidden()
            referer = single(request, "Referer")
            if referer is not None and not referer.startswith(self.external + "/"):
                raise web.HTTPForbidden()
            if request.method not in ("GET", "HEAD") or request.path.startswith("/ws/"):
                if origin != self.external or request.headers.get("Sec-Fetch-Site") == "none":
                    raise web.HTTPForbidden()
            if request.headers.get("Content-Encoding", "identity").lower() != "identity":
                raise web.HTTPUnsupportedMediaType()
            single(request, "Cookie")
            single(request, "X-CSRFToken")
        return await handler(request)

    def headers(self, request):
        # Do not trust client-supplied routing or forwarding headers.
        official = urlsplit(self.official)
        headers = {"Host": official.netloc, "X-Forwarded-Proto": official.scheme}
        for key in ("Cookie", "User-Agent"):
            if key in request.headers:
                headers[key] = request.headers[key]
        if "Origin" in request.headers:
            headers["Origin"] = self.official
        if "Referer" in request.headers:
            headers["Referer"] = self.official + "/"
        return headers

    def target(self, request):
        path = request.rel_url.path
        if ("\\" in path or set(path.split("/")) & {".", ".."}
                or not request.rel_url.raw_path.startswith(("/api/", "/ws/"))):
            raise web.HTTPBadRequest()
        return URL(self.upstream + request.rel_url.raw_path_qs, encoded=True)

    async def authenticate(self, client: ClientSession, request):
        # Match the existing web client's Django CSRF cookie/header pair.
        if request.method == "POST":
            token = request.cookies.get("riesz_csrf", "")
            supplied = request.headers.get("X-CSRFToken", "")
            if not (re.fullmatch("[A-Za-z0-9]{32}", token) and supplied.isascii()
                    and hmac.compare_digest(token, supplied)):
                raise web.HTTPForbidden(text='{"error":"CSRF 校验失败"}', content_type="application/json")
        try:
            async with client.get(self.upstream + "/api/auth/state", headers=self.headers(request),
                                  allow_redirects=False, timeout=ClientTimeout(total=8)) as response:
                if response.status != 200:
                    raise web.HTTPBadGateway()
                state = await response.json()
                if not isinstance(state, dict):
                    raise web.HTTPBadGateway()
        except (ClientError, TimeoutError, ValueError):
            raise web.HTTPBadGateway() from None
        if state.get("authenticated") is not True or state.get("pendingTotp") is not False:
            raise web.HTTPUnauthorized(text='{"error":"未登录","code":"unauthenticated"}',
                                       content_type="application/json")
        if state.get("totpSetupRequired") is not False:
            raise web.HTTPForbidden(text='{"error":"需要设置两步验证","code":"totp_setup_required"}',
                                    content_type="application/json")

    async def http(self, client, request):
        headers = self.headers(request)
        for key in ("Accept", "Accept-Language", "Accept-Encoding", "Content-Type",
                    "Content-Length", "Range", "If-Range", "If-None-Match", "If-Modified-Since",
                    "X-CSRFToken", "X-Riesz-Download-Token", "X-Riesz-SHA256"):
            if key in request.headers:
                headers[key] = request.headers[key]
        body = request.content if request.can_read_body else None
        async with client.request(request.method, self.target(request), data=body,
                                  headers=headers, allow_redirects=False, auto_decompress=False) as upstream:
            # Preserve repeated Set-Cookie headers and stream downloads without buffering.
            drop = {"connection", "keep-alive", "transfer-encoding", "upgrade",
                    "proxy-authenticate", "proxy-authorization", "te", "trailer"}
            for value in upstream.headers.getall("Connection", []):
                drop.update(field.strip().lower() for field in value.split(","))
            out = CIMultiDict((k, v) for k, v in upstream.headers.items()
                              if k.lower() not in drop and not k.lower().startswith("access-control-"))
            response = web.StreamResponse(status=upstream.status, headers=out)
            await response.prepare(request)
            async for chunk in upstream.content.iter_chunked(65536):
                await response.write(chunk)
            return response

    async def websocket(self, client, request):
        socket = web.WebSocketResponse(max_msg_size=16 << 20)
        if not socket.can_prepare(request).ok:
            raise web.HTTPBadRequest()
        async with client.ws_connect(self.target(request), headers=self.headers(request),
                                     max_msg_size=16 << 20) as upstream:
            await socket.prepare(request)
            tasks = [asyncio.create_task(relay(socket, upstream)),
                     asyncio.create_task(relay(upstream, socket))]
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
            return socket


async def relay(source, dest):
    async for message in source:
        if message.type == WSMsgType.TEXT:
            await dest.send_str(message.data)
        elif message.type == WSMsgType.BINARY:
            await dest.send_bytes(message.data)
    code = source.close_code
    await dest.close(code=code if code and code not in (1005, 1006, 1015) else 1001)
