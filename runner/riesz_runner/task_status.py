"""Session task status management, checklist CRUD, and interrupted auto-reminder.

Any hosted session (across all harnesses) can declare its current task status via
the `task_status_set` MCP tool:
- `working`     (工作中)
- `completed`   (已完成)
- `interrupted` (未完成而中断)

A non-empty `reason` is always required. Each session also keeps a checklist of
acceptance standards: general standards that every piece of work must meet, not
the steps of one task. The agent adds its own; the default ones (a factual-
verification standard) cannot be changed or removed, so the list is never empty.
Every attempt to mark a task `completed` must answer every standard again, with
how it was met this time: nothing stays "checked" from an earlier completion.

State is persisted in `<state dir>/task_status.json` so it survives runner
reloads/restarts and follows cross-harness handoffs.

When a session remains in `interrupted` for longer than the configured threshold
(default 15 minutes) without the user sending a new message, the runner sends
exactly ONE reminder prompt (never repeated for the same interruption episode)
asking the agent to re-check workspace/project rules and confirm whether the
interruption is genuinely necessary.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
import uuid as uuidlib
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .hub import Hub

log = logging.getLogger(__name__)

STATUSES = ("working", "completed", "interrupted")
STATUS_LABELS: dict[str, str] = {
    "working": "工作中",
    "completed": "已完成",
    "interrupted": "未完成而中断",
}
STATUS_ALIASES: dict[str, str] = {
    "working": "working",
    "in_progress": "working",
    "in-progress": "working",
    "工作中": "working",
    "completed": "completed",
    "done": "completed",
    "已完成": "completed",
    "interrupted": "interrupted",
    "paused": "interrupted",
    "blocked": "interrupted",
    "未完成而中断": "interrupted",
}

DEFAULT_CHECKLIST_ITEMS: tuple[dict[str, str], ...] = (
    {
        "id": "fact_check",
        "title": "信息真实性核对",
        "description": "所有信息都必须有真实的证据，不确定的信息不能以确定的语气说出来",
    },
)

MAX_REASON_CHARS = 1000
MAX_CHECKLIST_ITEMS = 30
MAX_CHECKLIST_TITLE_CHARS = 120
MAX_CHECKLIST_DESC_CHARS = 500
MAX_COMPLETION_CHARS = 2000
CHECKLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")

CHECK_INTERVAL = 15.0
RETRY_DELAYS = (60, 180, 300)
PERMANENT_ERRORS = (
    "unknown session",
    "working directory no longer exists",
    "directory does not exist",
)

DEFAULT_REMINDER_TEMPLATE = (
    "[任务状态自动提醒] 你已将当前任务状态设为「未完成而中断」超过 {minutes} 分钟"
    "（原因：{reason}）。\n"
    "用户当前可能不在电脑前，请重新阅读工作区与项目规则文档，确认这个任务是否真的值得中断；"
    "如果不值得中断、可以自主推进，请直接继续完成任务，并调用 task_status_set 更新任务状态。"
)


class TaskStatusError(ValueError):
    pass


def normalize_status(raw: Any) -> str:
    if not isinstance(raw, str):
        raise TaskStatusError("status 必须是 working（工作中）、completed（已完成）或 interrupted（未完成而中断）")
    key = raw.strip().lower()
    canonical = STATUS_ALIASES.get(key) or STATUS_ALIASES.get(raw.strip())
    if canonical is None:
        raise TaskStatusError(
            f"无效的任务状态：{raw!r}；只能是 working（工作中）、completed（已完成）或 interrupted（未完成而中断）"
        )
    return canonical


def normalize_reason(raw: Any) -> str:
    if not isinstance(raw, str) or not raw.strip():
        raise TaskStatusError("reason 不能为空，请写明设置该状态的具体理由")
    reason = raw.strip()
    if len(reason) > MAX_REASON_CHARS:
        raise TaskStatusError(f"reason 过长（最多 {MAX_REASON_CHARS} 字）")
    return reason


def normalize_checklist_title(raw: Any) -> str:
    if not isinstance(raw, str) or not raw.strip():
        raise TaskStatusError("checklist 项目标题 title 不能为空")
    title = raw.strip()
    if len(title) > MAX_CHECKLIST_TITLE_CHARS:
        raise TaskStatusError(f"title 过长（最多 {MAX_CHECKLIST_TITLE_CHARS} 字）")
    return title


def normalize_checklist_desc(raw: Any) -> str:
    if raw is None:
        return ""
    if not isinstance(raw, str):
        raise TaskStatusError("description 必须是字符串")
    desc = raw.strip()
    if len(desc) > MAX_CHECKLIST_DESC_CHARS:
        raise TaskStatusError(f"description 过长（最多 {MAX_CHECKLIST_DESC_CHARS} 字）")
    return desc


def render_reminder(template: str, *, minutes: int, reason: str) -> str:
    base = template.strip() if isinstance(template, str) and template.strip() else DEFAULT_REMINDER_TEMPLATE
    return base.replace("{minutes}", str(minutes)).replace("{reason}", reason)


def _default_checklist_entries(now: float | None = None) -> list[dict[str, Any]]:
    ts = now if now is not None else time.time()
    return [
        {
            "id": item["id"],
            "title": item["title"],
            "description": item["description"],
            "default": True,
            "createdAt": ts,
            "updatedAt": ts,
        }
        for item in DEFAULT_CHECKLIST_ITEMS
    ]


DEFAULT_IDS = frozenset(item["id"] for item in DEFAULT_CHECKLIST_ITEMS)


def _with_defaults(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The default standards first, whatever happened to them in a stored list (they cannot be removed)."""
    have = {it["id"] for it in items}
    missing = [d for d in _default_checklist_entries(0.0) if d["id"] not in have]
    return missing + items


def _format_checklist_item_bullet(item: dict[str, Any]) -> str:
    desc = str(item.get("description") or "").strip()
    return f"- [{item['id']}] {item['title']}" + (f"：{desc}" if desc else "")


def _parse_completions(raw: Any, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate structured completion explanations against every item in `items`."""
    if not items:
        return []
    item_by_id = {it["id"]: it for it in items}
    provided: dict[str, str] = {}
    problems: list[str] = []

    if isinstance(raw, dict):
        for k, v in raw.items():
            cid = str(k or "").strip()
            if cid not in item_by_id:
                problems.append(f"未知的 checklist 项目 ID：{cid!r}")
                continue
            how = v.strip() if isinstance(v, str) else ""
            if not how:
                problems.append(f"项目 [{cid}]（{item_by_id[cid]['title']}）的完成说明不能为空")
            elif len(how) > MAX_COMPLETION_CHARS:
                problems.append(f"项目 [{cid}] 的完成说明过长（最多 {MAX_COMPLETION_CHARS} 字）")
            else:
                provided[cid] = how
    elif isinstance(raw, list):
        for idx, entry in enumerate(raw):
            if not isinstance(entry, dict):
                problems.append(f"checklist_completions 第 {idx + 1} 项必须是对象 {{\"id\": ..., \"how\": ...}}")
                continue
            cid = str(entry.get("id") or "").strip()
            if not cid:
                problems.append(f"checklist_completions 第 {idx + 1} 项缺少 id")
                continue
            if cid not in item_by_id:
                problems.append(f"未知的 checklist 项目 ID：{cid!r}")
                continue
            if cid in provided:
                problems.append(f"checklist 项目 [{cid}] 重复提交")
                continue
            how_raw = entry.get("how")
            how = how_raw.strip() if isinstance(how_raw, str) else ""
            if not how:
                problems.append(f"项目 [{cid}]（{item_by_id[cid]['title']}）的完成说明 how 不能为空")
            elif len(how) > MAX_COMPLETION_CHARS:
                problems.append(f"项目 [{cid}] 的完成说明过长（最多 {MAX_COMPLETION_CHARS} 字）")
            else:
                provided[cid] = how
    elif raw is not None:
        problems.append("checklist_completions 必须是数组 [{\"id\": \"...\", \"how\": \"...\"}]")

    missing = [it for it in items if it["id"] not in provided]
    if missing or problems:
        lines = ["无法将任务状态设为「已完成」：每次标记完成，都要逐条说明这一次是怎样满足每一条验收标准的。"]
        if problems:
            lines.append("发现以下问题：")
            lines.extend(f"- {p}" for p in problems)
        if missing:
            lines.append("以下验收标准还没有给出这一次的说明：")
            lines.extend(_format_checklist_item_bullet(it) for it in missing)
        lines.append(
            "请继续工作，直到这次的成果满足上述标准，再通过 checklist_completions 逐条传入 "
            "[{\"id\": \"...\", \"how\": \"这次是怎样满足的，以及证据\"}] 重新调用 task_status_set。"
            "验收标准是每次都要核对的通用标准，不要为了通过验收而删改它们。"
        )
        raise TaskStatusError("\n".join(lines))

    return [
        {
            "id": it["id"],
            "title": it["title"],
            "description": it.get("description") or "",
            "how": provided[it["id"]],
        }
        for it in items
    ]


class TaskStatusManager:
    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.path: Path = hub.cfg.state_dir / "task_status.json"
        self._items: dict[str, dict[str, Any]] = {}
        self._checklists: dict[str, dict[str, Any]] = {}
        self._in_flight: set[str] = set()
        self._load()

    @property
    def reminder_minutes(self) -> int:
        return max(0, int(getattr(self.hub.cfg, "task_interrupted_reminder_minutes", 15)))

    @property
    def reminder_seconds(self) -> float:
        return float(self.reminder_minutes * 60)

    def has_in_flight(self) -> bool:
        return bool(self._in_flight)

    def _resolve(self, session_id: str) -> str:
        resolve = getattr(self.hub, "final_handoff_target", None)
        return resolve(session_id) if callable(resolve) else session_id

    # ---- storage --------------------------------------------------------------

    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError, OSError):
            return
        if not isinstance(raw, dict):
            return
        migrated = False
        entries = raw.get("statuses")
        if isinstance(entries, dict):
            for sid, item in entries.items():
                if not isinstance(sid, str) or not sid or not isinstance(item, dict):
                    continue
                status = item.get("status")
                reason = item.get("reason")
                if status not in STATUSES or not isinstance(reason, str) or not reason.strip():
                    continue
                target = self._resolve(sid)
                if target != sid:
                    migrated = True
                existing = self._items.get(target)
                updated_at = float(item.get("updatedAt") or 0.0)
                if existing is not None and float(existing.get("updatedAt") or 0.0) >= updated_at:
                    continue
                completions = [
                    {
                        "id": str(c.get("id") or ""),
                        "title": str(c.get("title") or ""),
                        "description": str(c.get("description") or ""),
                        "how": str(c.get("how") or ""),
                    }
                    for c in (item.get("checklistCompletions") or ())
                    if isinstance(c, dict) and c.get("id") and c.get("how")
                ]
                self._items[target] = {
                    "sessionId": target,
                    "status": status,
                    "reason": reason.strip()[:MAX_REASON_CHARS],
                    "updatedAt": updated_at,
                    "interruptedAt": float(item["interruptedAt"]) if item.get("interruptedAt") is not None else None,
                    "nudgedAt": float(item["nudgedAt"]) if item.get("nudgedAt") is not None else None,
                    "nudgeMessageUuid": item.get("nudgeMessageUuid") if isinstance(item.get("nudgeMessageUuid"), str) else None,
                    "reminderSuppressed": bool(item.get("reminderSuppressed")),
                    "retryCount": int(item.get("retryCount") or 0),
                    "nextRetryAt": float(item["nextRetryAt"]) if item.get("nextRetryAt") is not None else None,
                    "checklistCompletions": completions,
                }
                # Recover existing reminder IDs from before message origins were recorded.
                if self._items[target]["nudgeMessageUuid"] and hasattr(self.hub, "system_messages"):
                    self.hub.system_messages.ids[target].add(self._items[target]["nudgeMessageUuid"])
        raw_checklists = raw.get("checklists")
        if isinstance(raw_checklists, dict):
            for sid, cl in raw_checklists.items():
                if not isinstance(sid, str) or not sid or not isinstance(cl, dict):
                    continue
                target = self._resolve(sid)
                if target != sid:
                    migrated = True
                loaded_items = []
                for it in cl.get("items") or ():
                    if not isinstance(it, dict):
                        continue
                    cid = str(it.get("id") or "").strip()
                    title = str(it.get("title") or "").strip()
                    if not cid or not title:
                        continue
                    loaded_items.append({
                        "id": cid,
                        "title": title[:MAX_CHECKLIST_TITLE_CHARS],
                        "description": str(it.get("description") or "").strip()[:MAX_CHECKLIST_DESC_CHARS],
                        "default": bool(it.get("default")),
                        "createdAt": float(it.get("createdAt") or 0.0),
                        "updatedAt": float(it.get("updatedAt") or 0.0),
                    })
                self._checklists[target] = {
                    "initialized": bool(cl.get("initialized", True)),
                    "items": loaded_items[:MAX_CHECKLIST_ITEMS],
                }
        if migrated:
            self._save()

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".json.tmp")
        payload = {"statuses": self._items, "checklists": self._checklists}
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, self.path)

    async def _announce(self, session_id: str) -> None:
        """Push the session's state (which carries the task status) to its open views.

        Only the session's own state: the session list does not show task status."""
        try:
            state = self.hub.session_state(session_id)
        except Exception:  # noqa: BLE001 - session record may not be indexed yet
            return
        await self.hub.broadcast_session(session_id, {"ev": "state", "state": state})

    # ---- checklist CRUD -------------------------------------------------------

    def _ensure_checklist(self, target: str) -> dict[str, Any]:
        cl = self._checklists.get(target)
        if cl is None:
            cl = {"initialized": True, "items": _default_checklist_entries()}
            self._checklists[target] = cl
        cl["items"] = _with_defaults(cl["items"])
        return cl

    def get_checklist(self, session_id: str) -> list[dict[str, Any]]:
        target = self._resolve(session_id)
        cl = self._checklists.get(target)
        if cl is None:
            return _default_checklist_entries(0.0)
        return [dict(it) for it in _with_defaults(list(cl.get("items") or ()))]

    @staticmethod
    def _refuse_default(entry: dict[str, Any]) -> None:
        if entry.get("default") or entry["id"] in DEFAULT_IDS:
            raise TaskStatusError(f"「{entry['title']}」是默认验收标准，不能修改或删除；每次标记完成都要核对它。")

    def _next_item_id(self, existing: list[dict[str, Any]]) -> str:
        used = {it["id"] for it in existing}
        idx = 1
        while f"c{idx}" in used:
            idx += 1
        return f"c{idx}"

    async def add_checklist_item(
        self,
        session_id: str,
        title: Any,
        *,
        description: Any = "",
        item_id: Any = None,
    ) -> dict[str, Any]:
        clean_title = normalize_checklist_title(title)
        clean_desc = normalize_checklist_desc(description)
        target = self._resolve(session_id)
        cl = self._ensure_checklist(target)
        items: list[dict[str, Any]] = cl["items"]
        if len(items) >= MAX_CHECKLIST_ITEMS:
            raise TaskStatusError(f"checklist 项目数量已达上限（最多 {MAX_CHECKLIST_ITEMS} 项）")
        if item_id not in (None, ""):
            cid = str(item_id).strip()
            if not CHECKLIST_ID_RE.fullmatch(cid):
                raise TaskStatusError("id 只能包含字母、数字、下划线和短横线（1-40 字符）")
            if any(it["id"] == cid for it in items):
                raise TaskStatusError(f"checklist 中已存在 ID 为 {cid!r} 的项目")
        else:
            cid = self._next_item_id(items)
        now = time.time()
        entry = {
            "id": cid,
            "title": clean_title,
            "description": clean_desc,
            "default": False,
            "createdAt": now,
            "updatedAt": now,
        }
        items.append(entry)
        self._save()
        if target in self._items:
            await self._announce(target)
        return dict(entry)

    async def update_checklist_item(
        self,
        session_id: str,
        item_id: Any,
        *,
        title: Any = None,
        description: Any = None,
    ) -> dict[str, Any]:
        cid = str(item_id or "").strip()
        if not cid:
            raise TaskStatusError("id 不能为空")
        if title is None and description is None:
            raise TaskStatusError("至少提供 title 或 description 之一进行修改")
        target = self._resolve(session_id)
        cl = self._ensure_checklist(target)
        entry = next((it for it in cl["items"] if it["id"] == cid), None)
        if entry is None:
            raise TaskStatusError(f"找不到 checklist 项目：{cid}")
        self._refuse_default(entry)
        if title is not None:
            entry["title"] = normalize_checklist_title(title)
        if description is not None:
            entry["description"] = normalize_checklist_desc(description)
        entry["updatedAt"] = time.time()
        self._save()
        if target in self._items:
            await self._announce(target)
        return dict(entry)

    async def remove_checklist_item(self, session_id: str, item_id: Any) -> dict[str, Any]:
        cid = str(item_id or "").strip()
        if not cid:
            raise TaskStatusError("id 不能为空")
        target = self._resolve(session_id)
        cl = self._ensure_checklist(target)
        items: list[dict[str, Any]] = cl["items"]
        idx = next((i for i, it in enumerate(items) if it["id"] == cid), None)
        if idx is None:
            raise TaskStatusError(f"找不到 checklist 项目：{cid}")
        self._refuse_default(items[idx])
        removed = items.pop(idx)
        self._save()
        if target in self._items:
            await self._announce(target)
        return dict(removed)

    # ---- task status public API -----------------------------------------------

    def view(self, session_id: str) -> dict[str, Any] | None:
        target = self._resolve(session_id)
        item = self._items.get(target)
        if item is None:
            return None
        reminder_at: float | None = None
        if (
            item["status"] == "interrupted"
            and item.get("nudgedAt") is None
            and not item.get("reminderSuppressed")
            and item.get("interruptedAt") is not None
            and self.reminder_seconds > 0
        ):
            reminder_at = float(item["interruptedAt"]) + self.reminder_seconds
        return {
            "sessionId": target,
            "status": item["status"],
            "label": STATUS_LABELS[item["status"]],
            "reason": item["reason"],
            "updatedAt": item["updatedAt"],
            "interruptedAt": item.get("interruptedAt"),
            "nudgedAt": item.get("nudgedAt"),
            "reminderAt": reminder_at,
            "checklist": self.get_checklist(target),
            "checklistCompletions": [dict(c) for c in (item.get("checklistCompletions") or ())],
        }

    async def set_status(
        self,
        session_id: str,
        status: Any,
        reason: Any,
        *,
        checklist_completions: Any = None,
    ) -> dict[str, Any]:
        canonical = normalize_status(status)
        clean_reason = normalize_reason(reason)
        target = self._resolve(session_id)
        now = time.time()
        prev = self._items.get(target)

        completions: list[dict[str, Any]] = []
        if canonical == "completed":
            items = self.get_checklist(target)
            completions = _parse_completions(checklist_completions, items)

        if canonical == "interrupted":
            # Keep the original interruption timestamp and nudgedAt when refining reason within the
            # same un-suppressed interruption episode so a reminder can never fire more than once.
            same_episode = prev is not None and prev.get("status") == "interrupted" and not prev.get("reminderSuppressed")
            interrupted_at = float(prev["interruptedAt"]) if same_episode and prev.get("interruptedAt") is not None else now
            nudged_at = prev.get("nudgedAt") if same_episode else None
            nudge_uuid = prev.get("nudgeMessageUuid") if same_episode else None
            retry_count = int(prev.get("retryCount") or 0) if same_episode else 0
            next_retry_at = prev.get("nextRetryAt") if same_episode else None
            entry: dict[str, Any] = {
                "sessionId": target,
                "status": canonical,
                "reason": clean_reason,
                "updatedAt": now,
                "interruptedAt": interrupted_at,
                "nudgedAt": nudged_at,
                "nudgeMessageUuid": nudge_uuid,
                "reminderSuppressed": False,
                "retryCount": retry_count,
                "nextRetryAt": next_retry_at,
                "checklistCompletions": [],
            }
        else:
            entry = {
                "sessionId": target,
                "status": canonical,
                "reason": clean_reason,
                "updatedAt": now,
                "interruptedAt": None,
                "nudgedAt": None,
                "nudgeMessageUuid": None,
                "reminderSuppressed": False,
                "retryCount": 0,
                "nextRetryAt": None,
                "checklistCompletions": completions,
            }

        self._items[target] = entry
        self._save()
        await self._announce(target)
        out = self.view(target)
        assert out is not None
        return out

    async def clear(self, session_id: str) -> bool:
        target = self._resolve(session_id)
        removed = self._items.pop(target, None)
        if removed is None:
            return False
        self._save()
        await self._announce(target)
        return True

    async def on_user_message(self, session_id: str) -> None:
        """Called when the user sends a prompt: cancel any pending "user may be away" reminder."""
        target = self._resolve(session_id)
        entry = self._items.get(target)
        if entry is None or entry.get("status") != "interrupted":
            return
        if entry.get("nudgedAt") is not None or entry.get("reminderSuppressed"):
            return
        entry["reminderSuppressed"] = True
        entry["retryCount"] = 0
        entry["nextRetryAt"] = None
        self._save()
        await self._announce(target)

    async def reassign(self, old_session_id: str, new_session_id: str) -> bool:
        """Move a session's task status and checklist to its handoff target."""
        moved = False
        entry = self._items.pop(old_session_id, None)
        if entry is not None:
            entry["sessionId"] = new_session_id
            self._items[new_session_id] = entry
            moved = True
        cl = self._checklists.pop(old_session_id, None)
        if cl is not None:
            self._checklists[new_session_id] = cl
            moved = True
        if moved:
            self._save()
        return moved

    # ---- reminder watcher -----------------------------------------------------

    async def loop(self) -> None:
        await asyncio.sleep(5.0)
        while True:
            try:
                await self._tick()
            except Exception:  # noqa: BLE001 - keep the watcher alive
                log.exception("task status watcher tick failed")
            await asyncio.sleep(CHECK_INTERVAL)

    async def _tick(self) -> None:
        if self.hub.closing or self.hub.reload_ready.is_set() or self.hub.delivery is None:
            return
        threshold = self.reminder_seconds
        if threshold <= 0:
            return
        now = time.time()
        due: list[str] = []
        for sid, entry in list(self._items.items()):
            if entry.get("status") != "interrupted":
                continue
            if entry.get("nudgedAt") is not None or entry.get("reminderSuppressed"):
                continue
            interrupted_at = entry.get("interruptedAt")
            if interrupted_at is None or (now - float(interrupted_at)) < threshold:
                continue
            next_retry = entry.get("nextRetryAt")
            if next_retry is not None and now < float(next_retry):
                continue
            target = self._resolve(sid)
            if target in self._in_flight:
                continue
            # Wait if the session is actively working; if it is idle or stopped, delivery.send will resume it.
            if self.hub.session_working(target) is True:
                continue
            due.append(sid)

        if due:
            results = await asyncio.gather(*(self._nudge(sid) for sid in due), return_exceptions=True)
            for sid, res in zip(due, results):
                if isinstance(res, Exception):
                    log.exception("task status reminder for %s failed", sid[:8], exc_info=res)

    async def _nudge(self, sid: str) -> bool:
        entry = self._items.get(sid)
        if entry is None or entry.get("status") != "interrupted":
            return False
        if entry.get("nudgedAt") is not None or entry.get("reminderSuppressed"):
            return False
        target = self._resolve(sid)
        if target != sid:
            self._items.pop(sid, None)
            entry["sessionId"] = target
            self._items[target] = entry
        if target in self._in_flight:
            return False
        if self.hub.delivery is None or self.hub.closing or self.hub.reload_ready.is_set():
            return False
        if self.hub.session_working(target) is True:
            return False

        template = getattr(self.hub.cfg, "task_interrupted_reminder_message", "")
        text = render_reminder(template, minutes=self.reminder_minutes, reason=str(entry.get("reason") or ""))
        msg_uuid = str(uuidlib.uuid4())
        self._in_flight.add(target)
        try:
            await self.hub.delivery.send(target, text, [], msg_uuid)
        except Exception as exc:  # noqa: BLE001
            err_lower = str(exc).lower()
            retries = int(entry.get("retryCount") or 0)
            permanent = any(marker in err_lower for marker in PERMANENT_ERRORS)
            if permanent or retries >= len(RETRY_DELAYS):
                log.warning("task status reminder for %s dropped: %s", target[:8], exc)
                entry["reminderSuppressed"] = True
                entry["nextRetryAt"] = None
            else:
                delay = RETRY_DELAYS[retries]
                entry["retryCount"] = retries + 1
                entry["nextRetryAt"] = time.time() + delay
                log.warning(
                    "task status reminder for %s failed (attempt %d): %s; retrying in %ds",
                    target[:8], retries + 1, exc, delay,
                )
            self._save()
            return False
        finally:
            self._in_flight.discard(target)

        # Re-check entry in case the status was changed while delivery was in flight.
        current = self._items.get(target)
        if current is entry and current.get("status") == "interrupted":
            current["nudgedAt"] = time.time()
            current["nudgeMessageUuid"] = msg_uuid
            current["retryCount"] = 0
            current["nextRetryAt"] = None
            self._save()
            await self._announce(target)
        log.info("task status reminder sent to %s after %d min in interrupted state", target[:8], self.reminder_minutes)
        return True
