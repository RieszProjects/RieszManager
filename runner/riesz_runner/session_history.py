"""Unified conversation history search and reading across harnesses, compactions, handoffs, and subagents.

Riesz Manager already normalizes every harness's transcript into display items (`user`, `assistant`,
`command`, `output`, `bash`, `notice`, `compact`, `interrupted`) and preserves pre-handoff items in
`<state_dir>/handoff/<sid>.json` (Claude) or `<state_dir>/harness/<sid>.imported.json` (other drivers).
Native CLI sessions after compaction or cross-harness handoff only keep a lossy summary or excerpt in
their model context. This module exposes fast, non-blocking search, turn outlines, and full-detail
reading over the complete merged record (including subagent transcripts) to every hosted session.
"""

from __future__ import annotations

import asyncio
import json
import re
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from . import codex_subagents
from .drivers.jsonrpc import JsonRpcError, PeerClosed
from .handoff import HARNESS_NAMES
from .harnesses import _shown
from .memory import split_context
from .process import ControlError
from .session_ids import SESSION_ID_RE

if TYPE_CHECKING:
    from .hub import Hub

MIN_PREFIX = 6
SCOPES = ("all", "user", "assistant", "tool", "thinking", "compact")

# Bounded worker-thread cache for large on-disk JSON item lists (e.g. 60+ MB `.imported.json`),
# avoiding repeated decoding across back-to-back `history_search` and `history_read` calls.
_CACHE_LOCK = threading.Lock()
_CACHE_MAX_ENTRIES = 2
_CACHE_MAX_FILE_BYTES = 96 * 1024 * 1024
_CACHE_TTL_SECONDS = 300.0
_DISK_CACHE: OrderedDict[str, tuple[int, int, float, list[dict[str, Any]]]] = OrderedDict()

_REVERSE_HARNESS = {v.lower(): k for k, v in HARNESS_NAMES.items()}


class HistoryError(Exception):
    """User/agent-facing error raised by history lookup or parameter validation."""


def _evict_expired(now: float) -> None:
    stale = [k for k, (_, _, ts, _) in _DISK_CACHE.items() if now - ts > _CACHE_TTL_SECONDS]
    for k in stale:
        _DISK_CACHE.pop(k, None)
    while len(_DISK_CACHE) > _CACHE_MAX_ENTRIES:
        _DISK_CACHE.popitem(last=False)


def _read_items_file(path: Path) -> list[dict[str, Any]]:
    """Read `{"items": [...]}` from `path` (run inside a worker thread), with bounded mtime+size caching."""
    try:
        st = path.stat()
    except OSError:
        return []
    key = str(path)
    now = time.monotonic()
    if st.st_size <= _CACHE_MAX_FILE_BYTES:
        with _CACHE_LOCK:
            _evict_expired(now)
            hit = _DISK_CACHE.get(key)
            if hit is not None and hit[0] == st.st_mtime_ns and hit[1] == st.st_size:
                _DISK_CACHE[key] = (hit[0], hit[1], now, hit[3])
                _DISK_CACHE.move_to_end(key)
                return hit[3]
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    items = raw.get("items") if isinstance(raw, dict) else None
    result = items if isinstance(items, list) else []
    if st.st_size <= _CACHE_MAX_FILE_BYTES:
        with _CACHE_LOCK:
            _evict_expired(time.monotonic())
            _DISK_CACHE[key] = (st.st_mtime_ns, st.st_size, time.monotonic(), result)
            _DISK_CACHE.move_to_end(key)
            while len(_DISK_CACHE) > _CACHE_MAX_ENTRIES:
                _DISK_CACHE.popitem(last=False)
    return result


def handoff_chain(hub: Hub, sid: str) -> list[str]:
    """The session and all predecessors it continues (`handoffFrom`), newest first."""
    chain = [sid]
    while len(chain) < 25:
        cur = chain[-1]
        rec = hub.harnesses.records.get(cur) or {}
        prev = rec.get("handoffFrom") or (hub.prefs.get(cur) or {}).get("handoffFrom")
        if not prev or prev in chain:
            break
        chain.append(prev)
    return chain


def _known_session_ids(hub: Hub) -> set[str]:
    hub.store.refresh()
    return set(hub.store.entries) | set(hub.harnesses.records) | set(hub.hosted)


def _session_label(hub: Hub, sid: str) -> str:
    summary = hub.session_summary(sid) if (hub.store.get(sid) or sid in hub.hosted or hub.harnesses.has(sid)) else {}
    harness = summary.get("harness") or hub.harnesses.harness_of(sid) or "claude"
    title = re.sub(r"\s+", " ", str(summary.get("title") or summary.get("customTitle") or summary.get("firstPrompt") or "")).strip()[:40]
    return f"{sid}（{harness}" + (f" · {title}" if title else "") + "）"


def resolve_target_session(hub: Hub, caller_sid: str, raw_ident: Any = None) -> str:
    """Resolve `raw_ident` (or caller's own session when omitted) to its active conversation head."""
    if raw_ident in (None, ""):
        return hub.final_handoff_target(caller_sid)
    ident = str(raw_ident).strip().lower()
    if not ident:
        return hub.final_handoff_target(caller_sid)
    known = _known_session_ids(hub)
    if SESSION_ID_RE.match(ident) and ident in known:
        return hub.final_handoff_target(ident)
    if len(ident) < MIN_PREFIX or not re.fullmatch(r"[0-9a-z_-]+", ident):
        raise HistoryError(f"不是有效的会话 ID：{ident!r}（至少提供前 {MIN_PREFIX} 位）")
    matched_targets: list[str] = []
    seen_targets: set[str] = set()
    for cand in sorted(known):
        if cand.startswith(ident):
            head = hub.final_handoff_target(cand)
            if head not in seen_targets:
                seen_targets.add(head)
                matched_targets.append(head)
    if not matched_targets:
        raise HistoryError(f"找不到以 {ident} 开头的会话")
    if len(matched_targets) > 1:
        choices = "；".join(_session_label(hub, s) for s in matched_targets[:5])
        raise HistoryError(f"前缀 {ident} 匹配到多个不同会话，请写更长的 ID：{choices}")
    return matched_targets[0]


async def load_session_items(hub: Hub, sid: str) -> list[dict[str, Any]]:
    """Load the full merged display items of `sid` (including pre-handoff items) without blocking the loop."""
    if hub.harnesses.has(sid):
        driver = hub.harnesses.drivers.get(sid)
        live_own = list(driver.items.items) if (driver is not None and driver.items.items) else None
        has_handoff = bool((hub.harnesses.records.get(sid) or {}).get("handoffFrom"))
        cache_dir = hub.harnesses.cache_dir
        imported_path = cache_dir / f"{sid}.imported.json"
        own_path = cache_dir / f"{sid}.json"

        def _load_harness() -> list[dict[str, Any]]:
            imported = _read_items_file(imported_path) if has_handoff else []
            raw_own = live_own if live_own is not None else _read_items_file(own_path)
            shown_own = _shown(raw_own)
            return imported + shown_own if imported else shown_own

        return await asyncio.to_thread(_load_harness)

    view = await hub.catch_up(sid)
    own = list(view.items) if view is not None else []
    if not (hub.prefs.get(sid) or {}).get("handoffFrom"):
        return own
    handoff_path = hub._handoff_file(sid)
    imported = await asyncio.to_thread(_read_items_file, handoff_path)
    return imported + own if imported else own


def list_session_subagents(hub: Hub, sid: str) -> list[dict[str, Any]]:
    """Collect built-in and Riesz-managed subagents across every segment in `sid`'s handoff chain."""
    chain = list(reversed(handoff_chain(hub, sid)))
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for seg in chain:
        entries: list[dict[str, Any]] = []
        if not hub.harnesses.has(seg):
            entries.extend(hub.subagents.list(seg))
        entries.extend(hub.child_entries(seg))
        for entry in entries:
            dedup_key = str(entry.get("sessionId") or entry.get("agentId") or "")
            if not dedup_key or dedup_key in seen:
                continue
            seen.add(dedup_key)
            out.append({**entry, "_ownerSid": seg})
    out.sort(key=lambda e: e.get("mtime") or 0)
    return out


async def resolve_and_load_subagent(hub: Hub, sid: str, raw_subagent: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Find a subagent of `sid` by agentId, child sessionId, or toolUseId (exact or prefix) and load its items."""
    needle = raw_subagent.strip()
    needle_low = needle.lower()
    entries = list_session_subagents(hub, sid)
    if not entries:
        raise HistoryError(f"会话 {sid[:8]} 没有任何子代理记录")

    def _matches(entry: dict[str, Any], exact: bool) -> bool:
        candidates = [
            str(entry.get("agentId") or ""),
            str(entry.get("sessionId") or ""),
            str(entry.get("toolUseId") or ""),
        ]
        for raw in list(candidates):
            if raw.startswith("rz-") or raw.startswith("agy-"):
                candidates.append(raw.split("-", 1)[1])
        for c in candidates:
            if not c:
                continue
            cl = c.lower()
            if exact and cl == needle_low:
                return True
            if not exact and len(needle_low) >= 4 and cl.startswith(needle_low):
                return True
        return False

    found = [e for e in entries if _matches(e, exact=True)] or [e for e in entries if _matches(e, exact=False)]
    if not found:
        avail = "、".join(str(e.get("sessionId") or e.get("agentId"))[:12] for e in entries[-8:])
        raise HistoryError(f"在会话 {sid[:8]} 中找不到子代理 {needle!r}（可用 subagent_id='list' 查看；近期：{avail}）")
    if len(found) > 1:
        avail = "、".join(str(e.get("sessionId") or e.get("agentId")) for e in found[:5])
        raise HistoryError(f"子代理前缀 {needle!r} 匹配到多个：{avail}")

    entry = found[0]
    owner = entry["_ownerSid"]
    child_sid = entry.get("sessionId")
    if isinstance(child_sid, str) and child_sid:
        head_child = hub.final_handoff_target(child_sid)
        return entry, await load_session_items(hub, head_child)

    harness = entry.get("harness") or "claude"
    aid = str(entry.get("agentId") or "")
    if harness == "claude":
        res = await hub.subagents.items(owner, aid)
        if res is None:
            raise HistoryError(f"无法读取 Claude 子代理 {aid} 的记录文件")
        return entry, list(res[0])
    if harness == "codex":
        try:
            res_c = await codex_subagents.items(hub.harnesses, owner, aid)
        except (ControlError, JsonRpcError, PeerClosed, OSError, asyncio.TimeoutError) as exc:
            raise HistoryError(f"暂时无法读取 Codex 子代理 {aid}：{exc}") from None
        if res_c is None:
            raise HistoryError(f"找不到 Codex 子代理 {aid} 的线程记录")
        return entry, list(res_c[0])
    if harness == "antigravity":
        driver = hub.harnesses.drivers.get(owner)
        res_a = await hub.agy_subagents.items(owner, aid, parent_alive=bool(driver and driver.alive))
        if res_a is None:
            raise HistoryError(f"无法读取 Antigravity 子代理 {aid} 的记录文件")
        return entry, list(res_a[0])
    raise HistoryError(f"不支持读取 {harness} 类型的内置子代理 {aid}")


# ---- turn indexing & formatting (runs in worker threads) ------------------------------------

@dataclass
class IndexedTurn:
    turn: int
    start_item: int
    end_item: int
    ts: str | None
    harness: str
    model: str | None = None
    user_text: str = ""
    image_count: int = 0
    items: list[tuple[int, dict[str, Any]]] = field(default_factory=list)
    tool_count: int = 0
    reply_preview: str = ""
    handoffs: list[str] = field(default_factory=list)
    compactions: int = 0


@dataclass
class IndexedHistory:
    items: list[dict[str, Any]]
    turns: list[IndexedTurn]
    handoff_count: int
    compact_count: int


def _clean_user_text(raw: str) -> str:
    body, _ = split_context(raw or "")
    return body.strip()


def _one_line(text: str, limit: int = 140) -> str:
    if not text:
        return ""
    sample = text[: limit * 4 + 64] if len(text) > limit * 4 + 64 else text
    flat = re.sub(r"\s+", " ", sample).strip()
    if len(flat) <= limit and len(sample) == len(text):
        return flat
    return flat[:limit] + "…"


def _short_ts(ts: Any) -> str:
    if not isinstance(ts, str) or not ts:
        return ""
    # Convert ISO '2026-12-31T06:16:33.123Z' -> '2026-12-31 06:16Z'
    m = re.match(r"^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})", ts)
    if m:
        suffix = "Z" if ts.endswith("Z") else ""
        return f"{m.group(1)} {m.group(2)}{suffix}"
    return ts[:19]


def _detect_handoff_harness(notice_text: str) -> str | None:
    m = re.search(r"改用\s+(.+?)\s+继续", notice_text or "")
    if not m:
        return None
    name = m.group(1).strip().lower()
    return _REVERSE_HARNESS.get(name, name)


def index_items(items: list[dict[str, Any]], root_harness: str) -> IndexedHistory:
    """Group flat normalized display items into 1-indexed user turns while keeping 1-indexed item numbers."""
    turns: list[IndexedTurn] = []
    current_harness = root_harness
    pending_items: list[tuple[int, dict[str, Any]]] = []
    pending_handoffs: list[str] = []
    pending_compacts = 0
    handoff_count = 0
    compact_count = 0

    for idx, it in enumerate(items, 1):
        kind = it.get("kind")
        if kind == "notice" and it.get("subtype") == "handoff":
            handoff_count += 1
            nxt = _detect_handoff_harness(str(it.get("text") or ""))
            if nxt:
                current_harness = nxt
            label = str(it.get("text") or "工具交接").strip()
            if turns and not pending_items:
                turns[-1].handoffs.append(label)
                turns[-1].items.append((idx, it))
                turns[-1].end_item = idx
            else:
                pending_handoffs.append(label)
                pending_items.append((idx, it))
            continue

        if kind == "compact":
            compact_count += 1
            if turns and not pending_items:
                turns[-1].compactions += 1
                turns[-1].items.append((idx, it))
                turns[-1].end_item = idx
            else:
                pending_compacts += 1
                pending_items.append((idx, it))
            continue

        if kind in ("user", "command", "bash"):
            if kind == "user":
                u_text = _clean_user_text(str(it.get("text") or ""))
                imgs = len(it.get("images") or ())
            elif kind == "command":
                u_text = f"{it.get('name') or ''} {it.get('args') or ''}".strip()
                imgs = 0
            else:
                u_text = f"! {it.get('command') or it.get('text') or ''}".strip()
                imgs = 0
            start_i = pending_items[0][0] if pending_items else idx
            turn = IndexedTurn(
                turn=len(turns) + 1,
                start_item=start_i,
                end_item=idx,
                ts=it.get("ts"),
                harness=current_harness,
                user_text=u_text,
                image_count=imgs,
                items=[*pending_items, (idx, it)],
                handoffs=list(pending_handoffs),
                compactions=pending_compacts,
            )
            pending_items.clear()
            pending_handoffs.clear()
            pending_compacts = 0
            turns.append(turn)
            continue

        if not turns:
            pending_items.append((idx, it))
            continue

        cur = turns[-1]
        cur.items.append((idx, it))
        cur.end_item = idx
        if not cur.ts and it.get("ts"):
            cur.ts = it.get("ts")
        if kind == "assistant":
            model = it.get("model")
            if isinstance(model, str) and model and model not in ("<synthetic>", "handoff"):
                cur.model = model
            for blk in it.get("blocks") or ():
                if not isinstance(blk, dict):
                    continue
                btype = blk.get("type")
                if btype == "tool":
                    cur.tool_count += 1
                elif btype == "text":
                    txt = str(blk.get("text") or "").strip()
                    if txt:
                        cur.reply_preview = _one_line(txt, 150)
        elif kind == "output" and not cur.reply_preview:
            cur.reply_preview = _one_line(str(it.get("text") or ""), 150)

    if pending_items and not turns:
        turns.append(IndexedTurn(
            turn=1,
            start_item=pending_items[0][0],
            end_item=pending_items[-1][0],
            ts=pending_items[0][1].get("ts"),
            harness=current_harness,
            user_text="（系统记录）",
            items=list(pending_items),
            handoffs=list(pending_handoffs),
            compactions=pending_compacts,
        ))
    return IndexedHistory(items=items, turns=turns, handoff_count=handoff_count, compact_count=compact_count)


def _parse_turn_number(raw: Any, total: int) -> int:
    if isinstance(raw, bool):
        raise HistoryError(f"无效的轮次编号：{raw!r}")
    try:
        val = int(raw)
    except (TypeError, ValueError):
        raise HistoryError(f"无效的轮次编号：{raw!r}") from None
    if val == 0:
        raise HistoryError("轮次编号从 1 开始（负数如 -1 表示倒数第 1 轮），不能为 0")
    return total + 1 + val if val < 0 else val


def _resolve_single_turn(raw: Any, total: int) -> int:
    idx = _parse_turn_number(raw, total)
    if idx < 1 or idx > total:
        raise HistoryError(f"turn={raw} 超出轮次范围（1～{total}）")
    return idx


def _resolve_turn_range(raw_from: Any, raw_to: Any, total: int) -> tuple[int, int] | None:
    start = 1 if raw_from in (None, "") else _parse_turn_number(raw_from, total)
    end = total if raw_to in (None, "") else _parse_turn_number(raw_to, total)
    if start > end:
        start, end = end, start
    if end < 1 or start > total:
        return None
    return max(1, start), min(total, end)


def _snippet_around(text: str, span: tuple[int, int] | None, width: int = 220) -> str:
    if not text:
        return ""
    if span is None or len(text) <= width:
        return _one_line(text, width)
    s, e = span
    half = max(40, (width - min(width, e - s)) // 2)
    left = max(0, s - half)
    right = min(len(text), max(s + width, min(e, s + width) + half))
    piece = re.sub(r"\s+", " ", text[left:right]).strip()
    if len(piece) > width:
        piece = piece[:width]
    prefix = "…" if left > 0 else ""
    suffix = "…" if right < len(text) or len(piece) == width else ""
    return f"{prefix}{piece}{suffix}"


def _tool_input_text(inp: Any) -> str:
    if inp is None:
        return ""
    if isinstance(inp, str):
        return inp
    try:
        return json.dumps(inp, ensure_ascii=False)
    except (TypeError, ValueError):
        return str(inp)


def _format_subagent_list(sid: str, entries: list[dict[str, Any]]) -> str:
    if not entries:
        return f"会话 {sid[:8]} 暂无任何子代理记录。"
    lines = [f"会话 {sid[:8]} 的子代理列表（共 {len(entries)} 个，按时间排序）："]
    for i, e in enumerate(entries, 1):
        ident = str(e.get("sessionId") or e.get("agentId") or "")
        via = "Riesz 子代理" if e.get("sessionId") else "内置子代理"
        harness = e.get("harness") or e.get("agentType") or "claude"
        status = "运行中" if e.get("running") or not e.get("finished", True) else "已结束"
        desc = _one_line(str(e.get("description") or ""), 80)
        tool_uid = f" | tool_id={e['toolUseId']}" if e.get("toolUseId") else ""
        lines.append(f"{i}. id={ident} [{via} · {harness} · {status}{tool_uid}] {desc}")
    lines.append("\n提示：将上述 id 传给 history_search 或 history_read 的 subagent_id 参数即可检索或阅读该子代理的完整过程。")
    return "\n".join(lines)


def _header_line(title_prefix: str, hist: IndexedHistory, subagent_count: int | None = None) -> str:
    parts = [f"共 {len(hist.turns)} 轮 / {len(hist.items)} 条记录"]
    if hist.handoff_count:
        parts.append(f"跨工具交接 {hist.handoff_count} 次")
    if hist.compact_count:
        parts.append(f"上下文压缩 {hist.compact_count} 次")
    if subagent_count is not None:
        parts.append(f"子代理 {subagent_count} 个")
    return f"{title_prefix}（{'，'.join(parts)}）"


def _run_search_sync(
    title_prefix: str,
    items: list[dict[str, Any]],
    root_harness: str,
    subagent_count: int | None,
    args: dict[str, Any],
) -> str:
    hist = index_items(items, root_harness)
    head = _header_line(title_prefix, hist, subagent_count)
    if not hist.turns:
        return f"{head}\n（暂无对话记录）"

    total_turns = len(hist.turns)
    raw_query = str(args.get("query") or "").strip()
    tool_filter = str(args.get("tool_name") or "").strip().lower()
    scope = str(args.get("scope") or "all").strip().lower()
    if scope not in SCOPES:
        raise HistoryError(f"scope 必须是 {' / '.join(SCOPES)} 之一")
    use_regex = bool(args.get("regex"))
    include_thinking = bool(args.get("include_thinking")) or scope == "thinking"

    raw_limit = args.get("limit")
    limit = max(1, min(int(raw_limit), 100)) if isinstance(raw_limit, (int, float)) and not isinstance(raw_limit, bool) else 20
    raw_offset = args.get("offset")
    offset = max(0, int(raw_offset)) if isinstance(raw_offset, (int, float)) and not isinstance(raw_offset, bool) else 0

    has_from = args.get("from_turn") not in (None, "")
    has_to = args.get("to_turn") not in (None, "")

    # ---- Mode 1: Outline / Turn Directory (no query and no tool_name filter) ----
    if not raw_query and not tool_filter and scope == "all":
        if has_from or has_to:
            bounds = _resolve_turn_range(args.get("from_turn"), args.get("to_turn"), total_turns)
            if bounds is None:
                return f"{head}\n请求的轮次范围超出有效区间（1～{total_turns}）。"
            t_start, t_end = bounds
            window_turns = hist.turns[t_start - 1 : t_end]
            sliced = window_turns[offset : offset + limit]
        else:
            # Default to the most recent `limit` turns (chronological order), supporting offset from the end.
            end_pos = max(0, total_turns - offset)
            start_pos = max(0, end_pos - limit)
            window_turns = hist.turns
            sliced = hist.turns[start_pos:end_pos]
        if not sliced:
            return f"{head}\n（offset={offset} 已超出范围内轮次数 {len(window_turns)}）"

        lines = [head]
        if sliced:
            lines.append(f"显示第 #{sliced[0].turn}～#{sliced[-1].turn} 轮概览（可用 history_read(turn=N) 查看任意轮完整内容）：\n")
        for t in sliced:
            ts_part = f" · {_short_ts(t.ts)}" if t.ts else ""
            model_part = f"/{t.model}" if t.model else ""
            img_part = f" [附图 {t.image_count} 张]" if t.image_count else ""
            lines.append(f"#{t.turn} [{t.harness}{model_part}{ts_part} · 记录 #{t.start_item}-{t.end_item}]")
            lines.append(f"  用户{img_part}：{_one_line(t.user_text, 160) or '（空）'}")
            if t.tool_count or t.reply_preview:
                tool_note = f"（调用工具 {t.tool_count} 次）" if t.tool_count else ""
                lines.append(f"  助手{tool_note}：{t.reply_preview or '（仅工具调用或无文本回复）'}")
            if t.compactions:
                lines.append(f"  [本轮包含 {t.compactions} 次上下文压缩记录]")
            for ho in t.handoffs:
                lines.append(f"  [{ho}]")
        if len(window_turns) > len(sliced):
            lines.append(f"\n（范围内共 {len(window_turns)} 轮，当前显示 {len(sliced)} 轮；可传 from_turn / to_turn / limit / offset 翻页，或传 query 全文检索）")
        return "\n".join(lines)

    # ---- Mode 2: Keyword / Regex / Scope / Tool Search ----
    bounds = _resolve_turn_range(args.get("from_turn"), args.get("to_turn"), total_turns)
    if bounds is None:
        return f"{head}\n请求的轮次范围超出有效区间（1～{total_turns}）。"
    t_start, t_end = bounds

    pattern: re.Pattern[str] | None = None
    needle_low = ""
    if raw_query:
        if use_regex:
            try:
                pattern = re.compile(raw_query, re.IGNORECASE)
            except re.error as exc:
                raise HistoryError(f"正则表达式无效：{exc}") from None
        else:
            needle_low = raw_query.lower()

    def _match(text: str) -> tuple[bool, tuple[int, int] | None]:
        if not text:
            return (not raw_query), None
        if not raw_query:
            return True, None
        if pattern is not None:
            m = pattern.search(text)
            return (m is not None), (m.span() if m else None)
        pos = text.lower().find(needle_low)
        if pos < 0:
            return False, None
        return True, (pos, pos + len(needle_low))

    def _input_might_match(val: Any) -> bool:
        if not raw_query:
            return True
        if pattern is not None:
            return True
        if isinstance(val, str):
            return needle_low in val.lower()
        if isinstance(val, dict):
            return any(needle_low in str(k).lower() or _input_might_match(v) for k, v in val.items())
        if isinstance(val, (list, tuple)):
            return any(_input_might_match(v) for v in val)
        return needle_low in str(val).lower()

    hit_builders: list[Any] = []
    for t in hist.turns[t_start - 1 : t_end]:
        for item_no, it in t.items:
            kind = it.get("kind")
            ts_raw = it.get("ts") or t.ts

            if kind in ("user", "command", "bash") and scope in ("all", "user") and not tool_filter:
                txt = _clean_user_text(str(it.get("text") or "")) if kind == "user" else (
                    f"{it.get('name') or ''} {it.get('args') or ''}".strip() if kind == "command"
                    else str(it.get("command") or it.get("text") or "")
                )
                ok, span = _match(txt)
                if ok and txt:
                    hit_builders.append((t.turn, item_no, "用户", ts_raw, txt, span, None))

            elif kind == "compact" and scope in ("all", "compact") and not tool_filter:
                summary = str(it.get("summary") or "")
                ok, span = _match(summary)
                if ok:
                    hit_builders.append((t.turn, item_no, "压缩摘要", ts_raw, summary or "（无摘要文本）", span, None))

            elif kind == "notice" and scope == "all" and not tool_filter:
                n_txt = str(it.get("text") or "")
                ok, span = _match(n_txt)
                if ok and n_txt:
                    hit_builders.append((t.turn, item_no, "提示", ts_raw, n_txt, span, None))

            elif kind == "output" and scope in ("all", "tool", "assistant") and not tool_filter:
                out_txt = str(it.get("text") or "")
                ok, span = _match(out_txt)
                if ok and out_txt:
                    hit_builders.append((t.turn, item_no, "命令输出", ts_raw, out_txt, span, None))

            elif kind == "assistant":
                for blk in it.get("blocks") or ():
                    if not isinstance(blk, dict):
                        continue
                    btype = blk.get("type")
                    if btype == "text" and scope in ("all", "assistant") and not tool_filter:
                        txt = str(blk.get("text") or "")
                        ok, span = _match(txt)
                        if ok and txt:
                            hit_builders.append((t.turn, item_no, f"助手 ({t.harness})", ts_raw, txt, span, None))
                    elif btype == "thinking" and include_thinking and scope in ("all", "thinking") and not tool_filter:
                        txt = str(blk.get("text") or "")
                        ok, span = _match(txt)
                        if ok and txt:
                            hit_builders.append((t.turn, item_no, f"思考 ({t.harness})", ts_raw, txt, span, None))
                    elif btype == "tool" and scope in ("all", "tool"):
                        tname = str(blk.get("name") or "Tool")
                        if tool_filter and tool_filter not in tname.lower():
                            continue
                        res = blk.get("result")
                        res_s = str(res.get("text") or "") if isinstance(res, dict) else ""
                        raw_inp = blk.get("input")
                        r_ok, r_span = _match(res_s) if raw_query else (bool(res_s), None)
                        name_ok, _ = _match(tname) if raw_query else (True, None)
                        in_ok = False
                        if not raw_query or name_ok or (not r_ok and _input_might_match(raw_inp)) or _input_might_match(raw_inp):
                            in_ok = not raw_query or name_ok or _input_might_match(raw_inp)
                            if pattern is not None and not name_ok and not r_ok:
                                in_ok, _ = _match(_tool_input_text(raw_inp))
                        if raw_query and not (in_ok or r_ok):
                            continue
                        hit_builders.append((t.turn, item_no, f"工具 {tname}", ts_raw, "", r_span, (blk, r_ok and not name_ok)))

    total_hits = len(hit_builders)
    if total_hits == 0:
        cond = "、".join(x for x in (f"query={raw_query!r}" if raw_query else "",
                                     f"tool_name={tool_filter!r}" if tool_filter else "",
                                     f"scope={scope}" if scope != "all" else "",
                                     f"轮次 #{t_start}-#{t_end}") if x)
        return f"{head}\n未找到匹配项（{cond}）。"

    page_builders = hit_builders[offset : offset + limit]
    if not page_builders:
        return f"{head}\n共找到 {total_hits} 处匹配，offset={offset} 已超出结果总数。"

    page_hits: list[str] = []
    for turn_no, item_no, role_label, ts_raw, txt, span, tool_extra in page_builders:
        ts_s = _short_ts(ts_raw)
        ts_tag = f" · {ts_s}" if ts_s else ""
        if tool_extra is None:
            page_hits.append(f"[轮次 #{turn_no} | 记录 #{item_no} | {role_label}{ts_tag}] {_snippet_around(txt, span)}")
        else:
            blk, prefer_res = tool_extra
            tid = str(blk.get("id") or "")
            tid_tag = f" | tool_id={tid}" if tid else ""
            inp_s = _tool_input_text(blk.get("input"))
            res = blk.get("result")
            res_s = str(res.get("text") or "") if isinstance(res, dict) else ""
            in_ok_exact, in_span = _match(inp_s) if raw_query else (True, None)
            if raw_query and prefer_res and not in_ok_exact:
                snip = f"参数: {_one_line(inp_s, 70)} | 结果匹配: {_snippet_around(res_s, span, 160)}"
            else:
                snip = f"参数: {_snippet_around(inp_s, in_span, 140)}" + (f" | 结果: {_one_line(res_s, 90)}" if res_s else "")
            page_hits.append(f"[轮次 #{turn_no} | 记录 #{item_no} | {role_label}{tid_tag}{ts_tag}] {snip}")

    lines = [
        head,
        f"共找到 {total_hits} 处匹配（显示第 {offset + 1}～{offset + len(page_hits)} 处；可用 history_read 按 turn / item / tool_id 读取完整原文）：\n",
        *page_hits,
    ]
    if offset + len(page_hits) < total_hits:
        lines.append(f"\n（还有 {total_hits - offset - len(page_hits)} 处匹配，传 offset={offset + limit} 继续查看）")
    return "\n".join(lines)


def _format_tool_block(
    blk: dict[str, Any],
    *,
    output_limit: int | None,
) -> str:
    tname = str(blk.get("name") or "Tool")
    tid = str(blk.get("id") or "")
    tid_note = f" (tool_id={tid})" if tid else ""
    inp_raw = blk.get("input")
    if isinstance(inp_raw, dict):
        inp_text = json.dumps(inp_raw, ensure_ascii=False, indent=2)
    else:
        inp_text = _tool_input_text(inp_raw)
    if output_limit is not None and len(inp_text) > max(1200, output_limit):
        inp_text = (
            inp_text[: max(1200, output_limit)]
            + f"\n… [参数共 {len(inp_text)} 字，可用 history_read(tool_id={tid!r}) 查看完整内容]"
        )
    parts = [f"【工具调用 {tname}{tid_note}】", inp_text] if inp_text else [f"【工具调用 {tname}{tid_note}】"]
    res = blk.get("result")
    if res is None:
        parts.append("【工具结果】（无结果：当时被中断或仍在运行）")
    elif isinstance(res, dict):
        err_flag = "（出错）" if res.get("isError") else ""
        r_text = str(res.get("text") or "")
        imgs = len(res.get("images") or ())
        img_note = f" [含图片 {imgs} 张]" if imgs else ""
        if not r_text.strip():
            parts.append(f"【工具结果{err_flag}{img_note}】（无文本输出）")
        elif output_limit is not None and len(r_text) > output_limit:
            hint = f"history_read(tool_id={tid!r}, char_offset={output_limit})" if tid else "调大 tool_output_chars"
            parts.append(
                f"【工具结果{err_flag}{img_note}】\n{r_text[:output_limit]}\n"
                f"… [该工具输出共 {len(r_text)} 字，已显示前 {output_limit} 字；如需后续内容可调用 {hint}]"
            )
        else:
            trunc_note = f"（原始记录已达单条存储上限，保留 {len(r_text)} 字）" if res.get("truncated") else ""
            parts.append(f"【工具结果{err_flag}{img_note}{trunc_note}】\n{r_text}")
    return "\n".join(parts)


def _format_single_item(
    item_no: int,
    it: dict[str, Any],
    *,
    include_tools: bool,
    include_thinking: bool,
    tool_output_chars: int | None,
) -> str:
    kind = it.get("kind")
    ts = _short_ts(it.get("ts"))
    ts_note = f" · {ts}" if ts else ""
    if kind == "user":
        txt = _clean_user_text(str(it.get("text") or ""))
        imgs = len(it.get("images") or ())
        img_note = f" [附图 {imgs} 张]" if imgs else ""
        raw_origin = it.get("origin")
        orig_kind = raw_origin.get("kind") if isinstance(raw_origin, dict) else raw_origin
        origin = f" ({orig_kind})" if orig_kind and orig_kind not in ("user", "human") else ""
        return f"[记录 #{item_no} · 用户{origin}{img_note}{ts_note}]\n{txt}"
    if kind == "command":
        return f"[记录 #{item_no} · 命令{ts_note}] {it.get('name') or ''} {it.get('args') or ''}".strip()
    if kind == "bash":
        out = f"\n{it['output']}" if it.get("output") else ""
        return f"[记录 #{item_no} · Shell{ts_note}] ! {it.get('command') or it.get('text') or ''}{out}"
    if kind == "output":
        return f"[记录 #{item_no} · 命令输出{ts_note}]\n{it.get('text') or ''}"
    if kind == "interrupted":
        return f"[记录 #{item_no} · 用户中断{ts_note}]"
    if kind == "compact":
        summary = str(it.get("summary") or "").strip()
        return f"[记录 #{item_no} · 上下文压缩分界{ts_note}]" + (f"\n压缩摘要：\n{summary}" if summary else "")
    if kind == "notice":
        return f"[记录 #{item_no} · 提示{ts_note}] {it.get('text') or ''}"
    if kind == "assistant":
        model = f" ({it['model']})" if it.get("model") and it.get("model") not in ("<synthetic>", "handoff") else ""
        sections: list[str] = []
        for blk in it.get("blocks") or ():
            if not isinstance(blk, dict):
                continue
            btype = blk.get("type")
            if btype == "thinking" and include_thinking:
                t_txt = str(blk.get("text") or "").strip()
                if t_txt:
                    sections.append(f"【思考过程】\n{t_txt}")
            elif btype == "text":
                a_txt = str(blk.get("text") or "").strip()
                if a_txt:
                    sections.append(a_txt)
            elif btype == "tool" and include_tools:
                sections.append(_format_tool_block(blk, output_limit=tool_output_chars))
        if not sections:
            return ""
        return f"[记录 #{item_no} · 助手{model}{ts_note}]\n" + "\n\n".join(sections)
    return f"[记录 #{item_no} · {kind}{ts_note}]"


def _slice_output(header: str, body: str, char_offset: int, max_chars: int, resume_hint: str) -> str:
    total = len(body)
    if char_offset >= total and total > 0:
        return f"{header}\n（char_offset={char_offset} 已超出正文总长度 {total} 字）"
    chunk = body[char_offset : char_offset + max_chars]
    end_pos = char_offset + len(chunk)
    prefix = f"（从第 {char_offset} 字开始，共 {total} 字）\n\n" if char_offset > 0 else ""
    suffix = (
        f"\n\n… [当前已显示到第 {end_pos}/{total} 字；继续读取请传 char_offset={end_pos}（{resume_hint}）]"
        if end_pos < total else ""
    )
    return f"{header}\n\n{prefix}{chunk}{suffix}"


def _run_read_sync(
    title_prefix: str,
    items: list[dict[str, Any]],
    root_harness: str,
    args: dict[str, Any],
) -> str:
    hist = index_items(items, root_harness)
    head = _header_line(title_prefix, hist)
    if not hist.items:
        return f"{head}\n（暂无对话记录）"

    include_tools = args.get("include_tools") is not False
    include_thinking = bool(args.get("include_thinking"))
    raw_tool_chars = args.get("tool_output_chars")
    tool_output_chars = (
        max(100, min(int(raw_tool_chars), 100000))
        if isinstance(raw_tool_chars, (int, float)) and not isinstance(raw_tool_chars, bool)
        else 2000
    )
    raw_offset = args.get("char_offset")
    char_offset = max(0, int(raw_offset)) if isinstance(raw_offset, (int, float)) and not isinstance(raw_offset, bool) else 0
    raw_max = args.get("max_chars")
    max_chars = (
        max(500, min(int(raw_max), 100000))
        if isinstance(raw_max, (int, float)) and not isinstance(raw_max, bool)
        else 30000
    )

    # ---- Mode A: Exact tool_id lookup (unclipped tool output, paginated by char_offset / max_chars) ----
    tool_id = str(args.get("tool_id") or "").strip()
    if tool_id:
        for t in hist.turns:
            for item_no, it in t.items:
                if it.get("kind") != "assistant":
                    continue
                for blk in it.get("blocks") or ():
                    if isinstance(blk, dict) and blk.get("type") == "tool" and str(blk.get("id") or "") == tool_id:
                        body = _format_tool_block(blk, output_limit=None)
                        sub_head = f"{head}\n轮次 #{t.turn} · 记录 #{item_no} · 工具调用 {blk.get('name')} (tool_id={tool_id})"
                        return _slice_output(sub_head, body, char_offset, max_chars, f"tool_id={tool_id!r}")
        raise HistoryError(f"找不到 tool_id={tool_id!r} 的工具调用记录")

    # ---- Mode B: Single raw item lookup (`item` 1-indexed, negative counts from end) ----
    if args.get("item") not in (None, "") and not isinstance(args.get("item"), bool):
        try:
            raw_item = int(args["item"])
        except (TypeError, ValueError):
            raise HistoryError(f"无效的记录编号 item={args.get('item')!r}") from None
        total_items = len(hist.items)
        idx = total_items + 1 + raw_item if raw_item < 0 else raw_item
        if idx < 1 or idx > total_items:
            raise HistoryError(f"item={raw_item} 超出记录范围（1～{total_items}）")
        owner_turn = next((t.turn for t in hist.turns if t.start_item <= idx <= t.end_item), 1)
        body = _format_single_item(
            idx, hist.items[idx - 1],
            include_tools=include_tools, include_thinking=include_thinking, tool_output_chars=None,
        )
        sub_head = f"{head}\n所属轮次 #{owner_turn} · 记录 #{idx}/{total_items}"
        return _slice_output(sub_head, body or "（该记录无可显示文本）", char_offset, max_chars, f"item={idx}")

    # ---- Mode C: Turn or Turn-Range lookup (default: latest turn `-1`) ----
    total_turns = len(hist.turns)
    if args.get("turn") not in (None, ""):
        t_start = t_end = _resolve_single_turn(args["turn"], total_turns)
    elif args.get("from_turn") not in (None, "") or args.get("to_turn") not in (None, ""):
        bounds = _resolve_turn_range(args.get("from_turn"), args.get("to_turn"), total_turns)
        if bounds is None:
            return f"{head}\n请求的轮次范围超出有效区间（1～{total_turns}）。"
        t_start, t_end = bounds
    else:
        t_start = t_end = total_turns

    turn_blocks: list[str] = []
    for t in hist.turns[t_start - 1 : t_end]:
        ts_part = f" · {_short_ts(t.ts)}" if t.ts else ""
        model_part = f"/{t.model}" if t.model else ""
        t_lines = [f"=== 轮次 #{t.turn}/{total_turns} [{t.harness}{model_part}{ts_part} · 记录 #{t.start_item}-{t.end_item}] ==="]
        for item_no, it in t.items:
            rendered = _format_single_item(
                item_no, it,
                include_tools=include_tools,
                include_thinking=include_thinking,
                tool_output_chars=tool_output_chars,
            )
            if rendered:
                t_lines.append(rendered)
        turn_blocks.append("\n\n".join(t_lines))

    body = "\n\n\n".join(turn_blocks)
    range_desc = f"turn={t_start}" if t_start == t_end else f"from_turn={t_start}, to_turn={t_end}"
    return _slice_output(head, body, char_offset, max_chars, range_desc)


# ---- public async entry points for tools.py -------------------------------------------------

def _root_harness_of(hub: Hub, sid: str) -> str:
    chain = handoff_chain(hub, sid)
    oldest = chain[-1]
    return hub.harnesses.harness_of(oldest) or "claude"


async def search_history(hub: Hub, caller_sid: str, args: dict[str, Any]) -> str:
    sid = resolve_target_session(hub, caller_sid, args.get("session_id"))
    raw_sub = str(args.get("subagent_id") or "").strip()
    if raw_sub.lower() == "list":
        entries = await asyncio.to_thread(list_session_subagents, hub, sid)
        return _format_subagent_list(sid, entries)
    if raw_sub:
        entry, items = await resolve_and_load_subagent(hub, sid, raw_sub)
        ident = str(entry.get("sessionId") or entry.get("agentId") or raw_sub)
        harness = str(entry.get("harness") or "claude")
        prefix = f"会话 {sid[:8]} 的子代理 {ident}（{harness}）"
        return await asyncio.to_thread(_run_search_sync, prefix, items, harness, None, args)

    items = await load_session_items(hub, sid)
    subagents = await asyncio.to_thread(list_session_subagents, hub, sid)
    cur_harness = hub.harnesses.harness_of(sid) or "claude"
    self_note = "，当前会话" if sid == hub.final_handoff_target(caller_sid) else ""
    prefix = f"会话 {sid[:8]}（当前工具：{cur_harness}{self_note}）"
    root_harness = _root_harness_of(hub, sid)
    return await asyncio.to_thread(_run_search_sync, prefix, items, root_harness, len(subagents), args)


async def read_history(hub: Hub, caller_sid: str, args: dict[str, Any]) -> str:
    sid = resolve_target_session(hub, caller_sid, args.get("session_id"))
    raw_sub = str(args.get("subagent_id") or "").strip()
    if raw_sub.lower() == "list":
        entries = await asyncio.to_thread(list_session_subagents, hub, sid)
        return _format_subagent_list(sid, entries)
    if raw_sub:
        entry, items = await resolve_and_load_subagent(hub, sid, raw_sub)
        ident = str(entry.get("sessionId") or entry.get("agentId") or raw_sub)
        harness = str(entry.get("harness") or "claude")
        prefix = f"会话 {sid[:8]} 的子代理 {ident}（{harness}）"
        return await asyncio.to_thread(_run_read_sync, prefix, items, harness, args)

    items = await load_session_items(hub, sid)
    cur_harness = hub.harnesses.harness_of(sid) or "claude"
    self_note = "，当前会话" if sid == hub.final_handoff_target(caller_sid) else ""
    prefix = f"会话 {sid[:8]}（当前工具：{cur_harness}{self_note}）"
    root_harness = _root_harness_of(hub, sid)
    return await asyncio.to_thread(_run_read_sync, prefix, items, root_harness, args)
