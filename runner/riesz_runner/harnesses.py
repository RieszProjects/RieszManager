"""Sessions of harnesses other than Claude Code (Codex, DeepSeek Harness), run through drivers/.

The rest of the runner was built around Claude Code: its transcripts, its
process protocol. Sessions of other harnesses live beside that instead of
inside it: this module keeps their list (<state dir>/harness_sessions.json),
the last conversation of each (<state dir>/harness/<id>.json, shown while the
session is not running), and one running driver per active session. The web
app reaches them through the same endpoints as Claude Code sessions; the
server hands requests for these sessions to the functions here.

Session ids are UUIDs, so they fit everywhere a Claude Code session id does:
Codex's own thread ids are, and dsh sessions are given one.
"""

from __future__ import annotations

import asyncio
import contextlib
import glob
import json
import logging
import os
import re
import shutil
import time
import uuid as uuidlib
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

from .drivers.antigravity import AntigravityDriver
from .drivers.base import UNIVERSAL_COMMANDS, Driver, universal_commands
from .modes import TIERS
from .drivers.codex import CodexDriver, fork_thread, probe_models
from .drivers.dsh import DSH_EFFORTS, EFFORTS, PROVIDER as DSH_DEEPSEEK_PROVIDER, DshDriver, native_patch
from .dsh_providers import DshProviderError, managed_connection as managed_dsh_route
from . import dsh_version
from .drivers.gemini import GeminiDriver, settings_file
from .drivers.jsonrpc import JsonRpcError
from .drivers.mcode import McodeDriver
from . import codex_subagents, compaction, handoff, login_env, routes
from .subagents import child_activity
from .transcript_cache import TranscriptCache
from .attention import LONG_TURN_SECONDS, describe_request
from .credentials import PROVIDERS, CredentialError
from .process import _PARENT_ENV_NAMES, _PARENT_ENV_PREFIXES, ClaudeProcess, ControlError
from .procs import active_child_commands

if TYPE_CHECKING:
    from .hub import Hub

log = logging.getLogger(__name__)

SAVE_DELAY = 2.0
REAP_INTERVAL = 60.0

MODELS_TTL = 600.0

DSH_PROVIDER_CONFIG_CHANGED = (
    "此会话使用的 DSH 服务商配置已更改或已被删除，不能继续发送消息。"
    "历史记录仍然保留；请新建会话，或重新选择模型或线路。"
)

COMMAND_FORMS = re.compile(r"^(/\S+|offered:/\S+|method:\w+|none:.+)$")


@dataclass(frozen=True)
class HarnessSpec:
    """Everything the runner and the web app need to know about a harness. Every field is required, and the
    tables are checked here: adding a harness means deciding each entry (drivers/README.md lists them all,
    tests/test_conformance.py checks what can only be checked once the harness is registered)."""
    id: str
    name: str                 # full name, e.g. "DeepSeek Harness"
    label: str                # short name for tags, e.g. "DeepSeek"
    bin: str                  # executable looked up on PATH, in nvm's Node versions and in ~/.local/bin
    driver: type[Driver]
    arg: str                  # the driver's keyword for the executable's path
    native_provider: str      # the provider of its own route (credentials.PROVIDERS), e.g. "openai" for Codex
    resume_command: str | None   # terminal command to continue a session, "{id}" for its id; None: none by id
    handoff: str              # how a conversation moved here is given to it: one of handoff.STRATEGIES
    fork: str                 # "native" (the harness forks itself) or "copy" (a new session with the history rewritten)
    commands: dict[str, str]  # each of drivers.base.UNIVERSAL_COMMANDS -> how this harness does it (forms listed there)
    modes: dict[str, str]     # each of modes.TIERS -> the mode of this harness to use for it
    tools: str                # Riesz Manager's own tools (tools.py): "mcp" (Driver.mount_tools) or "none:<reason>"
    mcp_tool_timeout: int = 600  # seconds this harness waits for an MCP tools/call before timing it out

    def __post_init__(self) -> None:
        if set(self.commands) != set(UNIVERSAL_COMMANDS):
            raise TypeError(f"{self.id}: commands must cover exactly {sorted(UNIVERSAL_COMMANDS)}, got {sorted(self.commands)}")
        for name, how in self.commands.items():
            if not COMMAND_FORMS.match(how):
                raise TypeError(f"{self.id}: /{name} -> {how!r} is not one of /cmd, offered:/cmd, method:name, none:reason")
            if how.startswith("method:") and not callable(getattr(self.driver, how[7:], None)):
                raise TypeError(f"{self.id}: /{name} -> {how}: {self.driver.__name__} has no such method")
        if set(self.modes) != set(TIERS):
            raise TypeError(f"{self.id}: modes must name a mode for each of {TIERS}, got {sorted(self.modes)}")
        known = {m.id for m in self.driver(cwd="/", sink=None).modes()}
        if known and not set(self.modes.values()) <= known:
            raise TypeError(f"{self.id}: modes names {sorted(set(self.modes.values()) - known)}, not modes of {self.driver.__name__}")
        from .handoff import STRATEGIES
        if self.handoff not in STRATEGIES:
            raise TypeError(f"{self.id}: handoff {self.handoff!r} is not one of {sorted(STRATEGIES)} (handoff.py)")
        if self.fork not in ("native", "copy"):
            raise TypeError(f"{self.id}: fork must be native or copy")
        if self.tools == "mcp":
            if self.driver.mount_tools is Driver.mount_tools:
                raise TypeError(f"{self.id}: tools='mcp' but {self.driver.__name__} does not implement mount_tools")
        elif not self.tools.startswith("none:") or len(self.tools) <= 5:
            raise TypeError(f"{self.id}: tools must be 'mcp' or 'none:<reason>'")
        if self.mcp_tool_timeout <= 0:
            raise TypeError(f"{self.id}: mcp_tool_timeout must be positive")

    def meta(self) -> dict[str, Any]:
        return {"id": self.id, "name": self.name, "label": self.label, "nativeProvider": self.native_provider,
                "resumeCommand": self.resume_command, "handoff": self.handoff, "fork": self.fork, "tools": self.tools}


HARNESSES: dict[str, HarnessSpec] = {s.id: s for s in (
    HarnessSpec(
        id="codex", name="Codex", label="Codex", bin="codex", driver=CodexDriver, arg="codex", native_provider="openai",
        resume_command="codex resume {id}", handoff="inject-responses", fork="native",
        commands={"compact": "method:compact_thread"},                     # thread/compact/start (checked 11-20)
        # No mode asks before every edit: read-only (asks before writing) is the nearest careful one.
        modes={"readonly": "read-only", "ask": "read-only", "edits": "auto", "auto": "auto", "full": "full-access"},
        tools="mcp", mcp_tool_timeout=900,
    ),
    HarnessSpec(
        id="dsh", name="DeepSeek Harness", label="DeepSeek", bin="dsh", driver=DshDriver, arg="dsh", native_provider="deepseek",
        resume_command="dsh tui --resume {id}", handoff="dsh-seed", fork="copy",
        commands={"compact": "/compact"},                                   # its SDK runs bare /compact natively
        modes={"readonly": "read-only", "ask": "read-only", "edits": "workspace-write", "auto": "workspace-write",
               "full": "danger-full-access"},
        tools="mcp", mcp_tool_timeout=900,
    ),
    HarnessSpec(
        id="gemini", name="Gemini CLI", label="Gemini", bin="gemini", driver=GeminiDriver, arg="gemini", native_provider="gemini",
        resume_command=None, handoff="first-message", fork="copy",
        # Its ACP mode offers only memory, extensions, init, restore, about and help: /compress is not among them.
        commands={"compact": "none:Gemini CLI 在 ACP 模式下没有压缩命令（上下文快满时它会自己压缩）"},
        modes={"readonly": "plan", "ask": "default", "edits": "autoEdit", "auto": "autoEdit", "full": "yolo"},
        tools="mcp",
    ),
    HarnessSpec(
        id="antigravity", name="Antigravity", label="Antigravity", bin="agy", driver=AntigravityDriver, arg="agy",
        native_provider="gemini", resume_command="agy --conversation {id}", handoff="first-message", fork="copy",
        commands={"compact": "offered:/compact"},     # agy has /compact; used when its ACP command list offers it
        # No read-only mode: plan (plans first, then asks like default) is the most careful. Nothing
        # approves everything: Riesz Manager's rz-bypass.
        modes={"readonly": "plan", "ask": "default", "edits": "accept-edits", "auto": "auto", "full": "rz-bypass"},
        tools="mcp", mcp_tool_timeout=180,            # agy acp enforces a 3m0s MCP tool-call timeout
    ),
    HarnessSpec(
        id="mcode", name="MiniMax Code", label="MiniMax", bin="mcode", driver=McodeDriver, arg="mcode",
        native_provider="minimax", resume_command="mcode --session {id}", handoff="first-message", fork="copy",
        commands={"compact": "offered:/compact"},     # in mcode's ACP command list (0.8.9)
        # mcode separates interaction mode (default/plan) from permission mode
        # (default/auto/bypassPermissions). The latter is this table's mode:
        # there is no read-only or edit-only approval level. The conservative
        # choice for readonly/ask/edits is its explicit Ask mode.
        modes={"readonly": "default", "ask": "default", "edits": "default", "auto": "auto",
               "full": "bypassPermissions"},
        tools="mcp", mcp_tool_timeout=120,            # @minimax-ai/code 0.8.9 default MCP call timeout
    ),
)}

# Claude Code runs through process.py rather than a driver; the same facts about it.
CLAUDE_META = {"id": "claude", "name": "Claude Code", "label": "Claude Code", "nativeProvider": "anthropic",
               "resumeCommand": "claude --resume {id}", "handoff": "claude", "fork": "native", "tools": "mcp"}
CLAUDE_COMMANDS = {"compact": "/compact"}       # Claude Code's own; its whole command list comes from the process


def find_bin(name: str, configured: str | None) -> str | None:
    """The harness's executable: as configured, on PATH, or in an nvm Node installation (newest first)."""
    if configured:
        return configured if os.access(configured, os.X_OK) else None
    found = shutil.which(name) or (os.path.expanduser(f"~/.local/bin/{name}") if os.access(os.path.expanduser(f"~/.local/bin/{name}"), os.X_OK) else None)
    if found:
        return found
    candidates = sorted(glob.glob(os.path.expanduser(f"~/.nvm/versions/node/*/bin/{name}")), key=os.path.getmtime, reverse=True)
    return candidates[0] if candidates else None


def _iso(ts: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ts)) + f".{int(ts % 1 * 1000):03d}Z"


class Harnesses:
    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.cfg = hub.cfg
        self.path = self.cfg.state_dir / "harness_sessions.json"
        self.cache_dir = self.cfg.state_dir / "harness"
        self.records: dict[str, dict[str, Any]] = {}
        self.drivers: dict[str, Driver] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._snapshots = TranscriptCache(self.cache_dir, SAVE_DELAY)
        self._active: dict[str, float] = {}
        self._models: dict[str, tuple[float, list[dict[str, Any]]]] = {}
        self._stopping: set[str] = set()
        self._load()
        self._adopt_dsh_provider_bindings()

    # ---- what is available ------------------------------------------------------------

    def bin(self, harness: str) -> str | None:
        configured = {"codex": self.cfg.codex_bin, "dsh": self.cfg.dsh_bin, "gemini": self.cfg.gemini_bin,
                      "antigravity": self.cfg.agy_bin, "mcode": self.cfg.mcode_bin}.get(harness)
        return find_bin(HARNESSES[harness].bin, configured or None)

    def commands(self, session_id: str | None = None, harness: str | None = None) -> list[dict[str, Any]]:
        """The composer's slash commands for a session (or a harness, before one exists): the universal commands
        the harness can do (HarnessSpec.commands), then its own."""
        harness = harness or self.harness_of(session_id or "")
        spec = HARNESSES[harness]
        driver = self.drivers.get(session_id or "")
        own = driver.native_commands() if driver is not None and driver.alive else []
        offered = {c["name"] for c in own}
        out = []
        for cmd in universal_commands():
            how = spec.commands[cmd["name"]]
            if cmd["name"] != "compact" and (how.startswith("none:") or (how.startswith("offered:") and driver is not None and driver.alive
                                           and how.split("/", 1)[1] not in offered)):
                continue
            out.append(cmd)
        return out + [c for c in own if c["name"] not in UNIVERSAL_COMMANDS]

    async def run_universal(self, session_id: str, name: str, args: str, message_uuid: str) -> None:
        """A universal command, the way HarnessSpec.commands says this harness does it."""
        rec = self.records[session_id]
        spec = HARNESSES[rec["harness"]]
        how = spec.commands[name]
        if how.startswith("none:"):
            if name == "compact":
                return await self.hub.compact.rollover(session_id)
            raise ControlError(how[5:])
        driver = await self.ensure(session_id)
        if name == "compact":
            driver.memory_revision = None
        try:
            if how.startswith("method:"):
                await getattr(driver, how[7:])(args)
            else:
                native = how.split(":", 1)[1] if how.startswith("offered:") else how
                if how.startswith("offered:") and native[1:] not in {c["name"] for c in driver.native_commands()}:
                    if name == "compact":
                        return await self.hub.compact.rollover(session_id)
                    raise ControlError(f"{spec.name} does not offer {native} in this session")
                await driver.send(native + (f" {args}" if args else ""), [], message_uuid)
            rec["hadCommand"] = True
            rec["updatedAt"] = time.time()
            self._save()
        except (ValueError, JsonRpcError) as exc:
            raise ControlError(getattr(exc, "message", None) or str(exc)) from None

    async def available(self) -> list[dict[str, Any]]:
        """Every harness (Claude Code first): what it is (HarnessSpec.meta), its routes, modes and commands,
        and whether a session of it can be started."""
        bins = self.hub.bins()
        out: list[dict[str, Any]] = [{**CLAUDE_META, "available": True, "reason": None,
                                      "routes": await routes.describe("claude", self.hub.credentials, bins)}]
        for hid, spec in HARNESSES.items():
            path = self.bin(hid)
            sample = spec.driver(cwd="/", sink=_nowhere)
            described = await routes.describe(hid, self.hub.credentials, bins) if path else []
            reason = None
            if path is None:
                reason = f"{spec.bin} 没有安装"
            elif hid in routes.ROUTES and not any(r["available"] for r in described):   # (test harnesses have no routes)
                reason = described[0]["reason"] if len(described) == 1 else "没有可用的订阅或 API key"
                if hid == "dsh" and any(route.get("dshManaged") for route in described):
                    # When managed routes exist, the version message is more
                    # useful than "no keys/logins".
                    reason = await dsh_version.issue(path) or reason
            out.append({**spec.meta(), "available": reason is None, "reason": reason, "routes": described,
                        "modes": [m.__dict__ for m in sample.modes()],
                        "defaultMode": sample.mode,
                        "defaultModel": sample.model, "capabilities": spec.driver.capabilities.as_dict(),
                        "commands": self.commands(harness=hid)})
        if not any(r["available"] for r in out[0]["routes"]):
            out[0]["available"] = False
            out[0]["reason"] = "没有登录 claude.ai，也没有设置 API key"
        return out

    async def _route(self, harness: str, route: str | None) -> str:
        """The route a session uses: the one asked for, else the first available (subscription first)."""
        if harness not in routes.ROUTES:
            return route or ""
        if route:
            if not routes.valid(harness, route):
                raise ControlError(f"{HARNESSES[harness].name} cannot use {route}")
            if harness == "dsh" and managed_dsh_route(route) is not None:
                try:
                    self.hub.credentials.dsh_providers.by_route(route)
                except DshProviderError as exc:
                    raise ControlError(str(exc)) from None
            return route
        found = await routes.default(harness, self.hub.credentials, self.hub.bins())
        if found is None:
            raise ControlError(f"no subscription or API key is set up for {HARNESSES[harness].name}")
        return found

    async def _env(self, harness: str, route: str) -> dict[str, str]:
        env = ClaudeProcess._child_env()
        # What the user's shell startup files export: Antigravity runs commands in a shell that reads none of them.
        for name, value in (await login_env.additions()).items():
            if not name.startswith(_PARENT_ENV_PREFIXES) and name not in _PARENT_ENV_NAMES and name != "RUNNER_TOKEN":
                env.setdefault(name, value)
        path = self.bin(harness)
        if path is None:
            raise ControlError(f"{HARNESSES[harness].bin} is not installed")
        env["PATH"] = os.path.dirname(path) + os.pathsep + env.get("PATH", "")   # node lives next to it
        for name in (p.env for p in PROVIDERS.values()):
            env.pop(name, None)                       # only the key the route needs
        for name in tuple(env):
            if name.startswith("RIESZ_DSH_") and name.endswith("_API_KEY"):
                env.pop(name, None)
        if not route:
            return env
        if harness == "dsh" and managed_dsh_route(route) is not None:
            try:
                name, key = await self.hub.credentials.dsh_providers.credential_for_route(route)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
            env[name] = key
            return env
        provider, auth = routes.split(route)
        if auth == "key":
            try:
                env[PROVIDERS[provider].env] = await self.hub.credentials.key(provider)
            except CredentialError as exc:
                raise ControlError(str(exc)) from None
        if harness == "dsh" and provider != "deepseek" and self.hub.credentials.configured("deepseek"):
            with contextlib.suppress(CredentialError):   # dsh's web search goes through DeepSeek
                env["DEEPSEEK_API_KEY"] = await self.hub.credentials.key("deepseek")
        return env

    async def _default_model(self, harness: str, route: str, *, resuming: bool = False) -> str | None:
        """Use route defaults without overriding a model restored by the CLI."""
        if harness == "antigravity" and route == "gemini:subscription" and not resuming:
            preferred = self.cfg.agy_default_model
            if preferred and any(m["value"] == preferred for m in await self.models(harness=harness, route=route)):
                return preferred
            return None
        if harness == "dsh" and managed_dsh_route(route) is not None:
            try:
                return self.hub.credentials.dsh_providers.default_model(route)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
        provider = routes.split(route)[0] if route else None
        if not ((harness == "codex" and provider == "deepseek") or (harness == "dsh" and provider not in (None, "deepseek"))):
            return None
        try:
            models = [m["value"] for m in await self.hub.credentials.models(str(provider))]
        except CredentialError as exc:
            raise ControlError(str(exc)) from None
        if harness == "codex":                 # DeepSeek's Responses API serves its Flash model
            return next((m for m in models if "flash" in m), "deepseek-flash")
        return models[0] if models else None

    async def _patch(self, harness: str, session_id: str | None, route: str) -> str | None:
        """dsh: the overlay that mounts the route's provider, written next to the session's cached items."""
        if harness != "dsh" or session_id is None or not route:
            return None
        managed = managed_dsh_route(route) is not None
        provider = routes.split(route)[0]
        if provider == "deepseek" and not managed:
            return None
        try:
            if managed:
                version_issue = await dsh_version.issue(self.bin("dsh"))
                if version_issue:
                    raise ControlError(version_issue)
                text = self.hub.credentials.dsh_providers.patch(route)
            else:
                models = await self.hub.credentials.models(provider)
                text = routes.dsh_patch(route, models)
        except (CredentialError, DshProviderError) as exc:
            raise ControlError(str(exc)) from None
        if text is None:
            return None
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        path = self.cache_dir / f"{session_id}.dsh-patch.yml"
        tmp = path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(tmp, path)
        return str(path)

    # ---- records -------------------------------------------------------------------------

    def _load(self) -> None:
        with contextlib.suppress(FileNotFoundError, ValueError, OSError):
            data = json.loads(self.path.read_text(encoding="utf-8"))
            for rec in data.get("sessions", []):
                if isinstance(rec, dict) and rec.get("id") and rec.get("harness") in HARNESSES:
                    self.records[rec["id"]] = rec

    def index_codex_children(self) -> None:
        """Backfill only pre-index caches, off the event loop during startup."""
        changed = False
        for sid, rec in self.records.items():
            if rec.get("harness") != "codex" or "codexAgents" in rec:
                continue
            rec["codexAgents"] = {}
            changed = True
            try:
                raw = (self.cache_dir / f"{sid}.json").read_bytes()
                if b"subAgentActivity" in raw:
                    codex_subagents.observe(rec, json.loads(raw)["items"])
            except (OSError, ValueError, KeyError, TypeError):
                continue
        if changed:
            self._save()

    def codex_children(self, sid: str) -> list[dict]:
        driver = self.drivers.get(sid)
        active = driver.active_agents if isinstance(driver, CodexDriver) and driver.alive else set()
        return codex_subagents.entries(self.records[sid], active)

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"sessions": list(self.records.values())}, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, self.path)

    def _current_dsh_binding(self, route: str, model: str | None = None) -> dict[str, Any] | None:
        if managed_dsh_route(route) is None:
            return None
        return self.hub.credentials.dsh_providers.session_binding(route, model)

    def _adopt_dsh_provider_bindings(self) -> None:
        """Backfill managed DSH sessions saved before configuration snapshots existed."""
        changed = False
        for rec in self.records.values():
            if rec.get("harness") != "dsh" or managed_dsh_route(rec.get("api") or "") is None:
                continue
            if "dshProviderBinding" in rec:
                continue
            try:
                rec["dshProviderBinding"] = self._current_dsh_binding(rec["api"], rec.get("model") or None)
            except DshProviderError:
                rec["dshProviderBinding"] = None
            changed = True
        if changed:
            self._save()

    def _provider_config_issue(self, session_id: str) -> str | None:
        rec = self.records.get(session_id)
        route = (rec or {}).get("api") or ""
        if rec is None or rec.get("harness") != "dsh" or managed_dsh_route(route) is None:
            return None
        binding = rec.get("dshProviderBinding")
        if not isinstance(binding, dict):
            return DSH_PROVIDER_CONFIG_CHANGED
        try:
            current = self._current_dsh_binding(route, rec.get("model") or None)
        except DshProviderError:
            return DSH_PROVIDER_CONFIG_CHANGED
        return None if current == binding else DSH_PROVIDER_CONFIG_CHANGED

    def has(self, session_id: str | None) -> bool:
        return bool(session_id) and session_id in self.records

    def harness_of(self, session_id: str) -> str | None:
        rec = self.records.get(session_id)
        return rec["harness"] if rec else None

    # ---- a conversation moved here from another session (handoff.py) -------------------

    def _imported(self, session_id: str) -> list[dict[str, Any]]:
        """The earlier conversation shown before this session's own items (its harness does not list it)."""
        if not (self.records.get(session_id) or {}).get("handoffFrom"):
            return []
        with contextlib.suppress(FileNotFoundError, ValueError, OSError):
            return json.loads((self.cache_dir / f"{session_id}.imported.json").read_text(encoding="utf-8")).get("items", [])
        return []

    async def set_imported(self, session_id: str, items: list[dict[str, Any]], source: str, title: str | None,
                           pending: str | None = None, *, compact: bool = False) -> None:
        """`pending`: history to put in front of the next message (harnesses with no history to write into)."""
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        (self.cache_dir / f"{session_id}.imported.json").write_text(json.dumps({"items": items}, ensure_ascii=False), encoding="utf-8")
        rec = self.records[session_id]
        rec["handoffFrom"] = source
        rec["promptCount"] = max(rec.get("promptCount") or 0, 1)        # listed like a session with a conversation
        if compact:
            rec["handoffCompact"] = True
        driver = self.drivers.get(session_id)
        if driver is not None and driver.items.items:
            rec["seededItemCount"] = len(driver.items.items)
        if pending:
            rec["pendingHandoff"] = pending
        if title:
            rec["customTitle"] = title
        self._save()
        await self.hub.broadcast_session(session_id, {"ev": "reset", "items": self.items(session_id), "hasMore": False})

    def _cached_items(self, session_id: str) -> list[dict[str, Any]]:
        with contextlib.suppress(FileNotFoundError, ValueError, OSError):
            return json.loads((self.cache_dir / f"{session_id}.json").read_text(encoding="utf-8")).get("items", [])
        return []

    # ---- what the web app reads ----------------------------------------------------------

    def live_info(self, session_id: str) -> dict[str, Any] | None:
        driver = self.drivers.get(session_id)
        if driver is None or not driver.alive:
            return None
        agents = (self.hub.agy_subagents.running_ids(session_id, parent_alive=True)
                  if driver.harness == "antigravity" else [])
        if isinstance(driver, CodexDriver):
            agents = [a["toolUseId"] for a in self.codex_children(session_id) if a["running"]]
        return {"hosted": True, "busy": driver.busy, "pid": driver.pid, "waiting": bool(driver.permissions),
                "agents": agents, "harness": driver.harness}

    def summary(self, session_id: str, *, native_count: int | None = None) -> dict[str, Any]:
        rec = self.records[session_id]
        live = self.live_info(session_id)
        if native_count is None or live:
            native_count = (self.hub.agy_subagents.count(session_id) if rec["harness"] == "antigravity"
                            else len(rec.get("codexAgents", {})))
        activity = child_activity(self.hub.managed_children(session_id), native_count)
        activity["subagentsActive"] += len((live or {}).get("agents", []))
        return {
            "sessionId": session_id, "harness": rec["harness"], "cwd": rec.get("cwd"), "gitBranch": None,
            "title": rec.get("customTitle") or rec.get("title"), "customTitle": rec.get("customTitle"), "firstPrompt": rec.get("firstPrompt"),
            "lastPrompt": rec.get("lastPrompt"), "createdAt": _iso(rec.get("createdAt") or 0), "updatedAt": _iso(rec.get("updatedAt") or 0),
            "promptCount": rec.get("promptCount") or 0, "model": rec.get("model"), "effort": rec.get("effort"),
            "permissionMode": rec.get("mode"), "project": self.hub.projects.project_id_for(rec.get("cwd")),
            "live": live, "mtime": rec.get("updatedAt") or 0, "size": 0, "keepAlive": bool(rec.get("keepAlive")),
            "startedBy": (self.hub.prefs.get(session_id) or {}).get("startedBy"), "interrupted": self.hub.prefs.interrupted(session_id),
            **activity,
            "subagentOf": (self.hub.prefs.get(session_id) or {}).get("subagentOf"),
            "api": rec.get("api"), "handoffFrom": rec.get("handoffFrom"), "handedOffTo": rec.get("handedOffTo"),
            "autoResume": self.hub.auto_resume.view(session_id),
        }

    async def summaries(self, project: str | None = None) -> list[dict[str, Any]]:
        # Reading old Antigravity logs on a cold list request can take seconds.
        # Only the file index runs in the worker. Read current session state on the loop.
        cold = [sid for sid, rec in self.records.items()
                if rec.get("harness") == "antigravity" and rec.get("promptCount")
                and not (sid in self.drivers and self.drivers[sid].alive)]
        counts = await asyncio.to_thread(lambda: {sid: self.hub.agy_subagents.count(sid) for sid in cold}) if cold else {}
        out = [self.summary(sid, native_count=counts.get(sid)) for sid, rec in self.records.items()
               if rec.get("promptCount") or sid in self.drivers]
        return [s for s in out if not project or s.get("project") == project]

    def state(self, session_id: str) -> dict[str, Any]:
        driver = self.drivers.get(session_id)
        rec = self.records[session_id]
        cls = HARNESSES[rec["harness"]].driver
        if driver is not None and driver.alive:
            state = driver.snapshot()
            if driver.harness == "antigravity":
                bg_tasks = self.hub.agy_subagents.active_tasks(
                    session_id, parent_alive=True, started_at=driver.started_at
                )
                if bg_tasks:
                    existing = list(state.get("tasks") or [])
                    seen_ids = {t.get("id") for t in existing}
                    desc_counts = Counter(
                        " ".join(str(t.get("description") or "").split())
                        for t in existing if t.get("description")
                    )
                    extra = []
                    for t in bg_tasks:
                        if t["id"] in seen_ids:
                            continue
                        norm = " ".join(str(t.get("description") or "").split())
                        if norm and desc_counts[norm] > 0:
                            desc_counts[norm] -= 1
                            continue
                        extra.append(t)
                    if extra:
                        state["tasks"] = existing + extra
        else:
            state = {"harness": rec["harness"], "hosted": False, "alive": False, "busy": False, "queue": [], "permissions": [],
                     "partial": None, "model": rec.get("model"), "effort": rec.get("effort"), "permissionMode": rec.get("mode"),
                     "capabilities": cls.capabilities.as_dict(), "exitCode": driver.exit_code if driver else None,
                     "lastResult": driver.last_result if driver and driver.last_result else rec.get("lastResult")}
        sample = driver or cls(cwd="/", sink=_nowhere)
        state["modes"] = [m.__dict__ for m in sample.modes()]
        state["api"] = rec.get("api")
        state["autoResume"] = self.hub.auto_resume.view(session_id)
        state["taskStatus"] = self.hub.task_status.view(session_id) if hasattr(self.hub, "task_status") else None
        state["taskChecklist"] = self.hub.task_status.get_checklist(session_id) if hasattr(self.hub, "task_status") else None
        held = self.hub.handoff_queue_entries(session_id)
        if held:
            state["queue"] = [*(state.get("queue") or []), *held]
        issue = self._provider_config_issue(session_id)
        if issue:
            state["providerConfigIssue"] = issue
        return state

    def items(self, session_id: str) -> list[dict[str, Any]]:
        driver = self.drivers.get(session_id)
        own = driver.items.items if driver is not None and driver.items.items else self._cached_items(session_id)
        return self._imported(session_id) + self._display_items(session_id, own)

    def _display_items(self, session_id: str, own: list[dict[str, Any]]) -> list[dict[str, Any]]:
        shown = _shown(own)
        if self.harness_of(session_id) == "antigravity":
            shown = self.hub.agy_subagents.hydrate_user_images(session_id, shown)
        return shown

    async def snapshot_page(self, sid: str, limit: int) -> tuple[list[dict[str, Any]], bool]:
        """Do not decode a potentially huge handoff prefix to serve the latest messages."""
        cached: list[dict[str, Any]] = []
        driver = self.drivers.get(sid)
        if not driver or not driver.items.items:
            cached = await asyncio.to_thread(self._cached_items, sid)

        def current() -> list[dict[str, Any]]:
            # Recheck after every disk read. No await between the final live view
            # and the websocket subscription, so no new driver events are lost.
            live = self.drivers.get(sid)
            return self._display_items(sid, live.items.items if live and live.items.items else cached)

        shown = current()
        if len(shown) <= limit and self.records.get(sid, {}).get("handoffFrom"):
            imported = await asyncio.to_thread(self._imported, sid)
            shown = imported + current()
        return shown[-limit:], len(shown) > limit

    async def models(self, session_id: str | None = None, harness: str | None = None,
                     route: str | None = None) -> list[dict[str, Any]]:
        """The models a harness offers on a route: Codex's own list for OpenAI, the provider's list otherwise."""
        rec = self.records.get(session_id or "")
        harness = harness or (rec["harness"] if rec else None)
        if harness not in HARNESSES:
            return []
        if harness not in routes.ROUTES:       # a harness without routes: whatever its driver offers
            driver = self.drivers.get(session_id or "")
            return await driver.models() if driver is not None and driver.alive else []
        route = route or (rec.get("api") if rec else None) or await routes.default(harness, self.hub.credentials, self.hub.bins())
        if route is None or not routes.valid(harness, route):
            return []
        if harness == "dsh" and managed_dsh_route(route) is not None:
            try:
                return self.hub.credentials.dsh_providers.models(route)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
        provider, auth = routes.split(route)
        try:
            if auth == "subscription" and harness == "antigravity":
                driver = self.drivers.get(session_id or "")
                models = await driver.models() if driver and driver.alive and rec and rec.get("api") == route else []
                if not models:
                    login = await self.hub.credentials.subscription(provider, self.hub.bins())
                    models = list((login or {}).get("models") or [])
                preferred = self.cfg.agy_default_model
                if preferred and any(m["value"] == preferred for m in models):
                    return [{**m, "isDefault": m["value"] == preferred} for m in models]
                return models
            if auth == "subscription" and harness == "mcode":
                driver = self.drivers.get(session_id or "")
                if driver is not None and driver.alive and rec and rec.get("api") == route:
                    return await driver.models()
                login = await self.hub.credentials.subscription(provider, self.hub.bins())
                return list((login or {}).get("models") or [])
            if harness == "codex" and provider == "openai":
                # The list is Codex's own: an updated codex (another binary) may list new models at once.
                codex_bin = self.bin("codex") or "codex"
                with contextlib.suppress(OSError):
                    codex_bin = f"{codex_bin}@{os.stat(os.path.realpath(shutil.which(codex_bin) or codex_bin)).st_mtime}"
                key = f"codex:{route}:{codex_bin}"
                cached = self._models.get(key)
                if cached and time.time() - cached[0] < MODELS_TTL:
                    return cached[1]
                driver = self.drivers.get(session_id or "")
                if driver is not None and driver.alive and rec and rec.get("api") == route:
                    models = await driver.models()
                else:
                    models = await probe_models(self.bin("codex") or "codex", str(self.cfg.workspace_root),
                                                await self._env("codex", route))
                if models:
                    self._models[key] = (time.time(), models)
                return models
            models = await self.hub.credentials.models(provider)
        except CredentialError as exc:
            raise ControlError(str(exc)) from None
        if harness == "dsh" and provider == "deepseek":
            # dsh adds "off" to DeepSeek's effort levels.
            models = [{**m, "supportedEffortLevels": ["off", *(m.get("supportedEffortLevels") or EFFORTS[1:])]} for m in models]
        return models

    # ---- sessions --------------------------------------------------------------------------

    async def _make(self, harness: str, *, cwd: str, session_id: str | None, route: str, model: str | None,
                    effort: str | None, mode: str | None) -> Driver:
        spec = HARNESSES[harness]
        extra: dict[str, Any] = {spec.arg: self.bin(harness)}
        settings = getattr(self.hub, "tool_settings", None)
        disabled = settings.native_off(harness) if settings else frozenset()
        if harness in ("codex", "gemini"):
            extra["native_off"] = disabled
        elif harness == "dsh":
            extra["tools_patch"] = native_patch(self.cfg.state_dir, disabled)
        value = compaction.read(self.cfg.state_dir).get(harness)
        if value:
            extra["compact_limit"] = value
            if harness == "dsh":
                extra["compact_patch"] = compaction.dsh_patch(self.cfg.state_dir, value)
        model = model or await self._default_model(harness, route, resuming=session_id is not None)
        if harness in ("codex", "antigravity"):
            extra["api"] = route
            if harness == "antigravity":
                extra["file_login"] = self.cfg.agy_file_login
        elif harness == "dsh":
            if managed_dsh_route(route) is not None and not model:
                raise ControlError("the managed DSH provider has no configured models")
            if managed_dsh_route(route) is not None:
                try:
                    managed_models = self.hub.credentials.dsh_providers.models(route)
                except DshProviderError as exc:
                    raise ControlError(str(exc)) from None
                selected = next((item for item in managed_models if item["value"] == model), None)
                if selected is None:
                    raise ControlError("unknown model for the managed DSH provider")
                if effort not in selected["supportedEffortLevels"]:
                    effort = None             # a previous route/model may support different efforts
            extra["provider"] = routes.dsh_provider(route)
            extra["patch"] = await self._patch(harness, session_id, route)
            extra["default_model"] = model
        elif harness == "gemini":
            extra["settings"] = settings_file(self.cfg.state_dir, value)
        if spec.tools == "mcp":
            extra["tools"] = self.hub.tool_server
            if self.hub.extra_tools:
                extra["extra_tools"] = self.hub.extra_tools
        return spec.driver(cwd=cwd, sink=self._sink, session_id=session_id, model=model, effort=effort, mode=mode,
                              env=await self._env(harness, route), permission_timeout=self.cfg.permission_timeout, **extra)

    async def create(self, harness: str, cwd: str, *, model: str | None = None, effort: str | None = None,
                     mode: str | None = None, api: str | None = None, session_id: str | None = None,
                     seed: list[dict[str, str]] | None = None) -> Driver:
        if harness not in HARNESSES:
            raise ControlError(f"unknown harness {harness}")
        if self.hub.reload_ready.is_set():
            raise ControlError("the runner is restarting; try again in a few seconds")
        if not Path(cwd).is_dir():
            raise ControlError("directory does not exist")
        route = await self._route(harness, api)
        if session_id is None and harness not in ("codex", "gemini", "antigravity", "mcode"):   # those name their sessions
            session_id = str(uuidlib.uuid4())
        driver = await self._make(harness, cwd=cwd, session_id=session_id, route=route, model=model, effort=effort, mode=mode)
        binding = None
        if harness == "dsh":
            try:
                binding = self._current_dsh_binding(route, driver.model)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
        if seed and isinstance(driver, DshDriver):
            if not await driver.seed_history(seed):
                raise ControlError("DSH session import unavailable")
        try:
            await driver.start()
        except JsonRpcError as exc:                 # the harness refused (not signed in, ...): say why
            raise ControlError(f"{HARNESSES[harness].name}: {exc.message}") from None
        sid = str(driver.session_id)
        now = time.time()
        rec = {"id": sid, "harness": harness, "cwd": cwd, "createdAt": now, "updatedAt": now, "promptCount": 0,
               "model": driver.model, "effort": driver.effort, "mode": driver.mode, "api": route}
        if binding is not None:
            rec["dshProviderBinding"] = binding
        self.records[sid] = rec
        self.drivers[sid] = driver
        self._active[sid] = now
        self._save()
        log.info("started %s session %s in %s", harness, sid[:8], cwd)
        return driver

    async def ensure(self, session_id: str, *, allow_provider_change: bool = False) -> Driver:
        lock = self._locks.setdefault(session_id, asyncio.Lock())
        async with lock:
            if not allow_provider_change:
                issue = self._provider_config_issue(session_id)
                if issue:
                    raise ControlError(issue)
            driver = self.drivers.get(session_id)
            if driver is not None and driver.alive:
                return driver
            if self.hub.reload_ready.is_set():
                raise ControlError("the runner is restarting; try again in a few seconds")
            rec = self.records.get(session_id)
            if rec is None:
                raise ControlError("unknown session")
            if not Path(rec.get("cwd") or "").is_dir():
                raise ControlError("the session's working directory no longer exists")
            route = rec.get("api") or await self._route(rec["harness"], None)
            rec["api"] = route
            driver = await self._make(rec["harness"], cwd=rec["cwd"], session_id=session_id, route=route,
                                      model=rec.get("model"), effort=rec.get("effort"), mode=rec.get("mode"))
            # Seed cached user images before start() so harnesses whose replay omits attachments can restore them.
            cached_imgs = [
                ((it.get("text") or "").strip(), list(it.get("images") or []))
                for it in await asyncio.to_thread(self._cached_items, session_id)
                if it.get("kind") == "user" and it.get("images")
            ]
            if cached_imgs and hasattr(driver, "seed_user_images"):
                driver.seed_user_images(cached_imgs)
            # Refresh activity BEFORE registering the driver so the idle reaper cannot kill it mid-start().
            self._active[session_id] = time.time()
            self.drivers[session_id] = driver
            try:
                await driver.start()
            except JsonRpcError as exc:             # the harness refused: say why
                self.drivers.pop(session_id, None)
                self._active.pop(session_id, None)
                raise ControlError(f"{HARNESSES[rec['harness']].name}: {exc.message}") from None
            except Exception:
                self.drivers.pop(session_id, None)
                self._active.pop(session_id, None)
                raise
            self._active[session_id] = time.time()
            if rec["harness"] == "antigravity":
                # Warm the incremental transcript index off the event loop so huge logs never stall it.
                await asyncio.to_thread(self.hub.agy_subagents.sync, session_id)
            log.info("resumed %s session %s", rec["harness"], session_id[:8])
            await self.hub.broadcast_global({"ev": "session_live", "sessionId": session_id, "live": self.live_info(session_id)})
            return driver

    async def send(self, session_id: str, text: str, attachments: list[dict[str, Any]], message_uuid: str, *,
                   model: str | None = None, mode: str | None = None, effort: str | None = None) -> dict[str, Any]:
        """Send a message, starting the session if needed; `model`, `mode`, `effort`: chosen while it was not running.
        A universal slash command (UNIVERSAL_COMMANDS) is run the harness's own way instead."""
        stripped = text.strip()
        if stripped.startswith("/") and not attachments:
            name, _, args = stripped[1:].partition(" ")
            if name in UNIVERSAL_COMMANDS:
                await self.run_universal(session_id, name, args.strip(), message_uuid)
                return {"uuid": message_uuid, "held": False}
        rec = self.records[session_id]
        running = self.drivers.get(session_id)
        explicit_choice = False
        if running is None or not running.alive:
            for key, value in (("model", model), ("mode", mode), ("effort", effort)):
                if value:
                    if key in ("model", "effort"):
                        explicit_choice = True
                    rec[key] = value
        accepted_binding = None
        route = rec.get("api") or ""
        if explicit_choice and rec.get("harness") == "dsh" and managed_dsh_route(route) is not None:
            try:
                accepted_binding = self._current_dsh_binding(route, rec.get("model") or None)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
        driver = await self.ensure(session_id, allow_provider_change=explicit_choice)
        if accepted_binding is not None:
            rec["dshProviderBinding"] = accepted_binding
            rec["effort"] = driver.effort       # _make has already rejected effort unsupported by the selected model
            self._save()
        images = [{"path": a["path"], "mime": a.get("mime")} for a in attachments if str(a.get("mime") or "").startswith("image/")]
        files = [a["path"] for a in attachments if not str(a.get("mime") or "").startswith("image/")]
        if files:
            text = (text.rstrip() + "\n\n" if text.strip() else "") + "\n".join(f"附件：{p}" for p in files)
        rec = self.records[session_id]
        rec["promptCount"] = (rec.get("promptCount") or 0) + 1
        rec["firstPrompt"] = rec.get("firstPrompt") or text[:200]
        rec["lastPrompt"] = text[:200]
        memory = getattr(self.hub, "memory", None)
        text, revision = memory.prompt(driver, text) if memory else (text, None)
        pending_history = None
        if rec.get("pendingHandoff") and not stripped.startswith("/"):
            # The conversation moved here from another harness, put in front of the first message
            # (not of a slash command, which the harness would no longer take as one); a history too big
            # for one message goes first in parts of its own (handoff.split_message).
            pending_history = rec.pop("pendingHandoff")
            *parts, text = handoff.split_message(pending_history, text)
            try:
                for part in parts:
                    await driver.send(part, [], str(uuidlib.uuid4()))
            except Exception:
                rec["pendingHandoff"] = pending_history     # not delivered: the next message carries it again
                raise
        rec["updatedAt"] = time.time()
        self._active[session_id] = time.time()
        self._save()
        try:
            await driver.send(text, images, message_uuid)
            if revision:
                driver.memory_revision = revision
        except Exception:
            if pending_history is not None:
                rec["pendingHandoff"] = pending_history
                self._save()
            raise
        await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(session_id)], "removed": []})
        return {"uuid": message_uuid, "held": False}

    async def interrupt(self, session_id: str, *, cancel_queued: bool = False) -> dict[str, Any]:
        driver = self.drivers.get(session_id)
        if driver is None or not driver.alive:
            raise ControlError("session is not running here")
        if cancel_queued:
            try:
                await driver.interrupt(cancel_queued=True)  # type: ignore[call-arg]
            except TypeError:
                await driver.interrupt()
        else:
            await driver.interrupt()
        return {"interrupted": True}

    def answer(self, session_id: str, request_id: str, body: dict[str, Any]) -> bool:
        driver = self.drivers.get(session_id)
        if driver is None:
            return False
        pending = driver.permissions.get(request_id)
        if pending is None:
            return False
        allow = body.get("behavior") == "allow"
        scope = "session" if any(isinstance(p, dict) and p.get("type") == "session" for p in body.get("updatedPermissions") or ()) \
            or body.get("scope") == "session" else "once"
        answers: dict[str, Any] = {}
        updated = body.get("updatedInput") if isinstance(body.get("updatedInput"), dict) else {}
        if isinstance(updated.get("answers"), dict):
            # The web app answers AskUserQuestion by question text ("a, b"); drivers want ids and lists.
            q_by_text = {str(q.get("question")): q for q in (pending.entry.get("input") or {}).get("questions") or () if isinstance(q, dict)}
            for question, value in updated["answers"].items():
                q_obj = q_by_text.get(str(question)) or {}
                qid = q_obj.get("id") or question
                answers[qid] = _split_question_answers(str(value), q_obj.get("options") or ())
        self._active[session_id] = time.time()
        return driver.answer_permission(request_id, allow=allow, scope=scope, message=body.get("message"), answers=answers)

    async def fork(self, session_id: str) -> str:
        """A new session continuing from this one, which goes on as it was (HarnessSpec.fork says how)."""
        rec = self.records[session_id]
        spec = HARNESSES[rec["harness"]]
        if spec.fork != "native":
            return await self.hub.handoff(session_id, rec["harness"], fork=True)
        route = rec.get("api") or await self._route(rec["harness"], None)
        try:
            new_id = await fork_thread(self.bin(rec["harness"]) or spec.bin, rec["cwd"], await self._env(rec["harness"], route),
                                       session_id, route)
        except JsonRpcError as exc:
            raise ControlError(f"{spec.name}: {exc.message}") from None
        now = time.time()
        self.records[new_id] = {**{k: rec.get(k) for k in ("harness", "cwd", "api", "model", "effort", "mode", "customTitle",
                                                           "title", "firstPrompt", "lastPrompt", "promptCount", "handoffFrom")},
                                "id": new_id, "createdAt": now, "updatedAt": now, "forkedFrom": session_id}
        imported = self.cache_dir / f"{session_id}.imported.json"
        if imported.is_file():                         # the conversation it continued, shown first as before
            (self.cache_dir / f"{new_id}.imported.json").write_bytes(imported.read_bytes())
        self._save()
        await self.ensure(new_id)
        await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(new_id)], "removed": []})
        return new_id

    async def set_keep_alive(self, session_id: str, on: bool) -> None:
        """Keep the session's process running: not stopped when idle, started again when it ends."""
        rec = self.records[session_id]
        rec["keepAlive"] = on
        self._save()
        if on:
            await self.ensure(session_id)
        await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(session_id)], "removed": []})

    async def set_api(self, session_id: str, route: str, model: str | None = None) -> None:
        """Move a session to another route: its process restarts on it (when idle) and picks the history up."""
        rec = self.records[session_id]
        route = await self._route(rec["harness"], route)
        if route != rec.get("api") and not HARNESSES[rec["harness"]].driver.capabilities.api_switch:
            # Codex keeps each thread on the provider it started with.
            raise ControlError(f"a {HARNESSES[rec['harness']].name} session stays on the API it started with; start a new session")
        driver = self.drivers.get(session_id)
        if driver is not None and driver.alive and (driver.busy or driver.permissions or driver.tasks):
            raise ControlError("the session is working; switch when this turn is over")
        binding = None
        target_efforts = None
        if rec["harness"] == "dsh":
            if managed_dsh_route(route) is not None:
                version_issue = await dsh_version.issue(self.bin("dsh"))
                if version_issue:
                    raise ControlError(version_issue)
                try:
                    binding = self._current_dsh_binding(route, model)
                except DshProviderError as exc:
                    raise ControlError(str(exc)) from None
                reasoning_efforts = binding["model"].get("reasoningEfforts")
                target_efforts = list(reasoning_efforts or {}) if reasoning_efforts else []
            else:
                target_efforts = EFFORTS if routes.dsh_provider(route) == DSH_DEEPSEEK_PROVIDER else DSH_EFFORTS
        running = driver is not None and driver.alive
        if running:
            await self.stop(session_id)        # first: its last state report would bring the old model back
        settings_changed = route != rec.get("api") or model != rec.get("model")
        rec["api"] = route
        rec["model"] = model                   # None: the route's default model
        if (settings_changed and target_efforts is not None and rec.get("effort") is not None
                and rec["effort"] not in target_efforts):
            rec["effort"] = None               # preserve effort whenever the selected target can use it
        if rec["harness"] == "dsh":
            if binding is not None:              # a route/model selection adopts the provider's current configuration
                rec["dshProviderBinding"] = binding
            else:
                rec.pop("dshProviderBinding", None)
        self._save()
        if running:
            await self.ensure(session_id)
        await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(session_id)], "removed": []})
        await self.hub.broadcast_session(session_id, {"ev": "state", "state": self.state(session_id)})

    async def set(self, session_id: str, what: str, value: Any) -> Driver:
        rec = self.records[session_id]
        managed_model = (what == "model" and rec.get("harness") == "dsh"
                         and managed_dsh_route(rec.get("api") or "") is not None)
        driver = await self.ensure(session_id)
        next_binding: dict[str, Any] | None = None
        target_efforts = None
        if managed_model:
            route = rec.get("api") or ""
            # A managed model may have been added since the driver's patch was
            # written.  Validate it and rewrite the session's patch before
            # DshDriver.set_model() restarts (or defers a restart while busy).
            target = value if value is not None else driver.default_model
            try:
                next_binding = self._current_dsh_binding(route, target)
            except DshProviderError as exc:
                raise ControlError(str(exc)) from None
            reasoning_efforts = next_binding["model"].get("reasoningEfforts")
            target_efforts = list(reasoning_efforts or {}) if reasoning_efforts else []
            await self._patch("dsh", session_id, route)
        elif what == "effort" and rec.get("harness") == "dsh" and managed_dsh_route(rec.get("api") or "") is not None:
            version_issue = await dsh_version.issue(self.bin("dsh"))
            if version_issue:
                raise ControlError(version_issue)
        if what == "model":
            if managed_model:
                await driver.set_model(value, supported_efforts=target_efforts)
            else:
                await driver.set_model(value)
        elif what == "effort":
            await driver.set_effort(value)
        elif what == "mode":
            await driver.set_mode(value)
        rec.update(model=driver.model, effort=driver.effort, mode=driver.mode)
        if managed_model and next_binding is not None:
            previous = rec.get("dshProviderBinding")
            if isinstance(previous, dict) and previous.get("version") == next_binding.get("version"):
                rec["dshProviderBinding"] = next_binding
        self._save()
        return driver

    async def rename(self, session_id: str, title: str) -> None:
        self.records[session_id]["customTitle"] = title
        self._save()
        await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(session_id)], "removed": []})

    async def stop(self, session_id: str, by_user: bool = False) -> bool:
        """`by_user`: stopping it by hand also ends "keep running" (it would come straight back)."""
        if by_user:
            await self.hub.auto_resume.taken_over(session_id)
        if by_user and self.records.get(session_id, {}).get("keepAlive"):
            self.records[session_id]["keepAlive"] = False
            self._save()
        # Do not start a replacement while the outgoing driver's final save is pending.
        async with self._locks.setdefault(session_id, asyncio.Lock()):
            driver = self.drivers.get(session_id)
            if driver is None or not driver.alive:
                return False
            self._stopping.add(session_id)
            try:
                await driver.stop()
            finally:
                self._stopping.discard(session_id)
                self._active.pop(session_id, None)
                await self._snapshots.flush(session_id, driver.items.items)
            await self.hub.broadcast_global({"ev": "session_live", "sessionId": session_id, "live": None})
            return True

    async def discard(self, session_id: str) -> None:
        """Stop and remove a half-created or unused handoff session."""
        driver = self.drivers.get(session_id)
        rec = self.records.get(session_id)
        with contextlib.suppress(Exception):
            await self.stop(session_id)
        await self._snapshots.drain(session_id)
        self.drivers.pop(session_id, None)
        self._active.pop(session_id, None)
        if self.records.pop(session_id, None) is not None:
            self._save()
        for suffix in (".json", ".imported.json", ".dsh-patch.yml"):
            with contextlib.suppress(OSError):
                (self.cache_dir / f"{session_id}{suffix}").unlink(missing_ok=True)
        if rec and rec.get("harness") == "dsh" and rec.get("firstPrompt") is None and not rec.get("hadCommand"):
            dsh_driver = driver if isinstance(driver, DshDriver) else DshDriver(
                cwd=rec.get("cwd") or "/", sink=_nowhere, session_id=session_id,
            )
            log_file = dsh_driver.log_path()
            if log_file is not None and log_file.parent.name == session_id:
                shutil.rmtree(log_file.parent, ignore_errors=True)

    def is_working(self, session_id: str, *, include_crons: bool = True) -> bool | None:
        """Whether a hosted non-Claude session is busy (turn, queue, prompt, tasks, or Antigravity background work); None if not running."""
        driver = self.drivers.get(session_id)
        if driver is None or not driver.alive:
            return None
        has_tasks = bool(driver.tasks) if include_crons else any(not t.get("cron") for t in driver.tasks.values())
        if driver.busy or driver.permissions or has_tasks or driver.has_pending_queue():
            return True
        if driver.harness == "antigravity" and self.hub.agy_subagents.has_active_work(
            session_id, parent_alive=True, started_at=driver.started_at, include_crons=include_crons
        ):
            return True
        return False

    def working_ids(self, *, include_crons: bool = True) -> list[str]:
        return [sid for sid in list(self.drivers) if self.is_working(sid, include_crons=include_crons)]

    def working(self, *, include_crons: bool = True) -> bool:
        return bool(self.working_ids(include_crons=include_crons))

    async def close(self) -> None:
        active = {sid: d for sid, d in self.drivers.items() if d.alive}
        await asyncio.gather(*(d.stop() for d in active.values()), return_exceptions=True)
        for sid, driver in list(self.drivers.items()):
            if sid in active or self._snapshots.pending(sid):
                await self._snapshots.flush(sid, driver.items.items)

    async def loop(self) -> None:
        """Stop drivers idle for the runner's idle timeout (like Claude Code processes); start the ones kept running."""
        failures: dict[str, tuple[float, int]] = {}
        agy_seen: dict[str, tuple[int, tuple[str, ...]]] = {}
        agy_sched_seen: dict[str, tuple[str, ...]] = {}
        agy_tasks_seen: dict[str, tuple[str, ...]] = {}
        ticks = 0
        while True:
            await asyncio.sleep(3.0)
            ticks += 1
            try:
                await self._tick(ticks, failures, agy_seen, agy_sched_seen, agy_tasks_seen)
            except Exception:  # noqa: BLE001 - one bad session must not end idle reaping and keep-alive for good
                log.exception("harness loop tick failed")

    async def _check_zombie_driver(self, sid: str, driver: Driver, now_mono: float) -> bool:
        """Detect and recover a non-Claude driver wedged mid-turn with zero output and zero active child commands."""
        if (
            not driver.alive
            or not driver.ready
            or not driver.busy
            or driver.permissions
            or driver.tasks
            or self.hub.has_working_subagent(sid)
            or self.hub.closing
            or self.hub.reload_ready.is_set()
        ):
            return False
        timeout = float(getattr(self.hub, "zombie_timeout", 1200.0))
        silent = now_mono - driver.last_event_at
        if silent < timeout:
            return False
        if driver.harness == "antigravity" and self.hub.agy_subagents.has_active_work(
            sid, parent_alive=True, started_at=driver.started_at, include_crons=False
        ):
            return False
        if active_child_commands(driver.pid) > 0:
            return False
        reason = f"{driver.harness} 进程连续 {max(1, int(silent // 60))} 分钟无输出且无活动子进程（疑似连接或请求卡死）"
        log.warning("zombie turn detected for %s session %s (silent %.0fs); restarting", driver.harness, sid[:8], silent)
        await self.hub.broadcast_session(
            sid,
            {"ev": "notice", "level": "warning", "text": f"{reason}，正在终止并自动恢复"},
        )
        await self.stop(sid)
        await self.hub.auto_resume.on_exit(sid, during_turn=True, requested=False, reason=reason)
        if not self.hub.auto_resume.is_recovering(sid):
            self.hub.subagent_watcher.on_exit(sid, {"duringTurn": True, "requested": False, "code": None})
        return True

    async def _tick(self, ticks: int, failures: dict[str, tuple[float, int]],
                    agy_seen: dict[str, tuple[int, tuple[str, ...]]], agy_sched_seen: dict[str, tuple[str, ...]],
                    agy_tasks_seen: dict[str, tuple[str, ...]] | None = None) -> None:
        # Watch alive Antigravity sessions for built-in invoke_subagent starts/completions so the sidebar updates live.
        for sid, driver in list(self.drivers.items()):
            if not driver.alive or driver.harness != "antigravity":
                agy_seen.pop(sid, None)
                if agy_sched_seen.pop(sid, None):
                    await self.hub.broadcast_global({"ev": "schedules"})
                if agy_tasks_seen is not None:
                    agy_tasks_seen.pop(sid, None)
                continue
            entries = await asyncio.to_thread(self.hub.agy_subagents.list, sid, parent_alive=True)
            sig = (len(entries), tuple(a["agentId"] for a in entries if a["running"]))
            if agy_seen.get(sid) != sig:
                agy_seen[sid] = sig
                await self.hub.broadcast_global({"ev": "session_live", "sessionId": sid, "live": self.live_info(sid)})
                await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(sid)], "removed": []})
            scheds = await asyncio.to_thread(self.hub.agy_subagents.active_schedules, sid, parent_alive=True, started_at=driver.started_at)
            sched_sig = tuple(s["id"] for s in scheds)
            if agy_sched_seen.get(sid, ()) != sched_sig:
                agy_sched_seen[sid] = sched_sig
                await self.hub.broadcast_global({"ev": "schedules"})
            if agy_tasks_seen is not None:
                bg_tasks = await asyncio.to_thread(
                    self.hub.agy_subagents.active_tasks, sid, parent_alive=True, started_at=driver.started_at
                )
                task_sig = tuple(t["id"] for t in bg_tasks)
                if agy_tasks_seen.get(sid, ()) != task_sig:
                    agy_tasks_seen[sid] = task_sig
                    await self.hub.broadcast_session(sid, {"ev": "state", "state": self.state(sid)})
        if ticks % max(1, int(REAP_INTERVAL // 3)) != 0:
            return
        now = time.time()
        now_mono = time.monotonic()
        for sid, driver in list(self.drivers.items()):
            rec = self.records.get(sid) or {}
            lock = self._locks.get(sid)
            if not driver.alive or not driver.ready or (lock is not None and lock.locked()):
                continue
            if self.is_working(sid) or self.hub.has_working_subagent(sid):
                try:
                    if await self._check_zombie_driver(sid, driver, now_mono):
                        continue
                except Exception:  # noqa: BLE001
                    log.exception("zombie check failed for %s session %s", driver.harness, sid)
                # Refresh activity while built-in tasks/subagents or Riesz subagents run, so the idle
                # timer starts after they finish rather than killing the parent the instant they end.
                self._active[sid] = now
                continue
            if rec.get("keepAlive"):
                continue
            last_active = max(self._active.get(sid, 0.0), getattr(driver, "started_at", 0.0) or 0.0)
            if last_active and now - last_active > self.cfg.idle_timeout:
                log.info("stopping idle %s session %s", driver.harness, sid[:8])
                with contextlib.suppress(Exception):
                    await self.stop(sid)
        if self.hub.reload_ready.is_set():
            return
        for sid, rec in list(self.records.items()):
            driver = self.drivers.get(sid)
            if not rec.get("keepAlive") or rec.get("handedOffTo") or (driver is not None and driver.alive):
                continue
            last, count = failures.get(sid, (0.0, 0))
            if now - last < min(60 * 2 ** count, 1800):
                continue                            # it keeps failing: back off
            try:
                await self.ensure(sid)
                failures.pop(sid, None)
                log.info("keep-alive: started %s session %s", rec["harness"], sid[:8])
            except Exception as exc:  # noqa: BLE001
                failures[sid] = (now, count + 1)
                log.info("keep-alive: could not start %s: %s", sid[:8], exc)

    # ---- what drivers report ------------------------------------------------------------

    async def _sink(self, driver: Driver, event: dict[str, Any]) -> None:
        sid = driver.session_id
        if not sid:
            return
        ev = event.get("ev")
        rec = self.records.get(sid)
        if rec is not None and isinstance(driver, CodexDriver):
            children_changed = False
            if ev == "codex_child_status":
                aid = event["id"]
                if aid not in rec.get("codexAgents", {}) or (aid in driver.active_agents) == event["active"]:
                    return
                if event["active"]:
                    driver.active_agents.add(aid)
                else:
                    driver.active_agents.discard(aid)
                children_changed = True
            elif ev in ("items", "reset"):
                active = driver.active_agents if ev == "items" else None
                children_changed = codex_subagents.observe(rec, event.get("items") or [], active)
            if children_changed:
                self._save()
                await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(sid)], "removed": []})
                await self.hub.broadcast_global({"ev": "session_live", "sessionId": sid, "live": self.live_info(sid)})
        if ev == "codex_child_status":
            return
        if ev in ("items", "reset"):
            if rec is not None:
                self._snapshots.schedule(sid, driver.items.items)
            if rec is not None and (rec.get("handoffFrom") or (driver.harness == "antigravity" and ev == "reset")):
                raw_items = list(event.get("items") or [])
                shown = _shown(raw_items) if rec.get("handoffFrom") else raw_items
                if driver.harness == "antigravity" and ev == "reset":
                    shown = self.hub.agy_subagents.hydrate_user_images(sid, shown)
                event = {**event, "items": (self._imported(sid) + shown) if (ev == "reset" and rec.get("handoffFrom")) else shown}
        if ev == "rate_limit" and driver.harness == "codex" and getattr(driver, "api", None) in (None, "openai:subscription"):
            self.hub.limits.codex_update(event.get("info"))          # the ChatGPT plan's limits, for the doll
        if ev == "state":
            event = {"ev": "state", "state": self.state(sid) if rec else driver.snapshot()}
            if rec is not None:
                changed = False
                for key, value in (("model", driver.model), ("effort", driver.effort), ("mode", driver.mode)):
                    if value and rec.get(key) != value:
                        rec[key] = value
                        changed = True
                if driver.title and rec.get("title") != driver.title:
                    rec["title"] = driver.title
                    changed = True
                if changed:
                    self._save()
        if ev in ("result", "permission", "permission_resolved"):
            self._active[sid] = time.time()
        if ev == "result" and rec is not None:
            rec["updatedAt"] = time.time()
            if driver.model and driver.context and driver.context.get("window"):
                rec["observedWindow"] = {"model": driver.model, "api": rec.get("api"),
                                         "tokens": driver.context["window"]}
            if event.get("result"):
                rec["lastResult"] = event["result"]
            self._save()
            await self.hub.auto_resume.on_result(sid, event.get("result") or {})
            self.hub.subagent_watcher.on_result(sid, event)
        if ev == "exit" and rec is not None:
            had_agy_work = (
                driver.harness == "antigravity"
                and self.hub.agy_subagents.has_active_work(
                    sid, parent_alive=True, started_at=driver.started_at, include_crons=False
                )
            )
            had_work = bool(event.get("hadWork") or had_agy_work)
            await self.hub.auto_resume.on_exit(
                sid,
                during_turn=bool(event.get("duringTurn")),
                requested=sid in self._stopping,
                had_work=had_work,
                code=event.get("code"),
            )
            self.hub.subagent_watcher.on_exit(sid, {**event, "hadWork": had_work, "requested": sid in self._stopping})
        if rec is not None and ev in ("permission", "result", "exit"):
            await self._attention(sid, event)
        if ev not in ("permission", "permission_resolved", "rate_limit"):
            await self.hub.broadcast_session(sid, event)
        if ev in ("state", "exit") and rec is not None:
            await self.hub.broadcast_global({"ev": "session_live", "sessionId": sid, "live": self.live_info(sid)})
        if ev in ("result", "exit") and rec is not None:
            await self.hub.broadcast_global({"ev": "sessions", "sessions": [self.summary(sid)], "removed": []})

    async def _attention(self, sid: str, event: dict[str, Any]) -> None:
        ev = event.get("ev")
        if ev == "permission":
            kind, detail = describe_request(event.get("request") or {})
            await self.hub._attention(sid, kind, detail=detail)
        elif ev == "result":
            result = event.get("result") or {}
            seconds = (result.get("durationMs") or 0) / 1000
            if seconds >= LONG_TURN_SECONDS:
                await self.hub._attention(sid, "done", seconds=round(seconds), isError=bool(result.get("isError")),
                                          detail=" ".join(str(event.get("text") or "").split())[:160])
        elif ev == "exit" and event.get("code") not in (0, None) and sid not in self._stopping:
            await self.hub._attention(sid, "exited", code=event.get("code"))


def _shown(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Items as the web app shows them: history put in front of a message for a handoff is left out, and so
    are the parts of a history sent in several messages, with the agent's short replies to them (「收到」)."""
    from .handoff import PREFACE_START, strip_history
    out = []
    after_part = False
    for it in items:
        if it.get("kind") == "user":
            after_part = False
            if str(it.get("text") or "").lstrip().startswith(PREFACE_START):
                text = strip_history(it["text"])
                if not text:
                    after_part = True
                    continue
                it = {**it, "text": text}
        elif after_part and it.get("kind") == "assistant" and _short_reply(it):
            continue
        out.append(it)
    return out


def _short_reply(item: dict[str, Any]) -> bool:
    """A reply with nothing but a few words (no tool calls): the 「收到」 to a part of the history."""
    blocks = item.get("blocks") or []
    if any(b.get("type") == "tool" for b in blocks):
        return False
    return sum(len(b.get("text") or "") for b in blocks if b.get("type") == "text") < 200


def _split_question_answers(value: str, options: Any) -> list[str]:
    """Split PermissionCard's `, `-joined AskUserQuestion value without breaking option labels containing `, `."""
    rest = value.strip()
    if not rest:
        return []
    labels = sorted(
        {str(o.get("label")) for o in (options or ()) if isinstance(o, dict) and o.get("label")},
        key=len, reverse=True,
    )
    out: list[str] = []
    while rest:
        matched = next((lbl for lbl in labels if rest == lbl or rest.startswith(lbl + ", ")), None)
        if matched is not None:
            out.append(matched)
            rest = rest[len(matched) + 2:].strip() if len(rest) > len(matched) else ""
            continue
        # If none of the remaining text starts with a known option, keep it intact unless a later segment matches one.
        idx = rest.find(", ")
        if idx == -1 or not any((", " + lbl) in rest for lbl in labels):
            if rest:
                out.append(rest)
            break
        piece = rest[:idx].strip()
        if piece:
            out.append(piece)
        rest = rest[idx + 2:].strip()
    return out


async def _nowhere(driver: Driver, event: dict[str, Any]) -> None:
    return None
