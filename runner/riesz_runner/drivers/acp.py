"""A driver for harnesses that speak the Agent Client Protocol (ACP) over stdio, such as `gemini --acp`.

ACP (agentclientprotocol.com) is JSON-RPC 2.0: the client sends `initialize`,
`session/new` or `session/load`, then `session/prompt` per message (answered
when the turn ends, with a stopReason) and `session/cancel` to interrupt. The
agent streams `session/update` notifications (message and thought chunks, tool
calls and their updates, plans, usage) and asks `session/request_permission`.

This client advertises no file system or terminal capability, so the agent uses
its own. A message sent while a turn runs waits here for the next turn: an ACP
agent takes one prompt at a time.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import os
import time
import uuid as uuidlib
from pathlib import Path
from typing import Any

from .base import BYPASS, Capabilities, Driver, Mode, ToolServer, most_permissive, assistant_item, command, interrupted_item, notice_item, tool_block, tool_result, user_item
from .jsonrpc import JsonRpcError, JsonRpcPeer, PeerClosed
from ..auto_resume import failure_from_text
from ..compaction import threshold

log = logging.getLogger(__name__)

PROTOCOL_VERSION = 1

# ACP tool kinds → the tool names the web app knows.
KIND_TOOLS = {"execute": "Bash", "read": "Read", "edit": "Edit", "search": "Grep", "fetch": "WebFetch", "think": "Think",
              "delete": "Delete", "move": "Move"}
PLAN_STATUS = {"pending": "pending", "in_progress": "in_progress", "completed": "completed"}


def _text(block: Any) -> str:
    if isinstance(block, dict):
        if block.get("type") == "text":
            return str(block.get("text") or "")
        if block.get("type") == "resource_link":
            return str(block.get("uri") or "")
        if block.get("type") == "resource":
            return str((block.get("resource") or {}).get("text") or "")
    return ""


def _normalize_questions(raw_questions: Any) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for q in raw_questions or ():
        if not isinstance(q, dict):
            continue
        opts = []
        for o in q.get("options") or ():
            if isinstance(o, str):
                opts.append({"label": o})
            elif isinstance(o, dict):
                opts.append({"label": str(o.get("label") or o.get("title") or o.get("const") or ""),
                             **({"description": o["description"]} if o.get("description") else {})})
        out.append({
            "question": str(q.get("question") or ""),
            "multiSelect": bool(q.get("is_multi_select") or q.get("multiSelect")),
            "options": opts,
        })
    return out


def _elicitation_fields(schema: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Convert an ACP form elicitation JSON Schema into (AskUserQuestion items, field descriptors)."""
    props = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
    # Pair `<k>_other` string fields with their parent option field `<k>` (Antigravity's ask_question shape).
    paired_other: set[str] = set()
    for key, prop in props.items():
        if not isinstance(prop, dict):
            continue
        other_key = f"{key}_other"
        other_prop = props.get(other_key)
        has_choices = bool(prop.get("oneOf") or prop.get("enum") or
                           (prop.get("type") == "array" and isinstance(prop.get("items"), dict) and
                            (prop["items"].get("anyOf") or prop["items"].get("enum"))))
        if has_choices and isinstance(other_prop, dict) and other_prop.get("type") == "string":
            paired_other.add(other_key)

    questions: list[dict[str, Any]] = []
    fields: list[dict[str, Any]] = []
    for key, prop in props.items():
        if key in paired_other or not isinstance(prop, dict):
            continue
        ptype = prop.get("type")
        title = str(prop.get("title") or prop.get("description") or key)
        other_key = f"{key}_other" if f"{key}_other" in paired_other else None
        options: list[dict[str, Any]] = []
        label_to_const: dict[str, Any] = {}
        multi = False
        if ptype == "array":
            multi = True
            items = prop.get("items") if isinstance(prop.get("items"), dict) else {}
            if isinstance(items.get("anyOf"), list):
                for item in items["anyOf"]:
                    if isinstance(item, dict):
                        label = str(item.get("title") or item.get("const") or "")
                        options.append({"label": label})
                        label_to_const[label] = item.get("const", label)
            elif isinstance(items.get("enum"), list):
                for val in items["enum"]:
                    label = str(val)
                    options.append({"label": label})
                    label_to_const[label] = val
        elif isinstance(prop.get("oneOf"), list):
            for item in prop["oneOf"]:
                if isinstance(item, dict):
                    label = str(item.get("title") or item.get("const") or "")
                    options.append({"label": label})
                    label_to_const[label] = item.get("const", label)
        elif isinstance(prop.get("enum"), list):
            for val in prop["enum"]:
                label = str(val)
                options.append({"label": label})
                label_to_const[label] = val
        elif ptype == "boolean":
            options = [{"label": "是"}, {"label": "否"}]
            label_to_const = {"是": True, "否": False, "true": True, "false": False}

        questions.append({"id": key, "question": title, "multiSelect": multi, "options": options})
        fields.append({"id": key, "question": title, "type": ptype, "multi": multi,
                       "otherKey": other_key, "labelToConst": label_to_const})
    return questions, fields


def _elicitation_content(fields: list[dict[str, Any]], answers: dict[str, Any]) -> dict[str, Any]:
    """Map AskUserQuestion answers back to ACP CreateElicitationResult.content."""
    content: dict[str, Any] = {}
    for field in fields:
        key = field["id"]
        given = answers.get(key)
        if given is None:
            given = answers.get(field["question"])
        picked = given if isinstance(given, list) else ([given] if given not in (None, "") else [])
        picked = [str(v) for v in picked if str(v).strip()]
        if not picked:
            continue
        label_map: dict[str, Any] = field["labelToConst"]
        other_key: str | None = field["otherKey"]
        if field["multi"]:
            selected: list[Any] = []
            customs: list[str] = []
            for item in picked:
                if item in label_map:
                    selected.append(label_map[item])
                else:
                    customs.append(item)
            if selected:
                content[key] = selected
            if customs:
                if other_key:
                    content[other_key] = ", ".join(customs)
                else:
                    content.setdefault(key, []).extend(customs)
        elif label_map:
            selected_val = None
            customs = []
            for item in picked:
                if item in label_map and selected_val is None:
                    selected_val = label_map[item]
                else:
                    customs.append(item)
            if selected_val is not None:
                content[key] = selected_val
            if customs:
                if other_key:
                    content[other_key] = ", ".join(customs)
                elif selected_val is None:
                    content[key] = ", ".join(customs)
        else:
            raw_text = ", ".join(picked)
            if field["type"] == "integer":
                try:
                    content[key] = int(raw_text)
                except ValueError:
                    content[key] = raw_text
            elif field["type"] == "number":
                try:
                    content[key] = float(raw_text)
                except ValueError:
                    content[key] = raw_text
            else:
                content[key] = raw_text
    return content


def _mcp_call(call_name: str, raw: dict[str, Any]) -> tuple[str, dict[str, Any]] | None:
    """An MCP tool call an agent reports through a generic tool of its own, as `mcp__<server>__<tool>` with the
    tool's own arguments. Antigravity (1.5.27) does this with `call_mcp_tool` {ServerName, ToolName, Arguments}
    and marks it `execute`, which would otherwise make it a shell command without its arguments."""
    server, tool = raw.get("ServerName"), raw.get("ToolName")
    if not (isinstance(server, str) and server and isinstance(tool, str) and tool):
        return None
    if call_name and call_name != "call_mcp_tool":
        return None
    args = raw.get("Arguments")
    if isinstance(args, str):           # its own transcript keeps them as a JSON string
        try:
            args = json.loads(args)
        except ValueError:
            args = {"Arguments": args}
    return f"mcp__{server}__{tool}", args if isinstance(args, dict) else {}


def tool_input(call: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """(tool name, input) for an ACP tool call, shaped like the web app's tool cards."""
    kind = call.get("kind") or "other"
    title = str(call.get("title") or "")
    call_name = str(call.get("name") or "")
    raw = call.get("rawInput") if isinstance(call.get("rawInput"), dict) else (
        call.get("args") if isinstance(call.get("args"), dict) else {})
    if call_name == "ask_question" or title == "Run ask_question":
        if isinstance(raw.get("questions"), list):
            return "AskUserQuestion", {"questions": _normalize_questions(raw["questions"])}
        return "AskUserQuestion", {"questions": []}
    mcp = _mcp_call(call_name, raw)
    if mcp is not None:
        return mcp
    locations = [loc.get("path") for loc in call.get("locations") or () if isinstance(loc, dict) and loc.get("path")]
    diffs = [c for c in call.get("content") or () if isinstance(c, dict) and c.get("type") == "diff"]
    if kind == "execute":
        return "Bash", {"command": raw.get("command") or title, "description": raw.get("description")}
    if kind == "edit" and diffs:
        d = diffs[0]
        if not d.get("oldText"):
            return "Write", {"file_path": d.get("path"), "content": d.get("newText") or ""}
        return "Edit", {"file_path": d.get("path"), "old_string": d.get("oldText") or "", "new_string": d.get("newText") or ""}
    if kind in ("read", "edit", "delete", "move") and locations:
        return KIND_TOOLS[kind], {"file_path": locations[0], "title": title, **raw}
    if kind == "search":
        return "Grep", {"pattern": raw.get("pattern") or title, **raw}
    if kind == "fetch":
        return "WebFetch", {"url": raw.get("url") or title, **raw}
    return title or call_name or KIND_TOOLS.get(kind, "Tool"), {**raw} if raw else ({"title": title} if title else {})


def tool_output(call: dict[str, Any]) -> str:
    parts = []
    for c in call.get("content") or ():
        if isinstance(c, dict) and c.get("type") == "content":
            parts.append(_text(c.get("content")))
    if not parts and call.get("rawOutput") is not None:
        raw = call["rawOutput"]
        parts.append(raw if isinstance(raw, str) else str(raw.get("output") or raw.get("result") or "") if isinstance(raw, dict) else str(raw))
    return "\n".join(p for p in parts if p)


class AcpDriver(Driver):
    """One session of an ACP agent. Subclasses give the command (`argv`) and their modes."""

    harness = "acp"
    capabilities = Capabilities(queue=True, approve_for_session=True, user_questions=True, model_switch="next-turn",
                                effort_switch="none")
    default_modes: list[Mode] = []
    # Work the agent starts by itself (a background task finished, its own timer fired) counts as a turn of
    # its own until its updates have stopped for this long.
    autonomous_quiet = 90.0
    # When a background `session/prompt` RPC is still open (Antigravity holds it open through the entire
    # reactive wake-up turn, including long thinking or large tool-call argument generation with no interim
    # ACP chunks), keep the autonomous turn alive up to this longer silence cap until the RPC finishes or settles.
    autonomous_bg_quiet = 600.0
    # Some ACP agents (e.g. Antigravity) keep `session/prompt` open while background tasks/timers/subagents
    # are still running, even after the foreground reply has finished and the agent is ready for new prompts.
    # When set, a quiet `usage_update` with open background tasks settles the foreground turn after this delay.
    background_prompt_settle: float | None = None
    # Whether sending a new `session/prompt` while a turn is running steers that turn mid-flight (the agent
    # yields the previous prompt RPC and injects the new message after the current tool call) rather than
    # aborting it. True for Antigravity (`agy acp`); False for Gemini CLI (which aborts the active prompt).
    supports_steer: bool = False

    def __init__(self, *, argv: list[str] | None = None, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.argv = argv or []
        self.peer: JsonRpcPeer | None = None
        self.agent: dict[str, Any] = {}
        self._modes: list[Mode] = list(self.default_modes)
        self._models: list[dict[str, Any]] = []
        self._queue: list[tuple[str, list[dict[str, Any]], str]] = []
        self._turn = 0
        self._current: str | None = None        # key of the assistant item being written
        self._loading = False                    # history is being replayed by session/load
        self._prompt_task: asyncio.Task[Any] | None = None
        self._prompt_tasks: set[asyncio.Task[Any]] = set()
        self._active_turn_token: object | None = None
        self._fg_settle_event: asyncio.Event | None = None
        self._settle_handle: asyncio.TimerHandle | None = None
        self._bg_prompts: set[asyncio.Task[Any]] = set()
        self._kinds: dict[str, str] = {}          # tool call id -> its ACP kind (updates may leave it out)
        self._commands: list[dict[str, Any]] = []   # the agent's own slash commands (available_commands_update)
        self._open: dict[str, float] = {}           # tool calls started and not finished: id -> when
        self._last_update = 0.0                     # when the last session/update came (monotonic)
        self._autonomous = False                    # working on its own, without a prompt of ours
        self._autonomous_cancel: asyncio.Event | None = None
        self._autonomous_done: asyncio.Event | None = None
        self._elicitation_answers: dict[str, dict[str, str]] = {}  # toolCallId -> {question: formatted answer}
        self._permission_calls: dict[str, dict[str, Any]] = {}     # toolCallId from request_permission awaiting a real tool_call
        self._seeded_user_images: list[tuple[str, list[dict[str, Any]]]] = []

    def seed_user_images(self, entries: list[tuple[str, list[dict[str, Any]]]]) -> None:
        """Remember previously cached `(user_text, images)` so `session/load` replay keeps attachments."""
        self._seeded_user_images = list(entries)

    def _restore_seeded_user_images(self) -> None:
        if not self._seeded_user_images:
            return
        cursor = 0
        for it in self.items.items:
            if it.get("kind") != "user" or it.get("images"):
                continue
            want = (it.get("text") or "").strip()
            for k in range(cursor, len(self._seeded_user_images)):
                cached_text, cached_imgs = self._seeded_user_images[k]
                if cached_text == want:
                    it["images"] = [dict(img) for img in cached_imgs]
                    cursor = k + 1
                    break

    @property
    def pid(self) -> int | None:
        return self.peer.pid if self.peer else None

    def modes(self) -> list[Mode]:
        """The agent's modes, and Riesz Manager's BYPASS when none of them approves everything."""
        return self._modes if any(m.tier == "full" for m in self._modes) else [*self._modes, BYPASS]

    def _native(self, mode: str | None) -> str | None:
        """The agent's own mode for `mode`: BYPASS runs on the agent's most permissive one."""
        if mode == BYPASS.id:
            base = most_permissive(self._modes)
            return base.id if base else None
        return mode

    def _env(self) -> dict[str, str]:
        env = dict(self.env if self.env is not None else os.environ)
        env.pop("RUNNER_TOKEN", None)
        return env

    def mount_tools(self, server: ToolServer) -> list[dict[str, Any]]:
        """The ACP mcpServers entry (a stdio server) for session/new and session/load."""
        return [{"name": server.name, **server.stdio(), "env": []}]

    def _mcp_servers(self) -> list[dict[str, Any]]:
        return [entry for server in self.all_tools for entry in self.mount_tools(server)]

    # ---- lifecycle --------------------------------------------------------------------

    async def start(self) -> None:
        self.peer = JsonRpcPeer(self.argv, cwd=self.cwd, env=self._env(), version=True,
                                on_notification=self._notification, on_request=self._request, on_exit=self._exited)
        await self.peer.start()
        self.alive = True
        self.started_at = time.time()
        try:
            init = await self.peer.request("initialize", {"protocolVersion": PROTOCOL_VERSION,
                                                          "clientCapabilities": {"elicitation": {"form": {}}},
                                                          "clientInfo": {"name": "riesz-manager", "version": "1"}}, timeout=120)
            self.agent = init or {}
            if self.session_id and (self.agent.get("agentCapabilities") or {}).get("loadSession"):
                self._loading = True
                self.items.clear()
                try:
                    res = await self.peer.request("session/load", {"sessionId": self.session_id, "cwd": self.cwd, "mcpServers": self._mcp_servers()},
                                                  timeout=180)
                    # Antigravity answers before it has sent all of the history: the rest would land after the
                    # next message. The replay is over once the updates stop.
                    await self._settle()
                finally:
                    self._loading = False
                self._close_current()
                self._restore_seeded_user_images()
                await self.reset()
            else:
                try:
                    res = await self.peer.request("session/new", {"cwd": self.cwd, "mcpServers": self._mcp_servers()}, timeout=180)
                except JsonRpcError as exc:
                    if not await self.authenticate(exc):
                        raise
                    res = await self.peer.request("session/new", {"cwd": self.cwd, "mcpServers": self._mcp_servers()}, timeout=180)
                self.session_id = res.get("sessionId") or self.session_id
            await self._adopt(res or {})
        except Exception:
            await self.stop()
            raise
        self.ready = True
        await self.emit_state()

    async def _adopt(self, res: dict[str, Any]) -> None:
        """Modes and models from session/new or session/load; then the ones this session should use."""
        modes = res.get("modes") or {}
        if modes.get("availableModes"):
            self._modes = [Mode(m.get("id"), self.mode_name(m), self.mode_tier(m), self.mode_description(m))
                           for m in modes["availableModes"]]
        models = res.get("models") or {}
        if models.get("availableModels"):
            self._models = [{"value": m.get("modelId"), "displayName": m.get("name") or m.get("modelId"),
                             "description": m.get("description") or ""} for m in models["availableModels"]]
        current_mode, current_model = modes.get("currentModeId"), models.get("currentModelId")
        wanted = self._native(self.mode)
        if wanted and wanted != current_mode and any(m.id == wanted for m in self._modes):
            with contextlib.suppress(JsonRpcError):
                await self.peer.request("session/set_mode", {"sessionId": self.session_id, "modeId": wanted}, timeout=30)
                current_mode = wanted
        if self.mode == BYPASS.id and current_mode == wanted:
            current_mode = BYPASS.id
        if self.model and self.model != current_model:
            with contextlib.suppress(JsonRpcError):
                await self.peer.request("session/set_model", {"sessionId": self.session_id, "modelId": self.model}, timeout=30)
                current_model = self.model
        self.mode = current_mode or self.mode
        self.model = current_model or self.model

    def mode_name(self, mode: dict[str, Any]) -> str:
        return str(mode.get("name") or mode.get("id"))

    def mode_description(self, mode: dict[str, Any]) -> str:
        return str(mode.get("description") or "")

    def mode_tier(self, mode: dict[str, Any]) -> str:
        """The tier (modes.py) of a mode the agent reported; its known modes first, then a guess from the id."""
        known = {m.id: m.tier for m in self.default_modes}
        mode_id = str(mode.get("id") or "")
        if mode_id in known:
            return known[mode_id]
        lowered = mode_id.lower()
        for words, tier in ((("plan", "read"), "readonly"), (("yolo", "bypass", "full", "danger"), "full"),
                            (("edit",), "edits"), (("auto",), "auto")):
            if any(w in lowered for w in words):
                return tier
        return "ask"

    async def authenticate(self, error: JsonRpcError) -> bool:
        """session/new was refused: sign in (`authenticate`) if this agent knows how, then it is tried once more."""
        return False

    async def stop(self) -> None:
        self._cancel_settle()
        self.cancel_permissions()
        for task in list(self._bg_prompts):
            task.cancel()
        self._bg_prompts.clear()
        if self.peer is not None:
            await self.peer.stop()

    async def _exited(self, code: int | None) -> None:
        self._cancel_settle()
        self._fg_settle_event = None
        self._active_turn_token = None
        for task in list(self._prompt_tasks):
            task.cancel()
        self._prompt_tasks.clear()
        for task in list(self._bg_prompts):
            task.cancel()
        self._bg_prompts.clear()
        self.alive = False
        self.ready = False
        self.exit_code = code
        had_work = bool(self._queue or self.tasks)
        self._open.clear()
        self._permission_calls.clear()
        self.tasks.clear()                              # background calls end with the process
        self._autonomous = False
        if self._autonomous_done is not None:
            self._autonomous_done.set()
        during_turn = self.busy
        if self.busy:
            self.mark_unfinished_tools("exited")
            self.busy = False
        self.cancel_permissions()
        await self.flush()
        await self.emit({"ev": "exit", "code": code, "stderr": list(self.peer.stderr_tail)[-15:] if self.peer else [],
                         "duringTurn": during_turn, "hadWork": had_work})
        await self.emit_state()

    def snapshot(self) -> dict[str, Any]:
        snap = super().snapshot()
        snap["queue"] = [{"uuid": uid, "preview": text[:300], "state": "queued", "ts": None} for text, _, uid in self._queue]
        return snap

    # ---- what the user does -------------------------------------------------------------

    def _prompt(self, text: str, images: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
        blocks: list[dict[str, Any]] = []
        if text:
            blocks.append({"type": "text", "text": text})
        for im in images or ():
            data = Path(im["path"]).read_bytes()
            blocks.append({"type": "image", "data": base64.b64encode(data).decode(), "mimeType": im.get("mime") or "image/png"})
        return blocks

    async def send(self, text: str, images: list[dict[str, Any]] | None = None, uuid: str | None = None) -> None:
        assert self.peer is not None
        uuid = uuid or str(uuidlib.uuid4())
        if self.busy:
            if self.supports_steer and not self.permissions:
                self._start_turn(text, images or [], uuid, steer=True)
                return
            self._queue.append((text, images or [], uuid))
            await self.emit_state()
            return
        self._start_turn(text, images or [], uuid)

    def _cancel_settle(self) -> None:
        if self._settle_handle is not None:
            self._settle_handle.cancel()
            self._settle_handle = None

    def _schedule_settle(self) -> None:
        delay = self.background_prompt_settle
        if delay is None or self._loading or not self.alive or self.permissions:
            return
        if self._autonomous and self._autonomous_done is not None:
            target_ev = self._autonomous_done
            check = lambda: self._autonomous and not self.permissions
        elif self._fg_settle_event is not None and self.busy and (self._open or self.tasks):
            target_ev = self._fg_settle_event
            check = lambda: self.busy and not self._autonomous and not self.permissions and bool(self._open or self.tasks)
        else:
            return
        self._cancel_settle()

        def _fire() -> None:
            self._settle_handle = None
            if check():
                target_ev.set()

        self._settle_handle = asyncio.get_running_loop().call_later(delay, _fire)

    def _track_bg_prompt(self, rpc_task: asyncio.Task[Any]) -> None:
        """Keep a reference to a `session/prompt` RPC still held open by the agent's background tasks."""
        self._bg_prompts.add(rpc_task)

        def _done(t: asyncio.Task[Any]) -> None:
            self._bg_prompts.discard(t)
            if t.cancelled():
                return
            exc = t.exception()
            if exc is not None and not isinstance(exc, PeerClosed):
                log.debug("%s %s background prompt ended with %s", self.harness, (self.session_id or "")[:8], exc)
            if not self._bg_prompts and self._autonomous and self._autonomous_done is not None and not self.permissions:
                self._autonomous_done.set()

        rpc_task.add_done_callback(_done)

    def _start_turn(self, text: str, images: list[dict[str, Any]], uuid: str, *, steer: bool = False) -> None:
        prev_token = self._active_turn_token if steer else None
        token = object()
        self._active_turn_token = token
        if self._autonomous:
            self._autonomous = False
            if self._autonomous_done is not None:
                self._autonomous_done.set()
            self._autonomous_done = None
            self._autonomous_cancel = None
        self._turn += 1
        self._cancel_settle()
        shown_images = [{"ref": f"file:{im['path']}", "mediaType": im.get("mime") or "image/png"}
                        for im in images if im.get("path")]
        self.items.put(user_item(f"a:u:{uuid}", text, uuid=uuid, images=shown_images, origin="user"))
        self._current = None
        self.turn_started()
        settle_ev = asyncio.Event()
        self._fg_settle_event = settle_ev
        steer_entry = (text, images, uuid) if steer else None
        task = asyncio.get_running_loop().create_task(
            self._run_prompt(self._prompt(text, images), settle_ev, token, prev_token=prev_token, steer_entry=steer_entry)
        )
        self._prompt_task = task
        self._prompt_tasks.add(task)
        task.add_done_callback(self._prompt_tasks.discard)

    async def _run_prompt(
        self,
        prompt: list[dict[str, Any]],
        settle_ev: asyncio.Event,
        token: object,
        *,
        prev_token: object | None = None,
        steer_entry: tuple[str, list[dict[str, Any]], str] | None = None,
    ) -> None:
        await self.flush()
        await self.emit_state()
        stop_reason, error, fail = None, None, None
        loop = asyncio.get_running_loop()
        rpc_task = loop.create_task(
            self.peer.request("session/prompt", {"sessionId": self.session_id, "prompt": prompt}, timeout=None)
        )
        settle_wait = loop.create_task(settle_ev.wait())
        settled_to_bg = False
        try:
            done, _ = await asyncio.wait({rpc_task, settle_wait}, return_when=asyncio.FIRST_COMPLETED)
            if rpc_task in done:
                res = rpc_task.result()
                stop_reason = (res or {}).get("stopReason")
            else:
                if self._active_turn_token is not token:
                    return
                settled_to_bg = True
                stop_reason = "end_turn"
                self._track_bg_prompt(rpc_task)
        except JsonRpcError as exc:
            if (steer_entry is not None and prev_token is not None and self._active_turn_token is token
                    and "waiting for a permission or question answer" in exc.message.lower()):
                # A permission/question prompt arrived right as the user steered: restore the active turn
                # and queue the steered message so it runs once that turn settles.
                self._active_turn_token = prev_token
                if self.items.remove(f"a:u:{steer_entry[2]}"):
                    await self.reset()
                self._queue.append(steer_entry)
                await self.emit_state()
                return
            error = exc.message
            detail = exc.data if isinstance(exc.data, str) else json.dumps(exc.data, ensure_ascii=False) if exc.data else ""
            fail = failure_from_text(f"{exc.message} {detail}".strip())
        except PeerClosed:
            return                                      # _exited reports it
        finally:
            settle_wait.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await settle_wait
            if not settled_to_bg and not rpc_task.done():
                rpc_task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await rpc_task
            if self._fg_settle_event is settle_ev:
                self._fg_settle_event = None
            if self._active_turn_token is token:
                self._cancel_settle()
        if self._active_turn_token is not token:
            # Superseded by a newer steered prompt: the new turn owns busy/open/result lifecycle now.
            return
        self._active_turn_token = None
        self._close_current()
        self._prune_permission_calls()
        cancelled = stop_reason == "cancelled"
        if cancelled:
            self._open.clear()
            self.mark_unfinished_tools("interrupted")
            self.items.put(interrupted_item(f"a:t:{self._turn}:end"))
            result = self.turn_finished("interrupted", stop_reason="interrupted")
        elif error:
            self._open.clear()
            self.mark_unfinished_tools("error")
            self.items.put(notice_item(f"a:t:{self._turn}:end", f"{self.harness} 这一轮没有完成：{error}", level="error"))
            result = self.turn_finished("error", error=True, stop_reason="error", failure=fail)
        else:
            if stop_reason in ("max_tokens", "max_turn_requests", "refusal"):
                self.items.put(notice_item(f"a:t:{self._turn}:end", f"这一轮停止了：{stop_reason}", level="warning"))
            self._to_background()
            result = self.turn_finished("success", stop_reason=stop_reason)
        if settled_to_bg:
            log.debug("%s %s foreground turn settled while %d background task(s) continue",
                      self.harness, (self.session_id or "")[:8], len(self.tasks))
        await self.flush()
        await self.emit({"ev": "result", "result": result, "text": self.last_assistant_text()[:400]})
        if self._drain_queue():
            return
        await self.emit_state()

    def _discard_queue_on_interrupt(self) -> None:
        """Never launch queued turns right after a user interrupt: clear them and leave a visible notice."""
        if not self._queue:
            return
        dropped = list(self._queue)
        self._queue.clear()
        previews = [t.strip().splitlines()[0][:60] for t, _, _ in dropped if t.strip()]
        detail = f"（{'；'.join(previews[:3])}{'…' if len(previews) > 3 else ''}）" if previews else ""
        self.items.put(notice_item(
            f"a:t:{self._turn}:dropped",
            f"已中断，并取消了 {len(dropped)} 条尚未开始的排队消息{detail}",
            level="info",
        ))

    def _drain_queue(self) -> bool:
        """Start the next turn from queued messages, coalescing multiple pending messages into one turn."""
        if not self._queue:
            return False
        batch = list(self._queue)
        self._queue.clear()
        if len(batch) == 1:
            text, images, uuid = batch[0]
            self._start_turn(text, images, uuid)
            return True
        texts = [t.strip() for t, _, _ in batch if t.strip()]
        images = [im for _, imgs, _ in batch for im in imgs]
        combined = "\n\n---\n\n".join(texts)
        self._start_turn(combined, images, batch[-1][2])
        return True

    async def cancel_queued(self, message_uuid: str) -> bool:
        before = len(self._queue)
        self._queue = [entry for entry in self._queue if entry[2] != message_uuid]
        if len(self._queue) < before:
            await self.emit_state()
            return True
        return False

    def _begin_autonomous(self) -> None:
        """The agent works without a prompt of ours (Antigravity: a background call finished, its own timer
        fired): shown as working, and a reload waits, until its updates stop."""
        self._autonomous = True
        self._autonomous_cancel = asyncio.Event()
        self._autonomous_done = asyncio.Event()
        self._turn += 1
        self._close_current()
        self.turn_started()
        asyncio.get_running_loop().create_task(self._watch_autonomous())

    async def _watch_autonomous(self) -> None:
        await self.emit_state()
        cancel_ev = self._autonomous_cancel
        done_ev = self._autonomous_done
        interrupted = False
        while self._autonomous and self.alive:
            if cancel_ev is not None and cancel_ev.is_set():
                interrupted = True
                break
            if done_ev is not None and done_ev.is_set() and not self.permissions:
                break
            # Waiting for a user permission/question response is synchronous: never time out the turn while open.
            if self.permissions:
                self._last_update = time.monotonic()
            else:
                quiet_limit = self.autonomous_bg_quiet if self._bg_prompts else self.autonomous_quiet
                if time.monotonic() - self._last_update >= quiet_limit:
                    break
            wait_s = min(2.0, self.autonomous_quiet / 2)
            waiters = [asyncio.create_task(ev.wait()) for ev in (cancel_ev, done_ev) if ev is not None]
            if waiters:
                try:
                    _, pending_w = await asyncio.wait(waiters, timeout=wait_s, return_when=asyncio.FIRST_COMPLETED)
                    for p in pending_w:
                        p.cancel()
                except Exception:  # noqa: BLE001
                    for w in waiters:
                        w.cancel()
            else:
                await asyncio.sleep(wait_s)
        if interrupted:
            # Drain the agent's immediate cancel-ack updates so they stay inside this turn instead of
            # spawning a second autonomous turn right after we mark the session idle.
            await self._settle(quiet=0.25, limit=1.5)
        elif done_ev is not None and done_ev.is_set():
            await self._settle(quiet=0.15, limit=0.6)
        if not self._autonomous:
            return                                      # a prompt of ours took over, or the process ended
        self._autonomous = False
        self._autonomous_cancel = None
        self._autonomous_done = None
        self._cancel_settle()
        self._close_current()
        self._prune_permission_calls()
        if interrupted:
            self._open.clear()
            self.mark_unfinished_tools("interrupted")
            self.items.put(interrupted_item(f"a:t:{self._turn}:end"))
            result = self.turn_finished("interrupted", stop_reason="interrupted")
        else:
            self._to_background()
            result = self.turn_finished("success", stop_reason="end_turn")
        await self.flush()
        await self.emit({"ev": "result", "result": result, "text": self.last_assistant_text()[:400]})
        if self._drain_queue():
            return
        await self.emit_state()

    def wakeup_after(self, name: str, inp: dict[str, Any]) -> float | None:
        """Seconds after which the agent wakes itself up, when this call is its own timer (a harness's built-in
        schedule tool, which stays open until it fires): its background task says so."""
        return None

    def is_cron_task(self, name: str, inp: dict[str, Any]) -> bool:
        """Whether this open background call is a recurring cron (kept alive during idle, ignored for reload)."""
        return False

    def _to_background(self) -> None:
        """Calls still running when the turn ends go on in the background (Antigravity's long commands and
        subagents report later, and the agent carries on by itself): shown as background tasks, not as
        cut off, until they report."""
        for tid, started in list(self._open.items()):
            found = self.items.tool_block(tid)
            if found is None or found[1].get("result") is not None:
                self._open.pop(tid, None)
                continue
            block = found[1]
            wake = self.wakeup_after(block["name"], block["input"])
            is_cron = self.is_cron_task(block["name"], block["input"])
            summary = (f"{wake:.0f} 秒后自己接着做" if wake else
                       (f"Cron {block['input'].get('CronExpression')}" if is_cron else
                        str(block["input"].get("command") or block["input"].get("title") or block["input"].get("description")
                            or block["input"].get("Role") or block["input"].get("Prompt") or "")))
            self.tasks[tid] = {"id": tid, "description": (summary or block["name"])[:120], "type": "tool", "background": True,
                               "toolUseId": tid, "startedAt": started, **({"cron": True} if is_cron else {})}

    async def interrupt(self, *, cancel_queued: bool = False) -> None:
        if cancel_queued and self._queue:
            self._discard_queue_on_interrupt()
            await self.flush()
            await self.emit_state()
        if self.peer is None or not self.busy:
            return
        self.cancel_permissions()
        if self._autonomous_cancel is not None:
            self._autonomous_cancel.set()
        with contextlib.suppress(PeerClosed):
            await self.peer.notify("session/cancel", {"sessionId": self.session_id})

    async def set_mode(self, mode: str) -> None:
        if mode not in {m.id for m in self.modes()}:
            raise ValueError(f"unknown mode {mode}")
        native = self._native(mode)
        if self.peer is not None and self.ready and native:
            await self.peer.request("session/set_mode", {"sessionId": self.session_id, "modeId": native}, timeout=30)
        await super().set_mode(mode)

    async def set_model(self, model: str | None) -> None:
        if model and self.peer is not None and self.ready:
            await self.peer.request("session/set_model", {"sessionId": self.session_id, "modelId": model}, timeout=30)
        await super().set_model(model)

    async def models(self) -> list[dict[str, Any]]:
        return list(self._models)

    def native_commands(self) -> list[dict[str, Any]]:
        return [command(str(c.get("name")), str(c.get("description") or ""), str((c.get("input") or {}).get("hint") or ""))
                for c in self._commands if c.get("name")]



    # ---- what the agent reports ---------------------------------------------------------

    def _assistant(self) -> dict[str, Any]:
        if self._current is None or self.items.get(self._current) is None:
            n = len(self.items.items)
            self._current = f"a:a:{self._turn}:{n}"
            self.items.put(assistant_item(self._current, [], model=self.model))
        return self.items.get(self._current)  # type: ignore[return-value]

    def _close_current(self) -> None:
        self._current = None

    def _chunk(self, kind: str, text: str) -> None:
        item = self._assistant()
        blocks = item["blocks"]
        if not blocks or blocks[-1].get("type") != kind:
            blocks.append({"type": kind, "text": "", **({"redacted": False} if kind == "thinking" else {})})
        blocks[-1]["text"] += text
        self.items.touch(item["key"])

    def _prune_permission_calls(self) -> None:
        """Drop stashed permission metadata not tied to a still-pending permission prompt."""
        active = {str(p.entry.get("toolUseId")) for p in self.permissions.values() if p.entry.get("toolUseId")}
        for tid in [k for k in self._permission_calls if k not in active]:
            self._permission_calls.pop(tid, None)

    def _tool(self, call: dict[str, Any], *, track_open: bool = True) -> None:
        tid = str(call.get("toolCallId") or uuidlib.uuid4().hex)
        stashed = self._permission_calls.pop(tid, None)
        if stashed is not None and self.items.tool_block(tid) is None:
            self._tool({**stashed, "status": None}, track_open=False)
        found = self.items.tool_block(tid)
        if found is None:
            name, inp = tool_input(call)
            item = self._assistant()
            item["blocks"].append(tool_block(tid, name, inp))
            found = (item, item["blocks"][-1])
        item, block = found
        if call.get("kind"):
            self._kinds[tid] = call["kind"]
        if call.get("content") or call.get("kind") or call.get("rawInput") or call.get("args"):
            name, inp = tool_input({**call, "kind": self._kinds.get(tid, "other"), "title": call.get("title") or block["input"].get("title")})
            if inp and (name != "Tool" or block["name"] == "Tool"):
                block["name"], block["input"] = name, inp
        status = call.get("status")
        if status in ("completed", "failed"):
            answered = self._elicitation_answers.pop(tid, None)
            structured = {"answers": answered} if answered else None
            block["result"] = tool_result(tool_output(call), error=status == "failed", structured=structured)
            self._open.pop(tid, None)
            if self.tasks.pop(tid, None) is not None:
                self.last_task_event = time.monotonic()
                asyncio.get_running_loop().create_task(self.emit_state())    # a background call finished
        elif track_open and not self._loading and block.get("result") is None:
            self._open.setdefault(tid, time.time())
        self.items.touch(item["key"])

    def _user_chunk(self, content: Any) -> None:
        """History replay (session/load): the user's messages."""
        if isinstance(content, dict) and content.get("type") == "image":
            uri = str(content.get("uri") or "").strip()
            if uri.startswith("file://"):
                from urllib.parse import unquote, urlparse
                uri = unquote(urlparse(uri).path)
            if uri.startswith("/"):
                img = {"ref": f"file:{uri}", "mediaType": str(content.get("mimeType") or "image/png")}
                if self.items.items and self.items.items[-1].get("kind") == "user":
                    self.items.items[-1].setdefault("images", []).append(img)
                    self.items.touch(self.items.items[-1]["key"])
                    return
                self._turn += 1
                self._close_current()
                self.items.put(user_item(f"a:u:h{self._turn}", "", images=[img], origin="user"))
                return
        self._turn += 1
        self._close_current()
        self.items.put(user_item(f"a:u:h{self._turn}", _text(content), origin="user"))

    def _plan(self, entries: list[dict[str, Any]]) -> None:
        todos = [{"content": e.get("content", ""), "activeForm": e.get("content", ""), "status": PLAN_STATUS.get(e.get("status"), "pending")}
                 for e in entries]
        key = f"a:plan:{self._turn}"
        self.items.put(assistant_item(key, [tool_block(key, "TodoWrite", {"todos": todos}, tool_result(""))]))
        self._close_current()

    async def _settle(self, quiet: float = 0.5, limit: float = 15.0) -> None:
        """Wait until no session/update has come for `quiet` seconds (at most `limit`)."""
        start = time.monotonic()
        while time.monotonic() - start < limit:
            await asyncio.sleep(quiet / 2)
            if time.monotonic() - self._last_update >= quiet:
                return

    async def _notification(self, method: str, params: Any) -> None:
        if method != "session/update":
            return
        now_mono = time.monotonic()
        self._last_update = now_mono
        self.last_event_at = now_mono
        u = (params or {}).get("update") or {}
        kind = u.get("sessionUpdate")
        if kind in ("agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update", "plan"):
            self._cancel_settle()
            if not self._loading and self.ready and not self.busy:
                self._begin_autonomous()
        if kind == "agent_message_chunk":
            self._chunk("text", _text(u.get("content")))
        elif kind == "agent_thought_chunk":
            self._chunk("thinking", _text(u.get("content")))
        elif kind == "user_message_chunk":
            if self._loading:
                self._user_chunk(u.get("content"))
        elif kind in ("tool_call", "tool_call_update"):
            self._tool(u)
        elif kind == "plan":
            self._plan(u.get("entries") or [])
        elif kind == "usage_update":
            if self.context and (u.get("used") or 0) < (self.context.get("used") or 0) // 2:
                self.memory_revision = None
            self.context = {"used": u.get("used"), "window": u.get("size")}
            window = u.get("size")
            if self.compact_limit and isinstance(window, int) and window > 0:
                limit = threshold(self.compact_limit, window)
                if limit <= window:
                    self.context["compactAt"] = limit
            if not self._loading:
                self._schedule_settle()
                await self.emit_state()
            return
        elif kind == "current_mode_update":
            reported = u.get("currentModeId") or self.mode
            # Under BYPASS the agent runs in its own most permissive mode: that is still BYPASS.
            if not (self.mode == BYPASS.id and reported == self._native(BYPASS.id)):
                self.mode = reported
            if not self._loading:
                await self.emit_state()
            return
        elif kind == "session_info_update":
            self.title = u.get("title") or self.title
            return
        elif kind == "available_commands_update":
            self._commands = [c for c in u.get("availableCommands") or () if isinstance(c, dict)]
            return
        else:
            return
        if not self._loading:
            self.flush_soon()

    async def _request(self, method: str, params: Any) -> Any:
        p = params or {}
        if method in ("elicitation/create", "session/request_permission"):
            self._cancel_settle()
        if method == "elicitation/create":
            mode = p.get("mode") or "form"
            if mode != "form":
                raise JsonRpcError(-32601, f"unsupported elicitation mode: {mode}")
            schema = p.get("requestedSchema") if isinstance(p.get("requestedSchema"), dict) else {}
            questions, fields = _elicitation_fields(schema)
            if not questions:
                return {"action": "decline"}
            request_id = f"acp-{uuidlib.uuid4().hex[:12]}"
            tool_call_id = p.get("toolCallId")
            answer = await self.ask({
                "requestId": request_id,
                "toolName": "AskUserQuestion",
                "toolUseId": tool_call_id,
                "input": {"questions": questions},
                "title": p.get("message"),
                "question": True,
            })
            if answer.get("cancelled"):
                return {"action": "cancel"}
            if not answer.get("allow"):
                return {"action": "decline"}
            raw_answers = answer.get("answers") or {}
            content = _elicitation_content(fields, raw_answers)
            if tool_call_id:
                summary: dict[str, str] = {}
                for field in fields:
                    val = raw_answers.get(field["id"]) or raw_answers.get(field["question"])
                    if isinstance(val, list):
                        summary[field["question"]] = ", ".join(str(x) for x in val if str(x).strip())
                    elif val:
                        summary[field["question"]] = str(val)
                if summary:
                    self._elicitation_answers[str(tool_call_id)] = summary
            return {"action": "accept", "content": content}
        if method == "session/request_permission":
            call = p.get("toolCall") or {}
            tid = str(call.get("toolCallId") or "")
            if tid and self.items.tool_block(tid) is not None:
                # Enrich an already-announced tool call without marking a permission prompt as open.
                self._tool({**call, "status": None}, track_open=False)
            elif tid:
                # Hold permission metadata until a real tool_call/tool_call_update arrives for this ID:
                # agents that use an ephemeral permission ID never send a completion update for it.
                self._permission_calls[tid] = dict(call)
            name, inp = tool_input(call)
            options = [o for o in p.get("options") or () if isinstance(o, dict)]
            request_id = f"acp-{uuidlib.uuid4().hex[:12]}"
            entry = {"requestId": request_id, "toolName": name, "toolUseId": call.get("toolCallId"), "input": inp,
                     "title": call.get("title")}
            answer = await self.ask(entry)
            if answer.get("cancelled"):
                return {"outcome": {"outcome": "cancelled"}}
            wanted = ("allow_always", "allow_once") if answer.get("allow") and answer.get("scope") == "session" \
                else ("allow_once", "allow_always") if answer.get("allow") else ("reject_once", "reject_always")
            for kind in wanted:
                option = next((o for o in options if o.get("kind") == kind), None)
                if option is not None:
                    return {"outcome": {"outcome": "selected", "optionId": option.get("optionId")}}
            return {"outcome": {"outcome": "cancelled"}}
        raise JsonRpcError(-32601, f"{method} is not supported by this client")
