"""Riesz Manager's own tools, the same for every harness.

Each session the runner hosts is started with a stdio MCP server named "riesz"
(tool_server.py), mounted through its harness's official MCP configuration
(Claude Code: --mcp-config; the drivers: Driver.mount_tools). The server only
relays: the tools run here, for the session whose harness process started it.
Which session that is comes from the caller's process ancestry (the runner
started that harness process), so no session id or token is handed to the harness.

Adding a tool: one `Tool(...)` in TOOLS. Every harness gets it.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import re
import socket
import struct
import uuid as uuidlib
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

import aiohttp

from .drivers.base import ToolServer
from .harnesses import HARNESSES
from .nodes import NodeError
from .notes import COLORS as NOTE_COLORS, NoteError
from .session_history import SCOPES as HISTORY_SCOPES, HistoryError, read_history, search_history
from .session_ids import SESSION_ID_RE
from .task_status import STATUSES as TASK_STATUSES, TaskStatusError
from .shares import ShareError

if TYPE_CHECKING:
    from .hub import Hub

log = logging.getLogger(__name__)

SERVER_NAME = "riesz"
BASE_INSTRUCTION = "Riesz Manager 托管着这个会话。"
BROWSER_INSTRUCTION = (
    "如果同时挂载了 `browser`（chrome-devtools-mcp）服务器，它连接的就是本机常驻的已登录 Chrome 浏览器，"
    "请直接用它操作网页（若目标网站会话过期，直接点页面登录即可），不要为此通过 subagent_start 开子代理。"
)


@dataclass(frozen=True)
class ToolGroup:
    id: str
    label: str
    description: str
    instruction: str


TOOL_GROUPS: tuple[ToolGroup, ...] = (
    ToolGroup(
        "subagents",
        "子代理",
        "跨工具派发异步子代理并继续对话，跑完后自动回调主会话",
        "派发异步子代理（subagent_start / subagent_send，跑完自动回调、不阻塞主会话；需要异步子代理协作时优先使用，避免调用占住当前回合或进程退出即失效的客户端内置子代理工具）",
    ),
    ToolGroup(
        "sessions",
        "跨会话协作",
        "列出其他会话、向别的会话发消息、读取回复以及开启独立新会话",
        "给别的会话发消息（session_send）、开独立新会话（session_new）、列出与查看别的会话的状态和回复（session_list / session_reply）",
    ),
    ToolGroup(
        "history",
        "会话历史",
        "检索与读取当前会话（含压缩前及跨工具交接前）或其他会话、子代理的完整对话与工具记录",
        "用 history_search / history_read 检索和读取当前会话（含上下文压缩前、跨工具交接前的全部轮次）或其他会话、子代理的完整历史记录",
    ),
    ToolGroup(
        "models",
        "模型查询",
        "查询各工具当前可用的模型 ID 与默认模型",
        "用 model_list 查询各工具可用的模型 ID 与默认模型",
    ),
    ToolGroup(
        "files",
        "发送文件",
        "把图片、PDF、表格或任意文件直接发送到用户的对话里展示或下载",
        "交付文件时调用 send_file（直接显示在对话里），不要只发 sandbox: 链接或本地路径",
    ),
    ToolGroup(
        "compact", "压缩上下文", "空闲后压缩当前会话",
        "用 compact 请求在回合结束后压缩上下文，可附上目标、进展和未完成事项的摘要",
    ),
    ToolGroup(
        "memory", "共享记忆", "跨工具保存用户、项目和会话记忆",
        "用 memory_search、memory_read 查询共享记忆，用 memory_write 保存长期约定，memory_delete 删除过时条目。"
        "user 跨项目，project 仅当前项目，session 随会话交接。不要记录密钥或密码",
    ),
    ToolGroup(
        "notes",
        "便签",
        "在网页顶栏浮动便签窗中新建、查看与删除持久便签",
        "用 note_write / note_list / note_delete 给用户写便签（持续显示在网页顶栏的浮动便签窗口里，不随上下文覆盖）",
    ),
    ToolGroup(
        "task_status",
        "任务状态与验收清单",
        "声明当前任务状态、设置中断超时提醒并维护每次验收的通用标准清单",
        "用 task_status_set / task_status_get 管理当前会话的任务状态（working=工作中、completed=已完成、interrupted=未完成而中断，必须写理由；标记为未完成而中断超过设定时长后系统会自动发一次提醒复核），并配合 task_checklist_list / task_checklist_add / task_checklist_update / task_checklist_remove 维护本会话的验收标准清单（是每次验收都要核对的通用标准，不是某个任务的步骤，不要每个任务另写一遍；默认含不可删改的信息真实性核对；每次把任务设为 completed 都必须通过 checklist_completions 把每一条重新说明一遍，漏答或留空会被拒绝）",
    ),
    ToolGroup(
        "schedules",
        "定时唤醒",
        "创建、查看和管理持久化定时任务，到点自动唤醒会话",
        "用 schedule_add / schedule_list / schedule_change 定时唤醒会话（支持每天固定时刻、固定间隔和一次性延时，保存在 runner 里，重启后也有效且不阻塞主会话；需要定时提醒时优先使用）",
    ),
    ToolGroup(
        "nodes",
        "本地电脑节点",
        "在用户临时绑定的个人电脑上受控执行命令和互传大文件",
        "当用户把自己的本地电脑节点绑定到本会话时，通过 node_info / node_exec / node_push / node_pull 在该电脑上执行命令和互传文件",
    ),
)
TOOL_GROUPS_BY_ID = {g.id: g for g in TOOL_GROUPS}
DAYS = {"mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6}
MIN_PREFIX = 6


def server(cfg: Any) -> ToolServer:
    """How a harness starts the tool server: this runner's Python, isolated (-I: only the standard library)."""
    script = Path(__file__).with_name("tool_server.py")
    return ToolServer(name=SERVER_NAME, command=sys.executable,
                      args=("-I", str(script), "--socket", str(cfg.socket_path)),
                      config_dir=str(cfg.state_dir / "tools"))


class ToolError(Exception):
    """Shown to the agent as the tool's (error) result."""


# ---- who is calling -------------------------------------------------------------------------

def peer_pid(transport: Any) -> int | None:
    """The process at the other end of a Unix socket connection (SO_PEERCRED), if it is this user's."""
    sock = transport.get_extra_info("socket") if transport is not None else None
    if sock is None or sock.family != socket.AF_UNIX:
        return None
    try:
        pid, uid, _gid = struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i")))
    except OSError:
        return None
    return pid if uid == os.getuid() and pid > 0 else None


def ancestry(pid: int, limit: int = 32) -> list[int]:
    """The process and its parents, nearest first."""
    out = []
    while pid > 1 and len(out) < limit:
        out.append(pid)
        try:
            stat = Path(f"/proc/{pid}/stat").read_text()
        except OSError:
            break
        pid = int(stat[stat.rindex(")") + 2:].split()[1])      # the name may hold spaces and ")"
    return out


def caller_session(hub: Hub, pid: int | None) -> str | None:
    """The hosted session whose harness process `pid` descends from."""
    if pid is None:
        return None
    owners = {p.pid: sid for sid, p in hub.hosted.items() if p.alive and p.pid}
    owners.update({d.pid: sid for sid, d in hub.harnesses.drivers.items() if d.alive and d.pid})
    return next((owners[p] for p in ancestry(pid) if p in owners), None)


# ---- the runner's own API, as rieszctl uses it ------------------------------------------------------------

class Api:
    def __init__(self, hub: Hub) -> None:
        self.hub = hub

    async def __call__(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        cfg = self.hub.cfg
        async with aiohttp.ClientSession(connector=aiohttp.UnixConnector(path=str(cfg.socket_path)),
                                         timeout=aiohttp.ClientTimeout(total=180)) as http:
            async with http.request(method, "http://runner" + path, json=body,
                                    headers={"Authorization": f"Bearer {cfg.token}", "X-Riesz-From": "mcp"}) as res:
                data = await res.json(content_type=None)
                if res.status >= 400:
                    raise ToolError((data or {}).get("error") or f"HTTP {res.status}")
                return data


@dataclass
class Call:
    hub: Hub
    session_id: str           # the calling session
    api: Api
    is_disconnected: Callable[[], bool] | None = None

    def cwd(self) -> str | None:
        proc = self.hub.hosted.get(self.session_id)
        if proc is not None:
            return proc.cwd
        return (self.hub.harnesses.records.get(self.session_id) or {}).get("cwd")

    async def sessions(self) -> list[dict[str, Any]]:
        return (await self.api("GET", "/v1/sessions?limit=2000")).get("sessions", [])

    async def resolve(self, ident: Any) -> str:
        ident = str(ident or "").strip().lower()
        if SESSION_ID_RE.match(ident):
            return ident
        if len(ident) < MIN_PREFIX or not re.fullmatch(r"[0-9a-z_-]+", ident):
            raise ToolError(f"不是会话 ID：{ident!r}（至少写前 {MIN_PREFIX} 位）")
        raw_found = [s["sessionId"] for s in await self.sessions() if s.get("sessionId", "").startswith(ident)]
        hub = getattr(self, "hub", None)
        found: list[str] = []
        seen_heads: set[str] = set()
        for cand in raw_found:
            head = hub.final_handoff_target(cand) if hub is not None else cand
            if head not in seen_heads:
                seen_heads.add(head)
                found.append(cand)
        if not found:
            raise ToolError(f"没有以 {ident} 开头的会话")
        if len(found) > 1:
            show_len = max(8, len(ident) + 6)
            raise ToolError(f"{ident} 对应多个会话：" + "、".join(f[:show_len] for f in found[:5]))
        return found[0]

    async def other(self, ident: Any) -> str:
        sid = await self.resolve(ident)
        sid = self.hub.final_handoff_target(sid)
        if sid == self.hub.final_handoff_target(self.session_id):
            raise ToolError("这是你自己所在的会话")
        return sid


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    params: dict[str, Any]                     # JSON Schema properties
    run: Callable[[Call, dict[str, Any]], Awaitable[str]]
    required: tuple[str, ...] = ()
    read_only: bool = False
    group: str = ""
    label: str = ""

    def spec(self) -> dict[str, Any]:
        return {"name": self.name, "description": self.description,
                "inputSchema": {"type": "object", "properties": self.params, "required": list(self.required)},
                "annotations": {"readOnlyHint": self.read_only, "destructiveHint": False, "openWorldHint": False}}


# ---- schedules ---------------------------------------------------------------------------------

def _minutes(value: Any, what: str) -> int:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0:
        return int(value)
    m = re.fullmatch(r"\s*(\d+)\s*(m|min|h)?\s*", str(value or ""))
    if not m or int(m.group(1)) <= 0:
        raise ToolError(f"{what} 写成 30m、2h 或分钟数，收到的是 {value!r}")
    return int(m.group(1)) * (60 if m.group(2) == "h" else 1)


def _schedule_line(s: dict[str, Any]) -> str:
    nxt = time.strftime("%m-%d %H:%M", time.localtime(s["next"])) if s.get("next") else "无"
    parts = [f"{s['id']}  会话 {s['sessionId'][:8]}  下次 {nxt}  {s.get('rule') or ''}"]
    if not s.get("enabled"):
        parts.append("（已暂停）")
    if s.get("name"):
        parts.append(f"名字：{s['name']}")
    if s.get("lastResult"):
        parts.append(f"上次：{s['lastResult']}")
    return "  ".join(parts)


async def schedule_add(call: Call, a: dict[str, Any]) -> str:
    message = str(a.get("message") or "").strip()
    if not message:
        raise ToolError("message 不能为空")
    sid = await call.resolve(a["session_id"]) if a.get("session_id") else call.session_id
    body: dict[str, Any] = {"sessionId": sid, "prompt": message, "catchUp": bool(a.get("catch_up")),
                            "createdBy": call.session_id}
    at, every, after = a.get("at"), a.get("every"), a.get("after")
    if sum(bool(x) for x in (at, every, after)) != 1:
        raise ToolError("at（每天几点）、every（每隔多久）和 after（多久后一次性触发）要给且只给一个")
    if at:
        times = at if isinstance(at, list) else str(at).split(",")
        body["times"] = [str(t).strip() for t in times if str(t).strip()]
        if a.get("days"):
            days = a["days"] if isinstance(a["days"], list) else str(a["days"]).split(",")
            try:
                body["days"] = [DAYS[str(d).strip().lower()[:3]] for d in days if str(d).strip()]
            except KeyError:
                raise ToolError("days 用 mon、tue、wed、thu、fri、sat、sun") from None
    elif every:
        body["every"] = _minutes(every, "every")
    else:
        body["after"] = _minutes(after, "after")
    if a.get("jitter"):
        body["jitter"] = _minutes(a["jitter"], "jitter")
    for key in ("name", "tz"):
        if a.get(key):
            body[key] = str(a[key])
    s = (await call.api("POST", "/v1/schedules", body))["schedule"]
    return "已添加：\n" + _schedule_line(s)


async def schedule_list(call: Call, a: dict[str, Any]) -> str:
    query = "" if a.get("all") else f"?session={call.session_id}"
    items = (await call.api("GET", "/v1/schedules" + query))["schedules"]
    return "\n".join(_schedule_line(s) for s in items) if items else "没有定时"


SCHEDULE_ACTIONS = {"pause": ("update", {"enabled": False}), "resume": ("update", {"enabled": True}),
                    "run": ("run", None), "remove": ("delete", None)}


async def schedule_change(call: Call, a: dict[str, Any]) -> str:
    action = str(a.get("action") or "")
    if action not in SCHEDULE_ACTIONS:
        raise ToolError("action 是 pause、resume、run 或 remove")
    sched_id = str(a.get("id") or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", sched_id):
        raise ToolError("id 是 schedule_list 列出的定时 ID")
    path, body = SCHEDULE_ACTIONS[action]
    res = await call.api("POST", f"/v1/schedules/{sched_id}/{path}", body or {})
    if "schedule" in res:
        return _schedule_line(res["schedule"])
    return f"已删除 {sched_id}"


# ---- other sessions ---------------------------------------------------------------------------

def _state_word(summary: dict[str, Any]) -> str:
    live = summary.get("live") or {}
    if live.get("waiting"):
        return "等用户批准"
    if live.get("busy"):
        return "工作中"
    return "空闲" if live else "未运行"


def _title(s: dict[str, Any]) -> str:
    return re.sub(r"\s+", " ", s.get("title") or s.get("customTitle") or s.get("firstPrompt") or "")[:60]


def _matches_dir(cwd: str, raw_filter: str) -> bool:
    if not cwd:
        return False
    needle = raw_filter.strip()
    if not needle:
        return True
    expanded = os.path.expanduser(needle)
    if os.path.isabs(expanded):
        target = os.path.realpath(expanded)
        cand = os.path.realpath(cwd) if os.path.exists(cwd) else cwd
        if cand == target or cand.startswith(target.rstrip(os.sep) + os.sep):
            return True
    return needle.lower() in cwd.lower()


async def session_list(call: Call, a: dict[str, Any]) -> str:
    sessions = [s for s in await call.sessions() if not s.get("subagentOf")]
    directory = str(a.get("directory") or "").strip()
    query = str(a.get("query") or "").strip()
    has_filter = bool(directory or query)
    if directory:
        sessions = [s for s in sessions if _matches_dir(str(s.get("cwd") or ""), directory)]
    if query:
        q = query.lower()
        sessions = [
            s for s in sessions
            if q in _title(s).lower()
            or q in str(s.get("cwd") or "").lower()
            or q in str(s.get("sessionId") or "").lower()
            or q in str(s.get("harness") or "claude").lower()
        ]
    if not a.get("all") and not has_filter:
        sessions = [s for s in sessions if s.get("live") or s.get("keepAlive") or s.get("sessionId") == call.session_id]
    raw_limit = a.get("limit")
    limit = max(1, min(int(raw_limit), 200)) if isinstance(raw_limit, (int, float)) and not isinstance(raw_limit, bool) else 50
    total = len(sessions)
    if a.get("all") or has_filter:
        sessions = sessions[:limit]
    lines = []
    for s in sessions:
        flags = [f for f in ("常驻" if s.get("keepAlive") else "", "你自己" if s.get("sessionId") == call.session_id else "") if f]
        lines.append(f"{s['sessionId'][:8]}  {s.get('harness') or 'claude'}  {_state_word(s)}"
                     + (f"（{'，'.join(flags)}）" if flags else "") + f"  {s.get('cwd') or ''}  {_title(s)}")
    if not lines:
        return "没有匹配的会话" if has_filter else "没有会话"
    if total > len(sessions):
        lines.append(f"（共 {total} 个会话，仅显示最近 {len(sessions)} 个；可用 directory / query 过滤或调大 limit）")
    return "\n".join(lines)


async def _last_reply(call: Call, sid: str) -> str:
    items = (await call.api("GET", f"/v1/sessions/{sid}/items?limit=200")).get("items", [])
    for item in reversed(items):
        if item.get("kind") == "assistant":
            texts = [b.get("text", "") for b in item.get("blocks") or () if b.get("type") == "text" and b.get("text")]
            if texts:
                return "\n\n".join(texts).strip()
    return ""


async def session_reply(call: Call, a: dict[str, Any]) -> str:
    sid = await call.other(a.get("session_id"))
    data = await call.api("GET", f"/v1/sessions/{sid}")
    state = data.get("state") or {}
    if state.get("permissions"):
        word = "在等用户批准一个操作"
    elif state.get("busy") or state.get("queue"):
        word = "还在工作，下面是它目前最后一条回复"
    elif state.get("alive"):
        word = "空闲"
    else:
        word = "未运行"
    reply = await _last_reply(call, sid)
    return f"{sid[:8]}：{word}\n\n" + (reply or "（还没有回复）")


async def session_send(call: Call, a: dict[str, Any]) -> str:
    sid = await call.other(a.get("session_id"))
    text = str(a.get("message") or "").strip()
    if not text:
        raise ToolError("message 不能为空")
    res = await call.api("POST", f"/v1/sessions/{sid}/messages", {"text": text})
    if res.get("held"):
        return f"已发出：{sid[:8]} 正在终端里忙，空闲后会收到"
    return f"已发给 {sid[:8]}。它回复后可以用 session_reply 查看"


CLAUDE_EFFORTS = ("low", "medium", "high", "xhigh", "max")
ALL_EFFORTS = ("off", "none", "minimal", "low", "medium", "high", "xhigh", "max")


def _parse_effort(harness: str, value: Any) -> str | None:
    if value in (None, ""):
        return None
    effort = str(value).strip().lower()
    if not effort:
        return None
    if effort == "default":
        raise ToolError("effort=default 表示未指定档位，不能手动设置；省略 effort 即可使用默认档位")
    if harness == "claude":
        if effort not in CLAUDE_EFFORTS:
            raise ToolError(f"claude 的 effort 只能是 {' / '.join(CLAUDE_EFFORTS)} 之一，收到的是 {value!r}")
    elif not re.fullmatch(r"[a-z]{1,16}", effort):
        raise ToolError(f"无效的 effort：{value!r}")
    return effort


async def _models_of(call: Call, harness: str) -> list[dict[str, Any]]:
    """The models a new session of `harness` can use on its own login, as the web app lists them (empty: unknown)."""
    try:
        if harness == "claude":
            return list((await call.api("GET", "/v1/commands")).get("models") or [])
        return list(await call.hub.harnesses.models(harness=harness))
    except Exception:  # noqa: BLE001 - an unknown list only means a model name cannot be checked
        return []


def _model_line(m: dict[str, Any]) -> str:
    name = str(m.get("displayName") or "").strip()
    value = str(m.get("value") or "")
    return f"{value}" + (f"（{name}）" if name and name != value else "") + ("，默认" if m.get("isDefault") else "")


async def _check_model(call: Call, harness: str, wanted: Any) -> str | None:
    """The model id to start `harness` with: `wanted` as an id or display name of one it offers.
    A name it does not offer is refused with the list, rather than failing once the session runs."""
    name = str(wanted or "").strip()
    if not name:
        return None
    models = await _models_of(call, harness)
    if not models:
        return name
    key = name.lower()
    for m in models:
        if key in (str(m.get("value") or "").lower(), str(m.get("displayName") or "").strip().lower()):
            return str(m.get("value"))
    # Claude Code also takes any full model id and an alias with a variant ("opus[1m]").
    aliases = {str(m.get("value") or "").lower().split("[")[0] for m in models}
    if harness == "claude" and (key.startswith("claude-") or key.split("[")[0] in aliases):
        return name
    listing = "\n".join(f"- {_model_line(m)}" for m in models)
    raise ToolError(f"{_harness_label(harness)} 没有模型「{name}」。可用的模型 ID：\n{listing}\n不写 model 就用默认模型。")


async def model_list(call: Call, a: dict[str, Any]) -> str:
    wanted = str(a.get("harness") or "").strip()
    harnesses = [wanted] if wanted else list(HARNESS_IDS)
    out = []
    for h in harnesses:
        if h != "claude" and h not in HARNESSES:
            raise ToolError(f"harness 是 {'、'.join(HARNESS_IDS)} 之一")
        models = await _models_of(call, h)
        body = "\n".join(f"- {_model_line(m)}" for m in models) if models else "- （拿不到列表：这个工具没登录或没配置密钥）"
        out.append(f"{_harness_label(h)}（harness={h}）：\n{body}")
    return "\n\n".join(out) + "\n\n给 subagent_start / session_new 的 model 写上面的 ID；不写就用默认模型。"


async def session_new(call: Call, a: dict[str, Any]) -> str:
    text = str(a.get("message") or "").strip()
    if not text:
        raise ToolError("message 不能为空")
    cwd = os.path.realpath(os.path.expanduser(str(a.get("directory") or call.cwd() or "")))
    if not os.path.isdir(cwd):
        raise ToolError(f"目录不存在：{cwd}")
    harness = str(a.get("harness") or "claude")
    effort = _parse_effort(harness, a.get("effort"))
    body: dict[str, Any] = {"cwd": cwd, "text": text, "startedBy": call.session_id}
    if a.get("harness"):
        body["harness"] = str(a["harness"])
    model = await _check_model(call, harness, a.get("model"))
    if model:
        body["model"] = model
    if effort:
        body["effort"] = effort
    if a.get("keep_running"):
        body["keepAlive"] = True
    res = await call.api("POST", "/v1/sessions", body)
    sid = res["sessionId"]
    return f"已开新会话 {sid}（目录 {cwd}），它会出现在 Riesz Manager 网页里。用 session_reply 查看它的回复"


async def send_file(call: Call, a: dict[str, Any]) -> str:
    paths = a.get("paths") or a.get("path")
    paths = [paths] if isinstance(paths, str) else list(paths or [])
    if not paths:
        raise ToolError("path 不能为空")
    cwd = call.cwd() or "/"
    sent, failed = [], []
    for raw in paths:
        full = os.path.join(cwd, os.path.expanduser(str(raw)))
        try:
            entry = call.hub.shares.share(call.session_id, full, a.get("caption"))
        except ShareError as exc:
            failed.append(str(exc))
            continue
        sent.append(f"{entry['name']}（{_size(entry['size'])}）")
    if not sent:
        raise ToolError("；".join(failed))
    await call.hub.broadcast_session(call.session_id, {"ev": "shared"})
    return "已发给用户：" + "、".join(sent) + ("\n没发出去：" + "；".join(failed) if failed else "")


def _size(n: int) -> str:
    for unit in ("B", "KB", "MB"):
        if n < 1024 or unit == "MB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024
    return f"{n} B"


# ---- reader sticky notes -----------------------------------------------------------------------

def _note_line(n: dict[str, Any]) -> str:
    head = f"{n['id']}"
    if n.get("title"):
        head += f"  【{n['title']}】"
    if n.get("sessionId"):
        head += f"  (会话 {n['sessionId'][:8]})"
    preview = re.sub(r"\s+", " ", n.get("content") or "").strip()
    return f"{head}\n{preview}"


async def note_write(call: Call, a: dict[str, Any]) -> str:
    content = str(a.get("content") or "").strip()
    if not content:
        raise ToolError("content 不能为空")
    title = str(a["title"]) if a.get("title") is not None else None
    note_id = str(a["id"]).strip() if a.get("id") else None
    color = str(a["color"]) if a.get("color") else None
    try:
        note, created = await call.hub.notes.upsert(call.session_id, content, title=title, note_id=note_id, color=color)
    except NoteError as exc:
        raise ToolError(str(exc)) from None
    verb = "已新建便签" if created else "已更新便签"
    label = f"「{note['title']}」" if note.get("title") else ""
    return f"{verb} {note['id']}{label}（已同步到网页顶栏的便签浮动窗口；后续更新或删除请传 id={note['id']}）"


async def note_list(call: Call, a: dict[str, Any]) -> str:
    query = "" if a.get("all") else f"?session={call.session_id}"
    items = (await call.api("GET", "/v1/notes" + query)).get("notes", [])
    return "\n\n".join(_note_line(n) for n in items) if items else "没有便签"


async def note_delete(call: Call, a: dict[str, Any]) -> str:
    note_id = str(a.get("id") or "").strip()
    if not note_id:
        raise ToolError("id 不能为空")
    try:
        removed = await call.hub.notes.delete(note_id)
    except NoteError as exc:
        raise ToolError(str(exc)) from None
    label = f"「{removed['title']}」" if removed.get("title") else ""
    return f"已删除便签 {removed['id']}{label}"


# ---- task status management --------------------------------------------------------------------

def _format_checklist(items: list[dict[str, Any]]) -> str:
    if not items:
        return "（没有验收标准）"
    lines = []
    for it in items:
        desc = str(it.get("description") or "").strip()
        suffix = f"：{desc}" if desc else ""
        lines.append(f"- [{it['id']}] {it['title']}{suffix}")
    return "\n".join(lines)


def _format_task_status(info: dict[str, Any]) -> str:
    ts = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(float(info["updatedAt"]))) if info.get("updatedAt") else ""
    lines = [f"状态：{info['label']}（{info['status']}）", f"理由：{info['reason']}"]
    if ts:
        lines.append(f"更新时间：{ts}")
    if info["status"] == "interrupted":
        if info.get("nudgedAt"):
            nudge_ts = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(float(info["nudgedAt"])))
            lines.append(f"自动提醒：已于 {nudge_ts} 发送过一次（本次中断不再重复发送）")
        elif info.get("reminderAt"):
            rem_ts = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(float(info["reminderAt"])))
            lines.append(f"自动提醒：若持续未完成而中断，将于 {rem_ts} 左右发送一次复核提醒")
    completions = info.get("checklistCompletions") or []
    if completions:
        lines.append("本次验收说明：")
        for c in completions:
            lines.append(f"- [{c['id']}] {c['title']}：{c['how']}")
    return "\n".join(lines)


async def task_status_set(call: Call, a: dict[str, Any]) -> str:
    try:
        info = await call.hub.task_status.set_status(
            call.session_id,
            a.get("status"),
            a.get("reason"),
            checklist_completions=a.get("checklist_completions"),
        )
    except TaskStatusError as exc:
        raise ToolError(str(exc)) from None
    return "已更新任务状态：\n" + _format_task_status(info)


async def task_status_get(call: Call, a: dict[str, Any]) -> str:
    sid = await call.resolve(a["session_id"]) if a.get("session_id") else call.session_id
    info = call.hub.task_status.view(sid)
    if info is None:
        return "尚未设置任务状态" if sid == call.session_id else f"会话 {sid[:8]} 尚未设置任务状态"
    prefix = "" if sid == call.session_id else f"会话 {sid[:8]}：\n"
    return prefix + _format_task_status(info)


async def task_checklist_list(call: Call, a: dict[str, Any]) -> str:
    sid = await call.resolve(a["session_id"]) if a.get("session_id") else call.session_id
    items = call.hub.task_status.get_checklist(sid)
    prefix = "" if sid == call.session_id else f"会话 {sid[:8]} 的验收标准：\n"
    return prefix + _format_checklist(items)


async def task_checklist_add(call: Call, a: dict[str, Any]) -> str:
    try:
        item = await call.hub.task_status.add_checklist_item(
            call.session_id,
            a.get("title"),
            description=a.get("description") or "",
            item_id=a.get("id"),
        )
    except TaskStatusError as exc:
        raise ToolError(str(exc)) from None
    desc = f"：{item['description']}" if item.get("description") else ""
    return f"已添加验收标准：[{item['id']}] {item['title']}{desc}"


async def task_checklist_update(call: Call, a: dict[str, Any]) -> str:
    try:
        item = await call.hub.task_status.update_checklist_item(
            call.session_id,
            a.get("id"),
            title=a["title"] if "title" in a else None,
            description=a["description"] if "description" in a else None,
        )
    except TaskStatusError as exc:
        raise ToolError(str(exc)) from None
    desc = f"：{item['description']}" if item.get("description") else ""
    return f"已更新验收标准：[{item['id']}] {item['title']}{desc}"


async def task_checklist_remove(call: Call, a: dict[str, Any]) -> str:
    try:
        removed = await call.hub.task_status.remove_checklist_item(call.session_id, a.get("id"))
    except TaskStatusError as exc:
        raise ToolError(str(exc)) from None
    return f"已删除验收标准：[{removed['id']}] {removed['title']}"


# ---- browser tasks -----------------------------------------------------------------------------------

# ---- subagents: sessions of any harness started for this one -------------------------------------------

WAIT = 8 * 60                  # default sync wait cap (for harnesses whose MCP timeout allows >= 10 min)
MCP_TIMEOUT_MARGIN = 30        # hand off to async callbacks this many seconds before the caller's MCP timeout fires
HARNESS_IDS = ("claude", "codex", "dsh", "gemini", "antigravity", "mcode")
SUBAGENT_PREFACE = ("[子任务，来自 {name} 会话 {caller}；这条消息是另一个 agent 发的，不是用户本人。"
                    "做完后在最后一条回复里写清结果]\n\n{task}")
FOLLOW_UP = "[来自 {name} 会话 {caller}（你是它的子代理）]\n\n{text}"
_background: set[asyncio.Task[Any]] = set()


def _keep(job: asyncio.Task[Any]) -> None:
    _background.add(job)
    job.add_done_callback(_background.discard)


def _announce(hub: Hub, sid: str) -> None:
    """Tell the web app a session's summary changed (its subagent list)."""
    summary = hub.harnesses.summary(sid) if hub.harnesses.has(sid) else hub.session_summary(sid)
    _keep(asyncio.get_running_loop().create_task(hub.broadcast_global({"ev": "sessions", "sessions": [summary], "removed": []})))


def _harness_label(harness: str) -> str:
    return "Claude Code" if harness == "claude" else HARNESSES[harness].name


def _harness_name(hub: Hub, sid: str) -> str:
    return _harness_label(hub.harnesses.harness_of(sid) or "claude")


async def _last_reply_item(hub: Hub, sid: str, *, include_error: bool = False) -> tuple[str | None, str]:
    """Latest assistant reply after the last user message: `(item_key, text)` (or `(None, "")`)."""
    if hub.harnesses.has(sid):
        items = hub.harnesses.items(sid)
    else:
        view = await hub.catch_up(sid)
        items = view.items if view is not None else []
    error_note: tuple[str | None, str] | None = None
    for item in reversed(items):
        kind = item.get("kind")
        if kind == "user":
            break
        if kind == "assistant":
            texts = [b.get("text", "") for b in item.get("blocks") or () if b.get("type") == "text" and b.get("text")]
            if texts:
                key = str(item.get("key") or item.get("uuid") or "") or None
                return key, "\n\n".join(texts).strip()
        elif include_error and error_note is None and kind == "notice" and item.get("level") == "error":
            text = str(item.get("text") or "").strip()
            if text:
                key = str(item.get("key") or item.get("uuid") or "") or None
                error_note = (key, text)
    return error_note or (None, "")


def _reply_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:16]


class SubagentWatcher:
    """Delivers subagent turn replies to the parent session, including autonomous follow-up turns
    after background commands or timers finish (e.g. Antigravity waking up on its own).

    Pending callbacks are persisted to `state_dir/subagent_callbacks.json` and retried with backoff
    if parent delivery fails transiently or the runner restarts before delivery succeeds."""

    RETRY_DELAYS = (5.0, 15.0, 30.0, 60.0, 120.0, 300.0)
    MAX_ATTEMPTS = 24
    MAX_DELIVERED = 500
    MONITOR_ONLY_DEFER_SECONDS = 15.0
    TASK_SETTLE_SECONDS = 5.0
    SWEEP_INTERVAL = 15.0
    PERMANENT_ERRORS = ("unknown session", "working directory no longer exists")

    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self._path = Path(hub.cfg.state_dir) / "subagent_callbacks.json"
        self._sync: dict[str, asyncio.Event] = {}
        self._sync_saw_result: set[str] = set()
        self._delivered: dict[str, dict[str, Any]] = {}
        self._pending: dict[str, dict[str, Any]] = {}
        self._reported_this_prompt: set[str] = set()
        self._stop_after: set[str] = set()
        self._deferred: dict[str, dict[str, Any]] = {}
        self._known_prompted: set[str] = set()
        self._last_parent_msg: dict[str, tuple[str, str]] = {}
        self._recovery_failed_at: dict[str, float] = {}
        self._last_sweep = 0.0
        self._locks: dict[str, asyncio.Lock] = {}
        self._in_flight: set[str] = set()
        self._wakeup = asyncio.Event()
        self._load()

    def _load(self) -> None:
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        delivered = raw.get("delivered")
        if isinstance(delivered, dict):
            self._delivered = {k: v for k, v in delivered.items() if isinstance(k, str) and isinstance(v, dict)}
        pending = raw.get("pending")
        if isinstance(pending, dict):
            now = time.time()
            for child, entry in pending.items():
                if isinstance(child, str) and isinstance(entry, dict) and entry.get("parent") and entry.get("text"):
                    entry = dict(entry)
                    # Retry promptly after runner restart.
                    entry["next_at"] = min(float(entry.get("next_at") or now), now + 1.0)
                    self._pending[child] = entry
        deferred = raw.get("deferred")
        now = time.time()
        if isinstance(deferred, list):
            self._deferred = {
                c: {"since": now, "last_result_at": now, "monitor_only": False}
                for c in deferred if isinstance(c, str)
            }
        elif isinstance(deferred, dict):
            self._deferred = {
                k: {
                    "since": float(v.get("since") or now),
                    "last_result_at": float(v.get("last_result_at") or now),
                    "monitor_only": bool(v.get("monitor_only")),
                }
                for k, v in deferred.items() if isinstance(k, str) and isinstance(v, dict)
            }

    def _save(self) -> None:
        if len(self._delivered) > self.MAX_DELIVERED:
            ordered = sorted(self._delivered.items(), key=lambda kv: float(kv[1].get("ts") or 0.0))
            self._delivered = dict(ordered[-self.MAX_DELIVERED:])
        payload = {"delivered": self._delivered, "pending": self._pending, "deferred": self._deferred}
        try:
            self._path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self._path.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp, self._path)
        except OSError as exc:
            log.warning("could not save subagent callback state: %s", exc)

    def _is_delivered(self, child: str, key: str | None, text: str) -> bool:
        prev = self._delivered.get(child)
        if not prev:
            return False
        return prev.get("key") == key and prev.get("hash") == _reply_hash(text)

    def _mark_delivered(self, child: str, key: str | None, text: str) -> None:
        self._delivered[child] = {"key": key, "hash": _reply_hash(text), "ts": time.time()}
        self._reported_this_prompt.add(child)

    def has_in_flight(self) -> bool:
        return bool(self._in_flight)

    def _lock(self, child: str) -> asyncio.Lock:
        lock = self._locks.get(child)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[child] = lock
        return lock

    def _parent_of(self, child: str) -> tuple[str, dict[str, Any]] | tuple[None, dict[str, Any]]:
        pref = self.hub.prefs.get(child) or {}
        parent = pref.get("subagentOf")
        return (parent if isinstance(parent, str) and parent else None), pref

    def reassign_parent(self, old_parent: str, new_parent: str) -> int:
        """Update queued subagent callbacks when their parent session moves or unwinds."""
        if not old_parent or not new_parent or old_parent == new_parent:
            return 0
        moved = 0
        for entry in self._pending.values():
            if entry.get("parent") == old_parent:
                entry["parent"] = new_parent
                moved += 1
        if moved:
            self._save()
        return moved

    def prepare_prompt(self, child: str, *, sync_wait: bool, stop_after: bool = False) -> None:
        """Register before sending a prompt to `child`, so fast completions cannot race."""
        self._known_prompted.add(child)
        self._reported_this_prompt.discard(child)
        self._deferred.pop(child, None)
        if child in self._pending:
            self._pending.pop(child, None)
            self._save()
        if stop_after:
            self._stop_after.add(child)
        if sync_wait:
            self._sync[child] = asyncio.Event()
            self._sync_saw_result.discard(child)

    async def wait_sync(self, child: str, seconds: float, *,
                        is_disconnected: Callable[[], bool] | None = None) -> bool:
        """Wait up to `seconds` for `child` to finish its turn and any open background tasks."""
        ev = self._sync.get(child)
        start = time.time()
        seen_work = False
        while time.time() - start < seconds:
            if is_disconnected is not None and is_disconnected():
                return False
            if self.hub.quota_fallback.resuming(child) or self.hub.auto_resume.is_recovering(child):
                # Its turn hit quota or a transient crash and is being carried on automatically: keep waiting.
                seen_work = True
                await asyncio.sleep(0.5)
                continue
            working = self.hub.session_working(child)
            if working is None:                      # not running (any more)
                return True
            if working:
                seen_work = True
            elif child in self._sync_saw_result or seen_work or time.time() - start > 120:
                return True
            if ev is not None:
                ev.clear()
                try:
                    await asyncio.wait_for(ev.wait(), timeout=0.5)
                except asyncio.TimeoutError:
                    pass
            else:
                await asyncio.sleep(0.5)
        return False

    async def _stop_child(self, child: str) -> None:
        with contextlib.suppress(Exception):
            if self.hub.harnesses.has(child):
                await self.hub.harnesses.stop(child)
            else:
                await self.hub.stop_process(child)

    def abort_sync(self, child: str) -> None:
        """Synchronously release a sync waiter on call cancellation, handing off to async callbacks."""
        self._sync.pop(child, None)
        self._sync_saw_result.discard(child)
        self._deferred.pop(child, None)
        if not self.hub.session_working(child):
            _keep(asyncio.get_running_loop().create_task(self._deliver(child, {})))

    async def finish_sync(self, child: str, finished: bool) -> str | None:
        """End a synchronous wait. Returns the reply text if finished, or None to hand off to async callbacks."""
        async with self._lock(child):
            self._sync.pop(child, None)
            self._sync_saw_result.discard(child)
            self._deferred.pop(child, None)
            parent, _ = self._parent_of(child)
            if finished:
                key, text = await _last_reply_item(self.hub, child, include_error=True)
                if text:
                    self._mark_delivered(child, key, text)
                    self._pending.pop(child, None)
                    self._save()
                if child in self._stop_after:
                    self._stop_after.discard(child)
                    await self._stop_child(child)
                if parent:
                    _announce(self.hub, parent)
                return text or "（它没有给出回复）"
            # Timed out: if the child finished in the tiny window before we left _sync, deliver asynchronously.
            if not self.hub.session_working(child):
                _keep(asyncio.get_running_loop().create_task(self._deliver(child, {})))
            return None

    def on_result(self, child: str, event: dict[str, Any]) -> None:
        """Called whenever any hosted session finishes a turn (prompted or autonomous)."""
        parent, _ = self._parent_of(child)
        if not parent:
            return
        _announce(self.hub, parent)
        if self.hub.auto_resume.is_recovering(child):
            return                                  # auto-resume is retrying this transient failure
        ev = self._sync.get(child)
        if ev is not None:
            self._sync_saw_result.add(child)
            ev.set()
            return
        _keep(asyncio.get_running_loop().create_task(self._deliver(child, event)))

    def on_exit(self, child: str, event: dict[str, Any]) -> None:
        """Called whenever any hosted session exits."""
        parent, _ = self._parent_of(child)
        if not parent:
            return
        _announce(self.hub, parent)
        if self.hub.auto_resume.is_recovering(child):
            return                                  # auto-resume is restarting this crashed/OOM'd subagent
        if time.monotonic() - self._recovery_failed_at.get(child, 0.0) < 5.0:
            return                                  # notify_recovery_failed already escalated this exact exit
        ev = self._sync.get(child)
        if ev is not None:
            self._sync_saw_result.add(child)
            ev.set()
            return
        _keep(asyncio.get_running_loop().create_task(self._deliver_exit(child, event)))

    def notify_recovery_failed(self, child: str, reason: str) -> bool:
        """Escalates to the parent once bounded automatic subagent retries are exhausted."""
        parent, pref = self._parent_of(child)
        if not parent:
            return False
        self._deferred.pop(child, None)
        self._recovery_failed_at[child] = time.monotonic()
        ev = self._sync.get(child)
        if ev is not None:
            self._sync_saw_result.add(child)
            ev.set()
            return True
        label = "浏览器任务" if pref.get("browser") else "子代理"
        msg = f"[{label} {child[:8]} 遇到异常（{reason}），自动重试仍未能恢复；如需继续请用 subagent_send 接着发消息]"
        self._pending[child] = {
            "parent": parent, "header": "", "text": msg, "key": None,
            "is_exit_error": True, "attempts": 0, "next_at": 0.0, "created_at": time.time(),
        }
        self._save()
        self._wakeup.set()
        with contextlib.suppress(RuntimeError):
            _keep(asyncio.get_running_loop().create_task(self._deliver_pending(child)))
        return True

    async def _deliver_pending(self, child: str) -> None:
        async with self._lock(child):
            await self._attempt_send(child)

    def notify_interrupted(self, child: str) -> bool:
        """Queue a parent callback for a subagent that was cut off by an unexpected runner restart."""
        parent, pref = self._parent_of(child)
        if not parent:
            return False
        self._deferred.pop(child, None)
        if child not in self._pending:
            label = "浏览器任务" if pref.get("browser") else "子代理"
            msg = f"[{label} {child[:8]} 因服务意外重启而中断，未能完成这一轮；如需继续请用 subagent_send 接着发消息]"
            self._pending[child] = {
                "parent": parent, "header": "", "text": msg, "key": None,
                "is_exit_error": True, "attempts": 0, "next_at": time.time() + 2.0, "created_at": time.time(),
            }
        self._save()
        self._wakeup.set()
        return True

    async def _attempt_send(self, child: str) -> bool:
        """Try to deliver `self._pending[child]` once. Caller holds `self._lock(child)`."""
        entry = self._pending.get(child)
        if not entry or child in self._sync:
            return False
        if self.hub.delivery is None or self.hub.closing or self.hub.reload_ready.is_set():
            return False
        current_parent, _ = self._parent_of(child)
        parent = current_parent or entry["parent"]
        target = self.hub.final_handoff_target(parent)
        payload = f"{entry['header']}\n\n{entry['text']}" if entry.get("header") else str(entry["text"])
        prev = self._last_parent_msg.get(child)
        if prev is not None and self.hub.message_queued(prev[0], prev[1]):
            with contextlib.suppress(Exception):
                await self.hub.cancel_queued_message(prev[0], prev[1])
        msg_uuid = str(uuidlib.uuid4())
        self._in_flight.add(child)
        try:
            await self.hub.delivery.send(target, payload, [], msg_uuid)
        except Exception as exc:  # noqa: BLE001
            attempts = int(entry.get("attempts") or 0) + 1
            entry["attempts"] = attempts
            msg = str(exc).lower()
            permanent = any(marker in msg for marker in self.PERMANENT_ERRORS)
            if permanent or attempts >= self.MAX_ATTEMPTS:
                log.warning("subagent callback %s -> %s dropped after %d attempt(s): %s",
                            child[:8], target[:8], attempts, exc)
                self._pending.pop(child, None)
            else:
                delay = self.RETRY_DELAYS[min(attempts - 1, len(self.RETRY_DELAYS) - 1)]
                entry["next_at"] = time.time() + delay
                log.warning("subagent callback %s -> %s failed (attempt %d): %s; retrying in %.0fs",
                            child[:8], target[:8], attempts, exc, delay)
                self._wakeup.set()
            self._save()
            return False
        finally:
            self._in_flight.discard(child)
        self._last_parent_msg[child] = (target, msg_uuid)
        self._pending.pop(child, None)
        if not entry.get("is_exit_error"):
            self._mark_delivered(child, entry.get("key"), str(entry["text"]))
        self._save()
        _announce(self.hub, parent)
        return True

    def _last_result_ts(self, child: str) -> float:
        if self.hub.harnesses.has(child):
            drv = self.hub.harnesses.drivers.get(child)
            lr = drv.last_result if drv is not None else None
            return float((lr or {}).get("ts") or 0.0)
        proc = self.hub.get_hosted(child)
        lr = proc.last_result if proc is not None else None
        return float((lr or {}).get("ts") or 0.0)

    def _had_live_turn(self, child: str) -> bool:
        if child in self._known_prompted:
            return True
        if self.hub.harnesses.has(child):
            drv = self.hub.harnesses.drivers.get(child)
            if drv is None or not drv.alive or not drv.last_result:
                return False
            return float(drv.last_result.get("ts") or 0.0) >= float(drv.started_at or 0.0)
        proc = self.hub.get_hosted(child)
        if proc is None or not proc.alive or not proc.last_result:
            return False
        return float(proc.last_result.get("ts") or 0.0) >= float(proc.started_at or 0.0)

    async def _deliver(self, child: str, event: dict[str, Any], *, allow_monitor_only: bool = False) -> None:
        async with self._lock(child):
            if child in self._sync:
                return
            parent, pref = self._parent_of(child)
            if not parent:
                return
            # Still busy, queued, waiting on a permission prompt, or running open background tasks:
            # defer delivery until work ends (or, when only passive Monitor watchers remain, after a short grace window).
            state, _ = self.hub.session_work_detail(child)
            if state == "working" or (state == "monitor_only" and not allow_monitor_only):
                now = time.time()
                prev = self._deferred.get(child)
                self._deferred[child] = {
                    "since": float(prev.get("since") or now) if prev else now,
                    "last_result_at": now,
                    "monitor_only": state == "monitor_only",
                }
                self._save()
                return
            was_deferred = self._deferred.pop(child, None) is not None
            is_error = bool((event.get("result") or {}).get("isError"))
            key, text = await _last_reply_item(self.hub, child, include_error=is_error)
            if not text or self._is_delivered(child, key, text):
                if was_deferred:
                    self._save()
                return
            is_followup = child in self._reported_this_prompt
            label = "浏览器任务" if pref.get("browser") else "子代理"
            header = (f"[{label} {child[:8]} 后台任务完成后又更新了回复，最新结果如下]"
                      if is_followup else f"[{label} {child[:8]} 这一轮做完了，回复如下]")
            self._pending[child] = {
                "parent": parent, "header": header, "text": text, "key": key,
                "is_exit_error": False, "attempts": 0, "next_at": 0.0, "created_at": time.time(),
            }
            self._save()
            if child in self._stop_after:
                self._stop_after.discard(child)
                await self._stop_child(child)
            await self._attempt_send(child)

    async def _deliver_exit(self, child: str, event: dict[str, Any]) -> None:
        async with self._lock(child):
            self._deferred.pop(child, None)
            if child in self._sync or event.get("requested"):
                return
            parent, pref = self._parent_of(child)
            if not parent:
                return
            key, text = await _last_reply_item(self.hub, child, include_error=True)
            label = "浏览器任务" if pref.get("browser") else "子代理"
            code = event.get("code")
            abnormal = bool(event.get("duringTurn") or event.get("hadWork") or code not in (0, None))
            if abnormal:
                oom_hint = "，疑似内存不足被系统终止" if code in (-9, 137) else ""
                msg = f"[{label} {child[:8]} 进程异常退出（代码 {code}{oom_hint}），未能完成这一轮；如需继续请用 subagent_send 接着发消息]"
                if text and not self._is_delivered(child, key, text):
                    msg += f"\n\n退出前最后一段输出：\n{text}"
                self._pending[child] = {
                    "parent": parent, "header": "", "text": msg, "key": None,
                    "is_exit_error": True, "attempts": 0, "next_at": 0.0, "created_at": time.time(),
                }
                self._save()
                await self._attempt_send(child)
            elif text and not self._is_delivered(child, key, text):
                is_followup = child in self._reported_this_prompt
                header = (f"[{label} {child[:8]} 后台任务完成后又更新了回复，最新结果如下]"
                          if is_followup else f"[{label} {child[:8]} 这一轮做完了，回复如下]")
                self._pending[child] = {
                    "parent": parent, "header": header, "text": text, "key": key,
                    "is_exit_error": False, "attempts": 0, "next_at": 0.0, "created_at": time.time(),
                }
                self._save()
                await self._attempt_send(child)
            else:
                _announce(self.hub, parent)

    def _task_settled(self, last_task_event: float) -> bool:
        return last_task_event <= 0.0 or (time.monotonic() - last_task_event) >= self.TASK_SETTLE_SECONDS

    async def flush_due(self) -> None:
        """Deliver deferred completions once their background work ends (or passive monitors go quiet),
        retry due pending callbacks, and periodically sweep live subagents so no reply is ever stranded."""
        now_wall = time.time()
        for child, meta in list(self._deferred.items()):
            if child in self._sync or not self._parent_of(child)[0]:
                self._deferred.pop(child, None)
                continue
            state, last_task_ev = self.hub.session_work_detail(child)
            if state in ("idle", "stopped"):
                if self._task_settled(last_task_ev):
                    await self._deliver(child, {})
            elif state == "monitor_only":
                last_at = float(meta.get("last_result_at") or meta.get("since") or 0.0)
                if (now_wall - last_at) >= self.MONITOR_ONLY_DEFER_SECONDS and self._task_settled(last_task_ev):
                    await self._deliver(child, {}, allow_monitor_only=True)
        # Periodic safety-net sweep: catch any live subagent that finished a turn and is now idle
        # (or holding only a passive Monitor) with an undelivered reply.
        now_mono = time.monotonic()
        if now_mono - self._last_sweep >= self.SWEEP_INTERVAL:
            self._last_sweep = now_mono
            live_children = set(self.hub.hosted) | set(self.hub.harnesses.drivers)
            for child in live_children:
                if child in self._sync or child in self._pending or child in self._in_flight or child in self._deferred:
                    continue
                if self.hub.auto_resume.is_recovering(child):
                    continue
                parent, _ = self._parent_of(child)
                if not parent or not self._had_live_turn(child):
                    continue
                state, last_task_ev = self.hub.session_work_detail(child)
                if not self._task_settled(last_task_ev):
                    continue
                allow_mon = False
                if state == "monitor_only":
                    last_ts = self._last_result_ts(child)
                    if not last_ts or (now_wall - last_ts) < self.MONITOR_ONLY_DEFER_SECONDS:
                        continue
                    allow_mon = True
                elif state != "idle":
                    continue
                key, text = await _last_reply_item(self.hub, child, include_error=False)
                if text and not self._is_delivered(child, key, text):
                    log.info("subagent watcher sweep delivering missed reply %s -> %s (%s)",
                             child[:8], parent[:8], state)
                    await self._deliver(child, {}, allow_monitor_only=allow_mon)
        now = time.time()
        for child, entry in list(self._pending.items()):
            if float(entry.get("next_at") or 0.0) <= now:
                async with self._lock(child):
                    await self._attempt_send(child)

    async def loop(self) -> None:
        """Background retry loop (also flushes callbacks persisted before a runner restart)."""
        await asyncio.sleep(1.0)
        while True:
            try:
                await self.flush_due()
            except Exception:  # noqa: BLE001
                log.exception("subagent callback retry loop error")
            self._wakeup.clear()
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self._wakeup.wait(), timeout=2.0)


def _sync_wait_seconds(hub: Hub, session_id: str) -> float:
    """How long subagent_start / subagent_send may wait synchronously before handing off to async callbacks.

    Stays below the caller harness's own MCP tool-call timeout so the caller gets a clean async handoff
    instead of an MCP timeout that would discard a late synchronous reply.
    """
    harness = hub.harnesses.harness_of(session_id)
    spec = HARNESSES.get(harness) if harness else None
    if spec is not None:
        return max(10.0, min(float(WAIT), float(spec.mcp_tool_timeout - MCP_TIMEOUT_MARGIN)))
    return float(WAIT)


async def _reply_when_done(call: Call, child: str, wait: bool, label: str) -> str:
    """The child's reply once its turn ends: within the call, or later via SubagentWatcher."""
    watcher = call.hub.subagent_watcher
    if wait:
        budget = _sync_wait_seconds(call.hub, call.session_id)
        try:
            finished = await watcher.wait_sync(child, budget, is_disconnected=call.is_disconnected)
        except BaseException:
            watcher.abort_sync(child)
            raise
        text = await watcher.finish_sync(child, finished)
        if text is not None:
            return text
    return f"{label} {child[:8]} 还在做（可能在等用户批准）。做完后它的回复会作为一条消息发给你，不用反复查。"


async def _start_child(call: Call, harness: str, text: str, label: str, *, mode: str | None, model: str | None = None,
                       effort: str | None = None, directory: str | None = None, browser: bool = False,
                       sync_wait: bool = True, stop_after: bool = False) -> str:
    hub = call.hub
    if (hub.prefs.get(call.session_id) or {}).get("subagentOf"):
        raise ToolError("子代理里不能再开子代理")
    cwd = os.path.realpath(os.path.expanduser(str(directory or call.cwd() or hub.cfg.workspace_root)))
    if not os.path.isdir(cwd):
        raise ToolError(f"目录不存在：{cwd}")
    try:
        if harness == "claude":
            proc = await hub.create_session(cwd, model=model, permission_mode=mode, effort=effort, browser=browser)
            child = proc.session_id
        else:
            child = str((await hub.harnesses.create(harness, cwd, model=model, effort=effort, mode=mode)).session_id)
    except Exception as exc:  # noqa: BLE001 - why the harness could not start, for the agent
        raise ToolError(f"{harness} 没能启动：{exc}") from None
    hub.prefs.remember(child, startedBy=call.session_id, subagentOf=call.session_id, subagentTask=label[:200],
                       browser="1" if browser else None)
    with contextlib.suppress(ToolError):
        await call.api("POST", f"/v1/sessions/{child}/rename", {"title": label[:60]})
    hub.subagent_watcher.prepare_prompt(child, sync_wait=sync_wait, stop_after=stop_after)
    try:
        if harness == "claude":
            await hub.delivery.send_new(proc, text, [], str(uuidlib.uuid4()))
        else:
            await hub.delivery.send(child, text, [], str(uuidlib.uuid4()))
    except Exception:
        if sync_wait:
            await hub.subagent_watcher.finish_sync(child, False)
        raise
    _announce(hub, call.session_id)
    return child


async def subagent_start(call: Call, a: dict[str, Any]) -> str:
    hub = call.hub
    task = str(a.get("task") or "").strip()
    harness = str(a.get("harness") or "claude")
    if not task:
        raise ToolError("task 不能为空")
    if harness != "claude" and harness not in HARNESSES:
        raise ToolError(f"harness 是 {'、'.join(HARNESS_IDS)} 之一")
    effort = _parse_effort(harness, a.get("effort"))
    # As permissive as the caller: its mode's tier, in the target harness's own mode for that tier.
    caller = call.session_id
    if hub.harnesses.has(caller):
        summary = hub.harnesses.summary(caller)
    else:                                       # Claude Code: its mode now is in the running process's state
        summary = {**hub.session_summary(caller), "permissionMode": (hub.session_state(caller) or {}).get("permissionMode")}
    mode = hub._closest_mode(harness, hub._mode_tier(caller, summary))
    wait = a.get("wait", True) is not False
    text = SUBAGENT_PREFACE.format(name=_harness_name(hub, caller), caller=caller[:8], task=task)
    model = await _check_model(call, harness, a.get("model"))
    child = await _start_child(call, harness, text, task, mode=mode, model=model,
                               effort=effort, directory=a.get("directory"), sync_wait=wait)
    reply = await _reply_when_done(call, child, wait, "子代理")
    return f"子代理 {child[:8]}（{_harness_name(hub, child)}）：\n\n{reply}\n\n（接着跟它说话用 subagent_send，agent_id={child[:8]}）"


async def subagent_send(call: Call, a: dict[str, Any]) -> str:
    hub = call.hub
    child = hub.final_handoff_target(await call.resolve(a.get("agent_id")))
    owner = (hub.prefs.get(child) or {}).get("subagentOf")
    if not owner or hub.final_handoff_target(owner) != hub.final_handoff_target(call.session_id):
        raise ToolError("这不是你开的子代理（用 subagent_start 开的才行）")
    text = str(a.get("message") or "").strip()
    if not text:
        raise ToolError("message 不能为空")
    wait = a.get("wait", True) is not False
    was_working = bool(hub.session_working(child))
    hub.subagent_watcher.prepare_prompt(child, sync_wait=wait)
    try:
        await hub.delivery.send(child, FOLLOW_UP.format(name=_harness_name(hub, call.session_id), caller=call.session_id[:8], text=text),
                                [], str(uuidlib.uuid4()))
    except Exception:
        if wait:
            await hub.subagent_watcher.finish_sync(child, False)
        raise
    _announce(hub, call.session_id)
    if not wait and was_working:
        queued = len((hub.session_state(child) or {}).get("queue") or ())
        q_hint = f"（当前排队 {queued} 条）" if queued else ""
        return f"子代理 {child[:8]}（{_harness_name(hub, child)}）：\n\n消息已加入排队{q_hint}；它完成当前这一轮后会自动合并处理，全部完成后回复会作为一条消息发给你。"
    reply = await _reply_when_done(call, child, wait, "子代理")
    return f"子代理 {child[:8]}（{_harness_name(hub, child)}）：\n\n{reply}"


# ---- bound local computer nodes (nodes.py) --------------------------------------------------

def _session_cwd(call: Call) -> Path:
    summary = call.hub.session_summary(call.session_id) or {}
    cwd = summary.get("cwd")
    return Path(cwd) if cwd else call.hub.cfg.workspace_root


def _resolve_server_path(call: Call, raw: str, *, for_write: bool = False) -> Path:
    p = Path(os.path.expanduser(raw.strip()))
    if not p.is_absolute():
        p = _session_cwd(call) / p
    resolved = Path(os.path.realpath(p))
    allowed_roots = [
        Path(os.path.realpath(call.hub.cfg.workspace_root)),
        Path(os.path.realpath(_session_cwd(call))),
        Path(os.path.realpath("/tmp")),
        Path(os.path.realpath(call.hub.cfg.state_dir / "node_pulls")),
    ]
    if not for_write:
        allowed_roots.extend([
            Path(os.path.realpath(call.hub.cfg.state_dir / "shared")),
            Path(os.path.realpath(call.hub.cfg.state_dir / "uploads")),
        ])
    for root in allowed_roots:
        if resolved == root or root in resolved.parents:
            return resolved
    raise ToolError(f"服务器路径超出允许范围：{raw}")


async def node_info(call: Call, a: dict[str, Any]) -> str:
    nodes = call.hub.nodes.session_nodes(call.session_id)
    if not nodes:
        return "当前会话尚未连接任何本地电脑节点。若需要操控用户的个人电脑，请提醒用户在本会话中点击「本地电脑」生成配对码并连接。"
    lines = ["当前会话已连接的本地电脑节点："]
    for live in nodes:
        dirs = "、".join(live.dirs) if live.dirs else "（尚未授权目录，等待用户在电脑端添加）"
        note = f" | 备注：{live.note}" if live.note else ""
        lines.append(f"- {live.name} (id={live.node_id}, os={live.os_name or live.platform}, 权限={live.mode}, 允许目录={dirs}{note})")
    lines.append("\n注意：本地电脑与服务器不在同一磁盘，且用户可随时断开；传文件请用 node_push / node_pull，执行命令用 node_exec。")
    return "\n".join(lines)


async def node_exec(call: Call, a: dict[str, Any]) -> str:
    try:
        res = await call.hub.nodes.exec_command(
            call.session_id,
            command=str(a.get("command") or ""),
            cwd=str(a.get("cwd") or ""),
            timeout=int(a.get("timeout") or 120),
            node_ref=str(a.get("node") or "") or None,
        )
    except NodeError as exc:
        raise ToolError(str(exc)) from None
    head = f"[本地节点 {res['node']}] exit={res['exitCode']}"
    if res.get("killed"):
        head += " (已终止)"
    if res.get("riskReason"):
        head += f" | 风控({res['risk']}): {res['riskReason']}"
    body = (res.get("output") or "").strip()
    if len(body) > 24000:
        body = body[:8000] + "\n... [中间输出已截断] ...\n" + body[-12000:]
    return f"{head}\n\n{body}" if body else f"{head}\n（无输出）"


async def node_push(call: Call, a: dict[str, Any]) -> str:
    src = _resolve_server_path(call, str(a.get("server_path") or ""), for_write=False)
    dest = str(a.get("node_path") or "").strip()
    if not dest:
        raise ToolError("node_path 不能为空")
    try:
        res = await call.hub.nodes.push_file(
            call.session_id, server_path=src, dest_path=dest,
            node_ref=str(a.get("node") or "") or None,
        )
    except NodeError as exc:
        raise ToolError(str(exc)) from None
    return f"已推送到 {res['node']}:{res['destPath']}（{res['size']} 字节，sha256={res['sha256'][:12]}）"


async def node_pull(call: Call, a: dict[str, Any]) -> str:
    src = str(a.get("node_path") or "").strip()
    if not src:
        raise ToolError("node_path 不能为空")
    raw_dest = str(a.get("server_path") or "").strip()
    if not raw_dest:
        base_name = os.path.basename(src.replace("\\", "/").rstrip("/"))
        if base_name in ("", ".", "..") or any(ord(c) < 32 for c in base_name):
            base_name = f"file-{uuidlib.uuid4().hex[:6]}"
        dest = call.hub.cfg.state_dir / "node_pulls" / call.session_id[:12] / base_name
    else:
        dest = _resolve_server_path(call, raw_dest, for_write=True)
    try:
        res = await call.hub.nodes.pull_file(
            call.session_id, node_path=src, server_dest=dest,
            node_ref=str(a.get("node") or "") or None,
        )
    except NodeError as exc:
        raise ToolError(str(exc)) from None
    return f"已从 {res['node']} 拉取到服务器：{res['serverPath']}（{res['size']} 字节，sha256={str(res['sha256'])[:12]}）"


_SESSION_ID = {"type": "string", "description": "会话 ID（可以只写前 8 位）"}
_EFFORT = {
    "type": "string",
    "enum": list(ALL_EFFORTS),
    "description": "思考强度（可选）：claude 支持 low/medium/high/xhigh/max；codex 支持 minimal/low/medium/high/xhigh；"
                   "dsh 支持 off/low/high/max；mcode 的可用档位见 model_list；antigravity/gemini 思考档位含在 model 名里",
}


async def _memory(call: Call, args: dict[str, Any], op: str) -> str:
    memory = call.hub.memory
    sid, cwd = call.session_id, call.cwd()
    scope, ident = args.get("scope"), args.get("id")
    try:
        if op == "write":
            return memory.write(sid, cwd, scope or "project", args["title"], args["content"])
        if op == "delete":
            if not isinstance(ident, str) or not memory.delete(sid, cwd, ident):
                raise ToolError("找不到这条记忆")
            return "已删除"
        rows = memory.rows(sid, cwd, scope)
        if op == "read":
            for row in rows:
                if row["id"] == ident:
                    return json.dumps(row, ensure_ascii=False)
            raise ToolError("找不到这条记忆")
        query = str(args.get("query", "")).casefold()
        offset = max(0, int(args.get("offset", 0)))
        found = [r for r in rows if query in (r["title"] + "\n" + r["content"]).casefold()]
        return json.dumps({"total": len(found), "items": [{**r, "content": r["content"][:240]}
                          for r in found[offset:offset+20]]}, ensure_ascii=False)
    except (ValueError, TypeError) as exc:
        raise ToolError(str(exc)) from None


_SCOPE = {"type": "string", "enum": ["user", "project", "session"]}
_MEMORY_ID = {"id": {"type": "string"}}


async def compact(call: Call, args: dict[str, Any]) -> str:
    summary = args.get("summary", "")
    if not isinstance(summary, str) or len(summary) > 32000:
        raise ToolError("摘要应为不超过 32000 字的文本")
    return call.hub.compact.enqueue(call.session_id, summary.strip())


async def history_search_tool(call: Call, args: dict[str, Any]) -> str:
    try:
        return await search_history(call.hub, call.session_id, args)
    except HistoryError as exc:
        raise ToolError(str(exc)) from None


async def history_read_tool(call: Call, args: dict[str, Any]) -> str:
    try:
        return await read_history(call.hub, call.session_id, args)
    except HistoryError as exc:
        raise ToolError(str(exc)) from None


TOOLS: list[Tool] = [
    Tool("compact", "请求在本轮结束后压缩上下文。优先使用原生命令，未提供时用摘要在同一工具接续。"
         "建议提供摘要，保留用户目标、约束、进展、文件和待办。不要重复请求。",
         {"summary": {"type": "string"}}, compact, group="compact", label="压缩当前会话"),
    Tool("memory_search", "在可见记忆中搜索标题和正文，省略关键词列出全部，每页 20 条。",
         {"scope": _SCOPE, "query": {"type": "string"}, "offset": {"type": "integer", "minimum": 0}},
         lambda c, a: _memory(c, a, "search"), read_only=True, group="memory", label="搜索记忆"),
    Tool("memory_read", "按 ID 读取完整共享记忆。", _MEMORY_ID,
         lambda c, a: _memory(c, a, "read"), required=("id",), read_only=True, group="memory", label="读取记忆"),
    Tool("memory_write", "按范围和标题新建或更新共享记忆，默认 project。user 对所有项目可见。",
         {"scope": _SCOPE, "title": {"type": "string"}, "content": {"type": "string"}},
         lambda c, a: _memory(c, a, "write"), required=("title", "content"), group="memory", label="写入记忆"),
    Tool("memory_delete", "按 ID 删除一条共享记忆。", _MEMORY_ID,
         lambda c, a: _memory(c, a, "delete"), required=("id",), group="memory", label="删除记忆"),
    Tool("model_list",
         "列出各个工具（harness）当前可用的模型 ID 和默认模型，给 subagent_start / session_new 的 model 参数用。"
         "不写 harness 就列出全部。",
         {"harness": {"type": "string", "enum": list(HARNESS_IDS), "description": "只看这个工具的（可选）"}},
         model_list, read_only=True, group="models", label="列出可用模型"),
    Tool("subagent_start",
         "开一个子代理：用指定的工具（claude=Claude Code、codex、dsh=DeepSeek Harness、gemini=Gemini CLI、antigravity、mcode=MiniMax Code）"
         "开一个会话替你做一件事，等它这一轮做完把回复交给你。它显示在你的子代理列表里，权限和你一样宽松。"
         "之后用 subagent_send 接着跟它说话。最多同步等待数分钟；超过或 wait=false 时先返回，做完后它的回复作为一条消息发给你。"
         "网页操作请直接使用已挂载的 browser 工具，不要用 subagent_start 开浏览器子代理。",
         {"task": {"type": "string", "description": "交给它的事，写清楚背景、要求和要交回什么"},
          "harness": {"type": "string", "enum": list(HARNESS_IDS), "description": "用哪个工具（默认 claude）"},
          "model": {"type": "string", "description": "模型 ID，用 model_list 查各工具可用的 ID；不确定就不写（用该工具的默认模型），不要猜"},
          "effort": _EFFORT,
          "directory": {"type": "string", "description": "工作目录（默认是你的）"},
          "wait": {"type": "boolean", "description": "是否等它做完（默认 true）"}},
         subagent_start, required=("task",), group="subagents", label="启动子代理"),
    Tool("subagent_send", "给你用 subagent_start 开的子代理发一条消息（接着交流），等它这一轮做完把回复交给你（规则同 subagent_start）。",
         {"agent_id": {"type": "string", "description": "subagent_start 返回的 agent_id"},
          "message": {"type": "string"}, "wait": {"type": "boolean", "description": "是否等它做完（默认 true）"}},
         subagent_send, required=("agent_id", "message"), group="subagents", label="向子代理发消息"),
    Tool("send_file",
         "把文件发给用户：图片、PDF、文档、表格、任何文件都行，会显示在用户的对话里（图片直接显示，其他文件可以点开查看或下载）。"
         "交付文件时用它保留副本，不要只在回复里写路径、sandbox: 或 file:// 链接。",
         {"path": {"type": "string", "description": "文件路径（相对路径按你的工作目录算）"},
          "paths": {"type": "array", "items": {"type": "string"}, "description": "一次发多个文件时用"},
          "caption": {"type": "string", "description": "附一句说明（可选）"}},
         send_file, group="files", label="发送文件给用户"),
    Tool("note_write",
         "给用户写一条便签：持续显示在网页顶栏的浮动便签小窗口里，不会随聊天滚走或被后续上下文覆盖。"
         "适合放需要用户反复对照看的短信息（例如待选项、重要结论、操作步骤、端口/命令备忘等），可以建多条，每条建议精炼在几百字以内。"
         "传 id 可更新已有便签。",
         {"content": {"type": "string", "description": "便签正文（支持 Markdown，建议精炼在几百字以内）"},
          "title": {"type": "string", "description": "便签标题（可选，简短概括主题）"},
          "id": {"type": "string", "description": "要更新的已有便签 ID；不传则新建一条"},
          "color": {"type": "string", "enum": list(NOTE_COLORS), "description": "色标（默认 amber；amber=重点，sage=完成/参考，slate=参数/信息，rose=注意/警告）"}},
         note_write, required=("content",), group="notes", label="新建或更新便签"),
    Tool("note_list", "列出当前会话写给用户的便签（all 为真时列出所有会话的便签），含 ID、标题和内容。",
         {"all": {"type": "boolean"}}, note_list, read_only=True, group="notes", label="列出便签"),
    Tool("note_delete", "删除一条不再需要给用户展示的便签。",
         {"id": {"type": "string", "description": "note_write 或 note_list 返回的便签 ID"}},
         note_delete, required=("id",), group="notes", label="删除便签"),
    Tool("task_status_set",
         "设置当前会话的任务状态：working（工作中）、completed（已完成）或 interrupted（未完成而中断），必须填写理由。"
         "每次将状态设为 completed（已完成），都必须通过 checklist_completions 把验收标准清单里的每一条重新说明一遍：这一次的成果是怎样满足它的、证据是什么；"
         "之前答过的不算数，漏答或留空会被拒绝；"
         "当状态为 interrupted（未完成而中断）超过设定时间（默认 15 分钟）且用户未发来新消息时，系统会自动发一次提醒，提示重新确认是否值得中断（不会重复发送）。",
         {"status": {"type": "string", "enum": list(TASK_STATUSES),
                     "description": "任务状态：working（工作中）、completed（已完成）、interrupted（未完成而中断）"},
          "reason": {"type": "string", "description": "必填：设置该状态的具体理由"},
          "checklist_completions": {
              "type": "array",
              "description": "当 status=completed 时必填：对验收标准清单的每一条，说明这一次是怎样满足的（每一条都要有非空说明，漏答无法标记完成）",
              "items": {
                  "type": "object",
                  "properties": {
                      "id": {"type": "string", "description": "验收标准 ID（来自 task_checklist_list）"},
                      "how": {"type": "string", "description": "必填：这一次是怎样满足这条标准的，以及证据"},
                  },
                  "required": ["id", "how"],
              },
          }},
         task_status_set, required=("status", "reason"), group="task_status", label="设置任务状态"),
    Tool("task_status_get",
         "查看当前会话（或指定会话）的任务状态、理由、checklist 完成说明及更新时间。",
         {"session_id": {**_SESSION_ID, "description": "查看别的会话时写它的 ID；不写就是你自己"}},
         task_status_get, read_only=True, group="task_status", label="查看任务状态"),
    Tool("task_checklist_list",
         "查看当前会话（或指定会话）的验收标准清单：每次把任务标为已完成都要逐条核对的通用标准（默认含不可删改的「信息真实性核对」）。",
         {"session_id": {**_SESSION_ID, "description": "查看别的会话时写它的 ID；不写就是你自己"}},
         task_checklist_list, read_only=True, group="task_status", label="查看验收清单"),
    Tool("task_checklist_add",
         "新增一条验收标准。它是通用标准：此后每一次把任务标为已完成都要核对它，所以只写值得每次都检查的要求"
         "（例如「界面改动在浏览器里实测过」），不要写只属于某个任务的步骤或待办（那些写在 reason 和工作记录里）。",
         {"title": {"type": "string", "description": "标准的名称（简短明确）"},
          "description": {"type": "string", "description": "具体要求：怎样算满足（可选）"},
          "id": {"type": "string", "description": "自定义项目 ID（可选，仅限字母数字下划线短横线；不填自动生成如 c1、c2）"}},
         task_checklist_add, required=("title",), group="task_status", label="新增验收标准"),
    Tool("task_checklist_update",
         "修改一条自己加的验收标准（按 id 改名称或要求；默认标准不能修改）。",
         {"id": {"type": "string", "description": "验收标准 ID（来自 task_checklist_list）"},
          "title": {"type": "string", "description": "新的标题（可选）"},
          "description": {"type": "string", "description": "新的具体标准或要求（可选）"}},
         task_checklist_update, required=("id",), group="task_status", label="修改验收标准"),
    Tool("task_checklist_remove",
         "删除一条自己加的、不再适合作为通用标准的验收标准（默认标准不能删除）。不要为了通过某一次验收而删除标准。",
         {"id": {"type": "string", "description": "验收标准 ID（来自 task_checklist_list）"}},
         task_checklist_remove, required=("id",), group="task_status", label="删除验收标准"),
    Tool("node_info",
         "查看当前会话绑定了哪些在线的本地电脑节点（OS、允许目录白名单、权限模式、备注）。"
         "本地电脑与服务器环境不同且用户可随时断开；未绑定时无法操控用户电脑。",
         {}, node_info, read_only=True, group="nodes", label="查看本地电脑状态"),
    Tool("node_exec",
         "在当前会话绑定的本地电脑节点上执行命令（工作目录必须在节点允许的白名单目录内；受权限模式与风险检查约束，高风险或 ask 模式下会等用户审批）。",
         {"command": {"type": "string", "description": "要在本地电脑执行的命令"},
          "cwd": {"type": "string", "description": "本地电脑上的工作目录（不填默认使用节点第一个允许目录）"},
          "timeout": {"type": "integer", "description": "超时秒数（默认 120，最大 600）"},
          "node": {"type": "string", "description": "当绑定了多个节点时，指定节点名或 ID 前缀"}},
         node_exec, required=("command",), group="nodes", label="在本地电脑执行命令"),
    Tool("node_push",
         "把 Riesz Manager 服务器上的文件推送到当前会话绑定的本地电脑节点（支持大文件流式传输与 SHA-256 校验，目标路径须在节点允许目录内）。",
         {"server_path": {"type": "string", "description": "服务器上的源文件路径（相对路径按当前会话工作目录算）"},
          "node_path": {"type": "string", "description": "本地电脑上的目标路径（绝对路径，或相对于节点首个允许目录的相对路径）"},
          "node": {"type": "string", "description": "当绑定了多个节点时，指定节点名或 ID 前缀"}},
         node_push, required=("server_path", "node_path"), group="nodes", label="推送文件到本地电脑"),
    Tool("node_pull",
         "从当前会话绑定的本地电脑节点拉取文件（如截图、日志、构建产物）到服务器，返回服务器保存路径（随后可读取或用 send_file 发给用户）。",
         {"node_path": {"type": "string", "description": "本地电脑上的源文件路径（须在节点允许目录内）"},
          "server_path": {"type": "string", "description": "保存到服务器的路径（可选，不填则保存到临时拉取目录并返回完整路径）"},
          "node": {"type": "string", "description": "当绑定了多个节点时，指定节点名或 ID 前缀"}},
         node_pull, required=("node_path",), group="nodes", label="从本地电脑拉取文件"),
    Tool("schedule_add",
         "定时唤醒：到点时 Riesz Manager 给会话（默认是你自己所在的会话）发一条消息，会话没在运行就先启动它。"
         "定时保存在 Riesz Manager 里，重启、空闲关闭后都有效，且不阻塞主会话。at（每天几点）、every（每隔多久）和 after（多久后触发一次并自动删除）三选一。",
         {"message": {"type": "string", "description": "到点时发的消息；其中的 {now} 会换成当时的时间"},
          "at": {"type": "array", "items": {"type": "string"}, "description": "每天的时间，如 [\"09:00\", \"21:30\"]"},
          "days": {"type": "array", "items": {"type": "string", "enum": list(DAYS)}, "description": "只在这几天（配合 at）"},
          "every": {"type": "string", "description": "每隔多久循环一次，如 \"30m\"、\"2h\"（至少 5m）"},
          "after": {"type": "string", "description": "多久后触发一次并自动删除，如 \"8m\"、\"1h\"（至少 1m）"},
          "jitter": {"type": "string", "description": "随机推迟最多这么久，如 \"10m\""},
          "catch_up": {"type": "boolean", "description": "错过了（比如机器关着）是否补发一次"},
          "name": {"type": "string", "description": "给这个定时起的名字"},
          "tz": {"type": "string", "description": "时区，如 America/New_York（默认机器的时区）"},
          "session_id": {**_SESSION_ID, "description": "唤醒别的会话时写它的 ID；不写就是你自己"}},
         schedule_add, required=("message",), group="schedules", label="创建定时唤醒"),
    Tool("schedule_list", "列出你所在会话的定时（all 为真时列出所有会话的）。",
         {"all": {"type": "boolean"}}, schedule_list, read_only=True, group="schedules", label="列出定时唤醒"),
    Tool("schedule_change", "暂停（pause）、恢复（resume）、立即触发一次（run）或删除（remove）一个定时。",
         {"id": {"type": "string", "description": "schedule_list 列出的定时 ID"},
          "action": {"type": "string", "enum": list(SCHEDULE_ACTIONS)}},
         schedule_change, required=("id", "action"), group="schedules", label="修改或删除定时"),
    Tool("session_list",
         "列出正在运行或设为常驻的会话（all 为真时列出最近的所有会话），包括用的是哪个工具。"
         "传 directory 或 query 时自动在全部历史会话中过滤（不含子代理）。",
         {"all": {"type": "boolean", "description": "为真时列出最近的所有会话（默认仅列运行中/常驻）"},
          "directory": {"type": "string", "description": "按工作目录过滤（支持绝对路径或目录子串，匹配该目录及子目录）"},
          "query": {"type": "string", "description": "按标题、目录、工具名或会话 ID 关键词过滤（不区分大小写）"},
          "limit": {"type": "integer", "description": "最多返回条数（默认 50，上限 200）"}},
         session_list, read_only=True, group="sessions", label="列出会话"),
    Tool("session_send", "给另一个会话发一条消息（它没在运行会先启动）。不等回复；之后用 session_reply 查看。",
         {"session_id": _SESSION_ID, "message": {"type": "string"}}, session_send, required=("session_id", "message"),
         group="sessions", label="向其他会话发消息"),
    Tool("session_reply", "查看另一个会话的状态和它最后一条回复。",
         {"session_id": _SESSION_ID}, session_reply, required=("session_id",), read_only=True,
         group="sessions", label="查看其他会话回复"),
    Tool("history_search",
         "检索或浏览完整对话历史记录（默认查你自己所在的当前会话，自动涵盖上下文压缩前及跨工具交接前的全部历史轮次；"
         "传 session_id 可查其他会话，传 subagent_id 可查子代理过程，subagent_id='list' 列出全部子代理）。"
         "不传 query 时列出按轮次编号的对话目录概览；传 query 或 tool_name 时全文检索并返回匹配的轮次号、记录号与 tool_id。",
         {"query": {"type": "string", "description": "要搜索的关键词或正则（不传则列出对话轮次概览目录）"},
          "regex": {"type": "boolean", "description": "是否把 query 当作正则表达式（默认 false，不区分大小写）"},
          "scope": {"type": "string", "enum": list(HISTORY_SCOPES),
                    "description": "检索范围：all（默认）、user、assistant、tool、thinking 或 compact"},
          "tool_name": {"type": "string", "description": "仅检索名称包含该子串的工具调用（如 Bash、Edit）"},
          "include_thinking": {"type": "boolean", "description": "在 scope=all 时是否同时检索模型的思考过程（默认 false）"},
          "from_turn": {"type": "integer", "description": "起始轮次编号（从 1 开始；支持负数如 -20 表示倒数第 20 轮）"},
          "to_turn": {"type": "integer", "description": "结束轮次编号（支持负数如 -1 表示最后一轮）"},
          "limit": {"type": "integer", "description": "最多返回条数（默认 20，上限 100）"},
          "offset": {"type": "integer", "description": "分页偏移量（默认 0）"},
          "session_id": {**_SESSION_ID, "description": "查其他会话时填它的 ID（可选；不填默认查当前会话完整交接链）"},
          "subagent_id": {"type": "string", "description": "查子代理历史时填子代理 ID 或 toolUseId；填 'list' 列出该会话全部子代理"}},
         history_search_tool, read_only=True, group="history", label="检索会话历史"),
    Tool("history_read",
         "读取会话（默认当前会话，含压缩前与跨工具交接前历史）或子代理中指定轮次、单条记录或单个工具调用的完整原文。"
         "可按 turn（如 12 或 -1）、from_turn/to_turn、item（记录号）或 tool_id（完整工具参数与未截断输出）精确读取，"
         "超长内容支持用 char_offset 分段翻页读取。",
         {"turn": {"type": "integer", "description": "要读取的轮次编号（从 1 开始；负数如 -1 表示最新一轮）"},
          "from_turn": {"type": "integer", "description": "连续读取的起始轮次编号"},
          "to_turn": {"type": "integer", "description": "连续读取的结束轮次编号"},
          "item": {"type": "integer", "description": "按单条记录编号精确读取（来自 history_search 返回的记录 #I）"},
          "tool_id": {"type": "string", "description": "按 tool_id 读取单次工具调用的完整输入参数与完整输出"},
          "include_tools": {"type": "boolean", "description": "读取轮次时是否包含工具调用与输出（默认 true；设 false 仅看纯对话文本）"},
          "include_thinking": {"type": "boolean", "description": "是否包含模型的思考过程（默认 false）"},
          "tool_output_chars": {"type": "integer", "description": "读取整轮时单次工具输出内联显示字数上限（默认 2000，上限 100000）"},
          "char_offset": {"type": "integer", "description": "超长输出分段读取的起始字符偏移（默认 0）"},
          "max_chars": {"type": "integer", "description": "本次最多返回字符数（默认 30000，上限 100000）"},
          "session_id": {**_SESSION_ID, "description": "读其他会话时填它的 ID（可选；不填默认读当前会话）"},
          "subagent_id": {"type": "string", "description": "读子代理历史时填子代理 ID 或 toolUseId"}},
         history_read_tool, read_only=True, group="history", label="读取会话历史详情"),
    Tool("session_new", "开一个独立的新会话（和用户在网页上开的一样，显示在会话列表里，不是你的子代理），发给它第一条消息。"
                        "要别的工具替你做事并把结果交回来，用 subagent_start。",
         {"message": {"type": "string", "description": "第一条消息"},
          "directory": {"type": "string", "description": "工作目录（默认是你自己的）"},
          "harness": {"type": "string", "enum": list(HARNESS_IDS),
                      "description": "用哪个工具（默认 claude，即 Claude Code）"},
          "model": {"type": "string", "description": "模型 ID，用 model_list 查；不确定就不写（用默认模型），不要猜"},
          "effort": _EFFORT,
          "keep_running": {"type": "boolean", "description": "设为常驻（空闲时不关闭）"}},
         session_new, required=("message",), group="sessions", label="开启独立新会话"),
]
BY_NAME = {t.name: t for t in TOOLS}


def build_instructions(enabled_tools: list[Tool], *, browser_enabled: bool = True) -> str:
    """Assemble MCP instructions mentioning only currently enabled tool groups."""
    active_groups = {t.group for t in enabled_tools}
    parts = [g.instruction for g in TOOL_GROUPS if g.id in active_groups]
    body = BASE_INSTRUCTION
    if parts:
        body += "这里的工具可以：" + "；".join(parts) + "。"
    if browser_enabled:
        body += BROWSER_INSTRUCTION
    return body


INSTRUCTIONS = build_instructions(TOOLS, browser_enabled=True)


def listing(tool_settings: Any = None, *, browser_enabled: bool = True) -> dict[str, Any]:
    enabled = [t for t in TOOLS if tool_settings is None or tool_settings.is_tool_enabled(t.name)]
    return {
        "name": SERVER_NAME,
        "instructions": build_instructions(enabled, browser_enabled=browser_enabled),
        "tools": [t.spec() for t in enabled],
    }


async def run(hub: Hub, session_id: str, name: str, args: Any, *,
              is_disconnected: Callable[[], bool] | None = None) -> dict[str, Any]:
    """An MCP tools/call result: {"content": [{"type": "text", "text"}], "isError"}."""
    tool = BY_NAME.get(name)
    try:
        if tool is None:
            raise ToolError(f"没有这个工具：{name}")
        settings = getattr(hub, "tool_settings", None)
        if settings is not None and not settings.is_tool_enabled(name):
            raise ToolError(f"工具 {name} 已在 Riesz Manager 设置中被关闭")
        if not isinstance(args, dict):
            raise ToolError("参数要是一个对象")
        missing = [k for k in tool.required if args.get(k) in (None, "")]
        if missing:
            raise ToolError("缺少参数：" + "、".join(missing))
        text = await tool.run(Call(hub, session_id, Api(hub), is_disconnected=is_disconnected), args)
        error = False
    except ToolError as exc:
        text, error = str(exc), True
    return {"content": [{"type": "text", "text": text}], "isError": error}
