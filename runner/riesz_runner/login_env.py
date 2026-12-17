"""Variables a login shell sets that the runner itself lacks.

The runner runs as a service, so it does not have what the user's shell startup files export (~/.profile, and
through it ~/.bashrc). Claude Code reads those files itself and Codex runs commands in a login shell, but
Antigravity runs them with a plain `bash -c` that reads neither: a command there misses whatever the user
exported for their tools (for example the credentials a command-line client reads from its variables).

So a harness process gets them added to its environment: only the names the runner does not have, so nothing the
runner sets on purpose is overridden. They are read from a login shell once, and again after a startup file changes.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
from pathlib import Path

log = logging.getLogger(__name__)

STARTUP_FILES = (".profile", ".bash_profile", ".bash_login", ".bashrc")
# Set by the shell itself or about the shell that ran, not something the user exported.
SHELL_OWN = frozenset({"_", "SHLVL", "PWD", "OLDPWD", "BASH_EXECUTION_STRING"})
TIMEOUT_SECONDS = 15

_cache: tuple[tuple[float, ...], dict[str, str]] | None = None
_lock = asyncio.Lock()


def _stamp(home: Path) -> tuple[float, ...]:
    out = []
    for name in STARTUP_FILES:
        try:
            out.append((home / name).stat().st_mtime)
        except OSError:
            out.append(0.0)
    return tuple(out)


def parse_env(raw: bytes) -> dict[str, str]:
    """`env -0` output -> {name: value}."""
    out: dict[str, str] = {}
    for entry in raw.split(b"\0"):
        name, sep, value = entry.partition(b"=")
        if sep and name:
            out[name.decode(errors="replace")] = value.decode(errors="replace")
    return out


def missing_from(login: dict[str, str], own: dict[str, str]) -> dict[str, str]:
    return {k: v for k, v in login.items() if k not in own and k not in SHELL_OWN and not k.startswith("BASH_FUNC_")}


async def _read(home: Path) -> dict[str, str]:
    proc = await asyncio.create_subprocess_exec(
        "bash", "-lc", "env -0", cwd=str(home), env=dict(os.environ),
        stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        start_new_session=True)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=TIMEOUT_SECONDS)
    except asyncio.TimeoutError:
        with contextlib.suppress(ProcessLookupError):
            proc.kill()
        await proc.wait()
        raise
    return parse_env(out)


async def additions() -> dict[str, str]:
    """What a login shell exports that the runner's own environment does not have ({} if the shell fails)."""
    global _cache
    home = Path(os.environ.get("HOME") or Path.home())
    stamp = _stamp(home)
    async with _lock:
        if _cache is not None and _cache[0] == stamp:
            return dict(_cache[1])
        try:
            found = missing_from(await _read(home), dict(os.environ))
        except Exception as exc:  # noqa: BLE001 - a broken startup file must not stop sessions from starting
            log.warning("could not read the login shell's environment: %s", exc)
            found = {}
        _cache = (stamp, found)
        log.info("login shell adds %d variable(s) to harness processes: %s", len(found), ", ".join(sorted(found)))
        return dict(found)
