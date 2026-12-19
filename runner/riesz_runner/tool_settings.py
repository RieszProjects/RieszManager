"""Persistent global enable/disable settings for Riesz Manager's agent tools.

Stores disabled built-in MCP tool names and the server browser MCP toggle under
`<state_dir>/tool_settings.json`. Storing disabled names (rather than an
allowlist) ensures newly added tools start enabled by default after upgrades.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .hub import Hub

log = logging.getLogger(__name__)

BROWSER_GROUP_ID = "browser"


class ToolSettingsError(Exception):
    """Invalid tool settings mutation."""


class ToolSettings:
    """Global enable/disable state for built-in `riesz` tools and `browser` MCP."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._disabled: set[str] = set()
        self._browser_enabled: bool = True
        self._load()

    def _load(self) -> None:
        if not self.path.is_file():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            log.warning("failed to read %s: %s; using defaults", self.path, exc)
            return
        if not isinstance(raw, dict):
            return
        disabled = raw.get("disabledTools")
        if isinstance(disabled, list):
            self._disabled = {str(item) for item in disabled if isinstance(item, str) and item}
        if isinstance(raw.get("browserEnabled"), bool):
            self._browser_enabled = raw["browserEnabled"]

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "disabledTools": sorted(self._disabled),
            "browserEnabled": self._browser_enabled,
        }
        tmp = self.path.with_name(f".{self.path.name}.{os.getpid()}.tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, self.path)

    def is_tool_enabled(self, name: str) -> bool:
        return name not in self._disabled

    def is_browser_enabled(self) -> bool:
        return self._browser_enabled

    def set_tool(self, name: str, enabled: bool) -> None:
        from .tools import BY_NAME
        if name not in BY_NAME:
            raise ToolSettingsError(f"未知的工具：{name}")
        if enabled:
            self._disabled.discard(name)
        else:
            self._disabled.add(name)
        self._save()

    def set_group(self, group_id: str, enabled: bool) -> None:
        if group_id == BROWSER_GROUP_ID:
            self._browser_enabled = bool(enabled)
            self._save()
            return
        from .tools import TOOL_GROUPS_BY_ID, TOOLS
        if group_id not in TOOL_GROUPS_BY_ID:
            raise ToolSettingsError(f"未知的工具分组：{group_id}")
        names = [t.name for t in TOOLS if t.group == group_id]
        if enabled:
            self._disabled.difference_update(names)
        else:
            self._disabled.update(names)
        self._save()

    def set_all(self, enabled: bool) -> None:
        from .tools import TOOLS
        if enabled:
            self._disabled.clear()
            self._browser_enabled = True
        else:
            self._disabled = {t.name for t in TOOLS}
            self._browser_enabled = False
        self._save()

    def reset(self) -> None:
        self.set_all(True)

    def _browser_status(self, hub: Hub) -> tuple[bool, str | None]:
        browser = getattr(hub, "browser", None)
        if browser is None:
            return False, "未配置服务器浏览器"
        if not browser.enabled:
            return False, "已在配置文件中关闭（RUNNER_BROWSER_ENABLED=false）"
        if not browser.chrome_bin:
            return False, "宿主机未检测到 Chrome 或 Chromium"
        if not browser.mcp_ready or not getattr(hub, "_browser_mcp", None):
            return False, "未检测到 chrome-devtools-mcp"
        return True, None

    def describe(self, hub: Hub) -> dict[str, Any]:
        """Structured view of all tool groups and their current toggle state for Settings."""
        from .tools import TOOL_GROUPS, TOOLS

        by_group: dict[str, list[dict[str, Any]]] = {g.id: [] for g in TOOL_GROUPS}
        for tool in TOOLS:
            by_group.setdefault(tool.group, []).append({
                "name": tool.name,
                "label": tool.label or tool.name,
                "description": tool.description,
                "readOnly": tool.read_only,
                "enabled": self.is_tool_enabled(tool.name),
            })

        groups: list[dict[str, Any]] = []
        total_tools = 0
        enabled_tools = 0
        for group in TOOL_GROUPS:
            items = by_group.get(group.id, [])
            on_count = sum(1 for item in items if item["enabled"])
            total_tools += len(items)
            enabled_tools += on_count
            groups.append({
                "id": group.id,
                "label": group.label,
                "description": group.description,
                "kind": "builtin",
                "available": True,
                "unavailableReason": None,
                "enabled": on_count == len(items) and len(items) > 0,
                "partial": 0 < on_count < len(items),
                "enabledCount": on_count,
                "totalCount": len(items),
                "tools": items,
            })

        browser_available, browser_reason = self._browser_status(hub)
        browser_on = browser_available and self._browser_enabled
        groups.append({
            "id": BROWSER_GROUP_ID,
            "label": "服务器浏览器",
            "description": "通过 chrome-devtools-mcp 操作宿主机常驻 Chrome，共享已登录网页会话",
            "kind": "mcp",
            "available": browser_available,
            "unavailableReason": browser_reason,
            "enabled": self._browser_enabled if browser_available else False,
            "partial": False,
            "enabledCount": 1 if browser_on else 0,
            "totalCount": 1 if browser_available else 0,
            "tools": [],
        })

        has_disabled = bool(self._disabled) or (browser_available and not self._browser_enabled)
        return {
            "groups": groups,
            "summary": {
                "enabledBuiltin": enabled_tools,
                "totalBuiltin": total_tools,
                "browserAvailable": browser_available,
                "browserEnabled": browser_on,
                "hasDisabled": has_disabled,
            },
        }
