"""Fetch slash commands and models for a directory without starting a conversation.

Spawns a short-lived `claude` process that is never sent a prompt (so it makes
no API calls and persists no session), performs the `initialize` handshake and
exits. Results are cached per working directory.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import shutil
import time
from typing import Any

from .config import Config
from .process import ClaudeProcess

CACHE_SECONDS = 600


def claude_bin_stamp(claude_bin: str) -> str:
    """Cache key suffix tracking the resolved binary file so `claude update` invalidates stale model probes at once."""
    resolved = shutil.which(claude_bin) or claude_bin
    with contextlib.suppress(OSError):
        real = os.path.realpath(resolved)
        return f"{real}@{os.stat(real).st_mtime_ns}"
    return claude_bin


class CapabilityProbe:
    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self._cache: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
        self._locks: dict[tuple[str, str], asyncio.Lock] = {}

    def _key(self, cwd: str) -> tuple[str, str]:
        return (cwd, claude_bin_stamp(self.cfg.claude_bin))

    def remember(self, cwd: str, info: dict[str, Any]) -> None:
        self._cache[self._key(cwd)] = (time.time(), info)

    async def get(self, cwd: str) -> dict[str, Any]:
        key = self._key(cwd)
        cached = self._cache.get(key)
        if cached and time.time() - cached[0] < CACHE_SECONDS:
            return cached[1]
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            cached = self._cache.get(key)
            if cached and time.time() - cached[0] < CACHE_SECONDS:
                return cached[1]
            info = await self._probe(cwd)
            self._cache[key] = (time.time(), info)
            return info

    async def _probe(self, cwd: str) -> dict[str, Any]:
        args = [self.cfg.claude_bin, "-p", "--output-format", "stream-json", "--verbose",
                "--input-format", "stream-json", "--no-session-persistence"]
        if self.cfg.login_shell:
            shell = os.environ.get("SHELL") or "/bin/bash"
            args = [shell, "-lc", 'exec "$0" "$@"', *args]
        proc = await asyncio.create_subprocess_exec(
            *args, cwd=cwd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL, env=ClaudeProcess._child_env(), limit=64 * 1024 * 1024,
        )
        assert proc.stdin and proc.stdout
        request = {"type": "control_request", "request_id": "probe", "request": {"subtype": "initialize"}}
        proc.stdin.write((json.dumps(request) + "\n").encode())
        await proc.stdin.drain()
        info: dict[str, Any] = {}
        try:
            async def read() -> None:
                nonlocal info
                while True:
                    line = await proc.stdout.readline()
                    if not line:
                        return
                    try:
                        msg = json.loads(line)
                    except ValueError:
                        continue
                    if msg.get("type") == "control_response":
                        info = (msg.get("response") or {}).get("response") or {}
                        return
            await asyncio.wait_for(read(), timeout=60)
        finally:
            proc.stdin.close()
            try:
                await asyncio.wait_for(proc.wait(), timeout=10)
            except asyncio.TimeoutError:
                proc.kill()
        return {
            "commands": info.get("commands") or [],
            "models": info.get("models") or [],
            "agents": info.get("agents") or [],
            "permissionMode": info.get("current_permission_mode"),
        }
