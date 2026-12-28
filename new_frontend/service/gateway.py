"""Bridge to the single configured Manager gateway. Never share a browser cookie jar."""

import asyncio

import aiohttp
from aiohttp import web
from multidict import CIMultiDict
from yarl import URL


FORWARD = (
    "Accept", "Accept-Language", "User-Agent", "Range", "If-Range",
    "If-None-Match", "If-Modified-Since", "Content-Type", "Content-Length",
    "X-CSRFToken", "X-Riesz-Download-Token", "X-Riesz-SHA256",
)
HOP = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailer", "transfer-encoding", "upgrade",
}


async def prevent_redirect(session, context, params):
    # ws_connect follows redirects by default, even with an explicit Cookie header.
    raise aiohttp.ClientError("Unexpected redirect")


def open_client():
    trace = aiohttp.TraceConfig()
    trace.on_request_redirect.append(prevent_redirect)
    return aiohttp.ClientSession(
        cookie_jar=aiohttp.DummyCookieJar(), trace_configs=[trace],
        timeout=aiohttp.ClientTimeout(total=None, sock_connect=8, sock_read=600),
    )


class Gateway:
    def __init__(self, target: URL, official: URL):
        self.target = str(target)
        self.official = str(official)
        self.base_headers = {"Host": official.host_port_subcomponent,
                             "X-Forwarded-Proto": official.scheme}

    def headers(self, request, public=False):
        headers = dict(self.base_headers)
        if not public:
            # Do not send unrelated cookies from the campus domain to Manager.
            cookies = [f"{key}={request.cookies[key]}" for key in ("riesz_session", "riesz_csrf")
                       if key in request.cookies and request.cookies[key].isalnum()]
            if cookies:
                headers["Cookie"] = "; ".join(cookies)
        for key in FORWARD:
            if key in request.headers:
                headers[key] = request.headers[key]
        if request.headers.get("Origin") == "null":
            headers["Origin"] = "null"  # opaque sandboxed /api/view/ document
        elif "Origin" in request.headers:
            headers["Origin"] = self.official
            headers["Referer"] = self.official + "/"
        return headers

    async def require_login(self, request):
        headers = self.headers(request)
        # Never pass a request body length, validators or a Range on this independent GET.
        auth = {k: v for k, v in headers.items() if k in (*self.base_headers, "Cookie", "User-Agent")}
        async with self.client.get(self.target + "/api/auth/state", headers=auth,
                                   allow_redirects=False, timeout=aiohttp.ClientTimeout(total=8)) as resp:
            if resp.status == 401:
                raise web.HTTPUnauthorized()
            if resp.status != 200:
                raise web.HTTPBadGateway()
            try:
                state = await resp.json()
            except (ValueError, aiohttp.ContentTypeError):
                raise web.HTTPBadGateway() from None
        flags = ("authenticated", "pendingTotp", "totpSetupRequired")
        if not isinstance(state, dict) or any(type(state.get(key)) is not bool for key in flags):
            raise web.HTTPBadGateway()
        if not state["authenticated"] or state["pendingTotp"]:
            raise web.HTTPUnauthorized()
        if state["totpSetupRequired"]:
            raise web.HTTPForbidden()

    def url(self, request):
        return URL(self.target + request.rel_url.raw_path_qs, encoded=True)

    async def http(self, request, public=False):
        headers = self.headers(request, public)
        # Preserve bytes, Range semantics, repeated Set-Cookie and the viewer's sandbox CSP.
        headers["Accept-Encoding"] = "identity"
        async with self.client.request(
            request.method, self.url(request), headers=headers,
            data=request.content if request.can_read_body else None,
            allow_redirects=False, auto_decompress=False,
        ) as upstream:
            blocked = HOP | {v.strip().lower() for value in upstream.headers.getall("Connection", [])
                             for v in value.split(",")}
            if public:
                blocked.add("set-cookie")
            outgoing = CIMultiDict((k, v) for k, v in upstream.headers.items()
                                   if k.lower() not in blocked)
            response = web.StreamResponse(status=upstream.status, headers=outgoing)
            await response.prepare(request)
            try:
                async for part in upstream.content.iter_chunked(65536):
                    await response.write(part)
            except (aiohttp.ClientError, TimeoutError):
                # A truncated download cannot be turned into a JSON error after prepare().
                if request.transport:
                    request.transport.close()
            return response

    async def websocket(self, request):
        browser = web.WebSocketResponse(max_msg_size=32 << 20)
        if not browser.can_prepare(request).ok:
            raise web.HTTPBadRequest()
        async with self.client.ws_connect(
            self.url(request), headers=self.headers(request), max_msg_size=32 << 20,
        ) as upstream:
            await browser.prepare(request)
            tasks = [asyncio.create_task(relay(browser, upstream)),
                     asyncio.create_task(relay(upstream, browser))]
            try:
                await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                code = upstream.close_code or browser.close_code or 1000
                if code in (1005, 1006, 1015):
                    code = 1011
                await asyncio.gather(browser.close(code=code), upstream.close(code=code))
            return browser


async def relay(source, destination):
    async for message in source:
        if message.type == aiohttp.WSMsgType.TEXT:
            await destination.send_str(message.data)
        elif message.type == aiohttp.WSMsgType.BINARY:
            await destination.send_bytes(message.data)
        else:
            break
