"""The DeepSeek Harness version gate for Riesz-managed provider routes.

Riesz-managed DSH rows mount the ``./provider`` export of
``@deepseek-ai/dsh-llm-pi-ai``. 0.3.0-rc.2 is the oldest DSH release verified
with these rows, so older binaries are told to upgrade before a managed route
is selected or a session is started. Riesz Manager only checks the version:
it never installs or upgrades DSH itself.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
import time
from dataclasses import dataclass
from typing import Any

MINIMUM_VERSION = "0.3.0-rc.2"
PROBE_TIMEOUT = 8.0
# A supported version stays cached for as long as the binary's path/mtime/size
# stay the same.  Unsupported or unreadable versions retry after a short pause,
# so a manual upgrade is picked up on the next refresh without waiting for a
# probe of the binary every list request.
CACHE_TTL = 300.0
FAILURE_TTL = 15.0

_VERSION_RE = re.compile(r"(?<![0-9A-Za-z])v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?")

UNKNOWN_ISSUE = f"无法确认 DeepSeek Harness 版本，最低支持版本为 {MINIMUM_VERSION}；请检查 DSH 安装后重试"


@dataclass(frozen=True)
class DshVersionStatus:
    path: str | None
    current: str | None
    issue: str | None

    @property
    def ok(self) -> bool:
        return self.issue is None

    def public(self) -> dict[str, Any]:
        return {"current": self.current, "minimum": MINIMUM_VERSION,
                "supported": self.issue is None, "issue": self.issue}


# (path, mtime_ns, size) -> (expires_at; None means no expiry, status)
_cache: dict[tuple[str, int, int], tuple[float | None, DshVersionStatus]] = {}


def clear_cache() -> None:
    _cache.clear()


def _version_key(text: str) -> tuple[Any, ...] | None:
    match = _VERSION_RE.search(text or "")
    if match is None:
        return None
    release = tuple(int(match.group(index)) for index in (1, 2, 3))
    prerelease = match.group(4)
    if prerelease is None:
        return release, (1,)
    parts = tuple((0, int(part)) if part.isdigit() else (1, part) for part in prerelease.split("."))
    return release, (0, parts)


def parse_version(text: str | None) -> str | None:
    """The first semantic version (without a leading v) found in probe output."""
    match = _VERSION_RE.search(text or "")
    if match is None:
        return None
    return match.group(0).lstrip("v")


def supported(version: str | None) -> bool:
    if not version:
        return False
    parsed = _version_key(version)
    if parsed is None:
        return False
    minimum = _version_key(MINIMUM_VERSION)
    assert minimum is not None
    return parsed >= minimum


def _issue_for(version: str) -> str | None:
    if supported(version):
        return None
    return f"DeepSeek Harness {version} 低于最低支持版本 {MINIMUM_VERSION}，请手动升级 DSH 后重试"


async def _probe(path: str) -> DshVersionStatus:
    env = dict(os.environ)
    binary_dir = os.path.dirname(os.path.abspath(path))
    env["PATH"] = binary_dir + (os.pathsep + env["PATH"] if env.get("PATH") else "")
    try:
        process = await asyncio.create_subprocess_exec(
            path, "--version",
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            env=env,
        )
    except (OSError, ValueError):
        return DshVersionStatus(path, None, UNKNOWN_ISSUE)
    try:
        out, err = await asyncio.wait_for(process.communicate(), timeout=PROBE_TIMEOUT)
    except asyncio.TimeoutError:
        process.kill()
        with contextlib.suppress(Exception):
            await process.wait()
        return DshVersionStatus(path, None, UNKNOWN_ISSUE)
    if process.returncode != 0:
        return DshVersionStatus(path, None, UNKNOWN_ISSUE)
    text = out.decode("utf-8", "replace")
    if not text.strip():
        text = err.decode("utf-8", "replace")
    version = parse_version(text)
    if version is None:
        return DshVersionStatus(path, None, UNKNOWN_ISSUE)
    return DshVersionStatus(path, version, _issue_for(version))


async def status(path: str | None) -> DshVersionStatus | None:
    """Show whether the configured DSH binary can run managed provider routes.

    ``None`` means no binary path is known (the installation is checked
    elsewhere); otherwise the returned status has ``issue == None`` when the
    version is acceptable, or a Chinese reason the route is unavailable.
    """
    if not path:
        return None
    try:
        info = os.stat(path)
    except OSError:
        return DshVersionStatus(path, None, UNKNOWN_ISSUE)
    key = (path, info.st_mtime_ns, info.st_size)
    now = time.monotonic()
    cached = _cache.get(key)
    if cached is not None:
        expires, cached_status = cached
        if expires is None or expires > now:
            return cached_status
    try:
        result = await _probe(path)
    except Exception:            # noqa: BLE001 - the gate must not turn a listing into a 500
        result = DshVersionStatus(path, None, UNKNOWN_ISSUE)
    if result.ok:
        _cache[key] = (None, result)
    else:
        _cache[key] = (now + FAILURE_TTL, result)
    return result


async def issue(path: str | None) -> str | None:
    """The user-facing reason a managed route cannot be used, or None."""
    result = await status(path)
    return None if result is None else result.issue
