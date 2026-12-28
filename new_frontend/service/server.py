"""Loopback-only campus server. Run one process per profile."""

import asyncio
from dataclasses import dataclass, field
import hmac
import os
from pathlib import Path
import re

import aiohttp
from aiohttp import web
from yarl import URL

from campus import Campus
from gateway import Gateway, open_client


def origin(value):
    url = URL(value)
    if (url.scheme not in ("https", "http") or not url.host or url.user is not None
            or url.raw_path_qs != "/" or url.fragment):
        raise ValueError("Expected an HTTP(S) origin")
    return url.origin()


@dataclass(frozen=True)
class Settings:
    official: URL
    origin: URL
    gateway: URL
    port: int
    dist: Path
    profile: Path
    key: str = field(repr=False)

    @classmethod
    def from_env(cls):
        env = os.environ
        if not env.get("CAMPUS_OFFICIAL_ORIGIN"):
            raise ValueError("CAMPUS_OFFICIAL_ORIGIN is required")
        port = int(env.get("CAMPUS_PORT", "18579"))
        if not 1 <= port <= 65535:
            raise ValueError("CAMPUS_PORT must be between 1 and 65535")
        return cls(
            origin(env["CAMPUS_OFFICIAL_ORIGIN"]),
            origin(env.get("CAMPUS_ORIGIN", f"http://127.0.0.1:{port}")),
            origin(env.get("CAMPUS_GATEWAY", "http://127.0.0.1:18573")),
            port,
            Path(env.get("CAMPUS_DIST", Path(__file__).resolve().parents[1] / "dist")).expanduser(),
            Path(env.get("CAMPUS_PROFILE", "~/.local/state/riesz-campus/profile-v2.json")).expanduser(),
            env.get("DEEPSEEK_API_KEY", "").strip(),
        )


# Only the listed public resources may fall back to the official frontend.
PUBLIC = re.compile(
    r"/(?:push-sw\.js|pcm-worklet\.js|favicon\.png|manifest\.webmanifest|"
    r"icons/[\w-]+\.png|(?:mascot|doll)/[\w-]+\.webp|doll/sounds/[\w-]+\.wav)"
)
BUILD = re.compile(
    r"/(?:index\.html|desk\.html|music\.mp3|sw\.js|registerSW\.js|workbox-[\w-]+\.js|"
    r"assets/(?:[\w.-]+/)*[\w.-]+\.(?:js|mjs|css|json|woff2?|ttf|otf|png|jpe?g|webp|gif|svg|avif|mp3|wav|ogg|wasm))"
)


def check_source(request, settings):
    if request.headers.getall("Host", []) != [settings.origin.host_port_subcomponent]:
        raise web.HTTPForbidden()
    if (not request.raw_path.startswith("/") or request.raw_path.startswith("//")
            or "\\" in request.path or "\x00" in request.path
            or any(p in (".", "..") for p in request.path.split("/"))):
        raise web.HTTPBadRequest()
    sources = request.headers.getall("Origin", [])
    write = request.method not in ("GET", "HEAD", "OPTIONS")
    if request.path.startswith("/api/view/") and not write and sources == ["null"]:
        return
    if sources or write or request.path.startswith("/ws/"):
        if sources != [str(settings.origin)]:
            raise web.HTTPForbidden()
    if request.path.startswith("/campus/") and write:
        token = request.cookies.get("riesz_csrf", "")
        if (not token or not token.isascii() or not token.isalnum()
                or not hmac.compare_digest(token.encode(), request.headers.get("X-CSRFToken", "").encode())):
            raise web.HTTPForbidden()
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()


async def prepare(request, response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    if request.path.startswith(("/api/", "/campus/")):
        response.headers["Cache-Control"] = "private, no-store"
    elif request.path.endswith(".html") or request.path == "/" or request.path.startswith(("/s/", "/p/")):
        response.headers["Content-Security-Policy"] = "frame-ancestors 'self'"
        response.headers["Cache-Control"] = "no-cache"


def create_app(settings=None):
    config = settings or Settings.from_env()
    root = config.dist.resolve()
    if config.profile.resolve().is_relative_to(root):
        raise ValueError("CAMPUS_PROFILE must be outside CAMPUS_DIST")
    gateway = Gateway(config.gateway, config.official)
    campus = Campus(config.profile, config.key)

    async def clients(app):
        async with open_client() as client:
            gateway.client = client
            yield

    async def dispatch(request):
        check_source(request, config)
        path = request.path
        if path.startswith("/api/"):
            return await gateway.http(request)
        if path.startswith("/ws/"):
            return await gateway.websocket(request)
        if path in ("/campus/profile", "/campus/ask"):
            methods = ["POST"] if path == "/campus/ask" else ["GET", "POST"]
            if request.method not in methods:
                raise web.HTTPMethodNotAllowed(request.method, methods)
            await gateway.require_login(request)
            if path == "/campus/profile":
                return await campus.profile(request)
            return await campus.ask(request, gateway.client)

        if request.method not in ("GET", "HEAD"):
            raise web.HTTPNotFound()
        if path == "/":
            path = "/index.html"
        elif re.fullmatch(r"/s/[a-zA-Z0-9_-]+|/p/[^/]+", path):
            # Project IDs include directory names as well as ~root and ext:<id>.
            key = "session" if path.startswith("/s/") else "new"
            location = URL("/desk.html").with_query({key: path[3:]})
            return web.Response(status=302, headers={"Location": str(location)})
        public = PUBLIC.fullmatch(path)
        if not (public or BUILD.fullmatch(path)) or any(p.startswith(".") for p in path.split("/")):
            raise web.HTTPNotFound()
        file = root / path[1:]
        if file.resolve() != file:
            raise web.HTTPNotFound()
        if file.is_file():
            return web.FileResponse(file)
        if public:
            return await gateway.http(request, public=True)
        raise web.HTTPNotFound()

    async def handle(request):
        try:
            return await dispatch(request)
        except web.HTTPException as exc:
            status = exc.status
            headers = {k: v for k, v in exc.headers.items() if k in ("Retry-After", "Allow")}
            return web.json_response({"error": exc.reason}, status=status, headers=headers)
        except (ValueError, RecursionError):
            return web.json_response({"error": "请求格式错误"}, status=400)
        except asyncio.TimeoutError:
            return web.json_response({"error": "上游服务超时"}, status=504)
        except aiohttp.ClientError:
            return web.json_response({"error": "上游服务不可用"}, status=502)
        except OSError:
            return web.json_response({"error": "读写失败"}, status=500)

    app = web.Application(client_max_size=512 * 1024, handler_args={"auto_decompress": False})
    app.cleanup_ctx.append(clients)
    app.on_response_prepare.append(prepare)
    app.router.add_route("*", "/{path:.*}", handle)
    return app


if __name__ == "__main__":
    settings = Settings.from_env()
    web.run_app(create_app(settings), host="127.0.0.1", port=settings.port, access_log=None)
