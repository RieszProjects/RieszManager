"""MiniMax Code CLI sessions through its official ACP server (`mcode acp`).

The CLI keeps its own MiniMax login (`mcode login --region cn`, or
`mcode login --region global` for a Global account). This driver never reads
or copies its credentials. mcode's permission mode is a separate ACP config
option (`permissionMode`), not its interaction mode (default/plan), so it is
what maps to Riesz Manager's permission tiers. Model, thinking effort and
context-window settings come from the same configOptions response.

`mcode acp` reserves a session lazily: `session/new` returns its control
state, and mcode persists it when the first prompt is sent. We use that
official call both to start a real session and to check login / read the
model catalogue without starting a turn.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from typing import Any

from .acp import AcpDriver
from .base import Capabilities, Mode
from .jsonrpc import JsonRpcError

log = logging.getLogger(__name__)

MCODE_API_KEY_VARS = ("MCODE_PROVIDER_API_KEY", "MINIMAX_API_KEY")

# Values and labels from mcode's ACP permission control (checked against
# @minimax-ai/code 0.8.9). The labels are the web app's Chinese descriptions;
# the option ids are mcode's own and are sent back unchanged.
MODES = [
    Mode("default", "逐项确认", "ask", "工具按 MiniMax Code 的权限规则逐项询问你"),
    Mode("auto", "自动", "auto", "自动执行操作；高风险调用仍由 MiniMax Code 先询问"),
    Mode("bypassPermissions", "完全权限", "full", "不再询问工具权限（仍受 MiniMax Code 自身不可绕过的安全限制约束）"),
]
MODES_BY_ID = {m.id: m for m in MODES}
MODE_TIERS = {m.id: m.tier for m in MODES}

# These are the ids mcode 0.8.9 emits in SessionConfigOption. Some are also
# accepted as aliases in newer versions; category is the stable discriminator.
PERMISSION_OPTION = "permissionMode"
MODEL_OPTION = "model"
EFFORT_OPTION = "thinkingEffort"
CONTEXT_OPTION = "contextWindow"
MODEL_META = "minimax-code/model"

# mcode 0.8.9 otherwise infers the account region from the machine's timezone.
# The Linux container runs in UTC, which picks Global even for a China account,
# so both login hints name the region explicitly. A successful login stores
# that choice for the ACP process, which then uses the same region.
NO_LOGIN_ERROR = (
    "未登录 MiniMax Code：请在运行 runner 的机器上以 runner 用户执行 "
    "`mcode login --region cn`（中国大陆账号）或 `mcode login --region global`"
    "（国际区账号），然后刷新页面重试。"
)


def subscription_env(env: dict[str, str]) -> dict[str, str]:
    """Remove MiniMax API-key variables so login probing uses only mcode's own login."""
    out = dict(env)
    for name in MCODE_API_KEY_VARS:
        out.pop(name, None)
    return out


class McodeDriver(AcpDriver):
    harness = "mcode"
    capabilities = Capabilities(queue=True, approve_for_session=True, user_questions=True,
                                model_switch="next-turn", effort_switch="next-turn")
    default_modes = MODES

    def __init__(self, *, mcode: str = "mcode", **kwargs: Any) -> None:
        super().__init__(argv=[mcode, "acp"], **kwargs)
        self.mode = self.mode or "default"
        self._permission_values: list[str] = []
        self._permission_current: str | None = None
        self._current_model: str | None = None
        self._interaction_mode: str | None = None
        self._effort_values: list[str] = []
        self._effort_current: str | None = None
        self._context_current: str | None = None

    def _env(self) -> dict[str, str]:
        return subscription_env(super()._env())

    # ---- ACP control state --------------------------------------------------------------

    def _model_entry(self, value: str, name: Any = None, description: Any = None,
                     meta: Any = None) -> dict[str, Any]:
        entry: dict[str, Any] = {"value": value, "displayName": str(name or value), "description": str(description or "")}
        raw_meta = meta.get(MODEL_META) if isinstance(meta, dict) else None
        if not isinstance(raw_meta, dict):
            return entry
        thinking = raw_meta.get("thinking")
        if isinstance(thinking, dict):
            efforts = [str(v) for v in thinking.get("effortOptions") or () if isinstance(v, str) and v]
            if efforts:
                entry["supportedEffortLevels"] = efforts
                default_effort = thinking.get("defaultEffort")
                if isinstance(default_effort, str) and default_effort:
                    entry["defaultEffort"] = default_effort
        context = raw_meta.get("contextLimit")
        if isinstance(context, int) and not isinstance(context, bool) and context > 0:
            entry["contextWindow"] = context
        return entry

    def _models_from_option(self, option: dict[str, Any]) -> list[dict[str, Any]]:
        out = []
        for raw in option.get("options") or ():
            if not isinstance(raw, dict) or not isinstance(raw.get("value"), str) or not raw["value"]:
                continue
            out.append(self._model_entry(raw["value"], raw.get("name"), raw.get("description"), raw.get("_meta")))
        return out

    def _ingest_control(self, state: dict[str, Any]) -> None:
        """Remember a session/new, set_* response, or config_option_update snapshot."""
        if not isinstance(state, dict):
            return
        modes = state.get("modes")
        if isinstance(modes, dict) and isinstance(modes.get("currentModeId"), str):
            # mcode's session/set_mode only changes default <-> plan. It is an
            # orthogonal workflow choice, not a permission tier; do not let
            # current_mode_update overwrite the permission mode below.
            self._interaction_mode = modes["currentModeId"]
        models = state.get("models")
        if isinstance(models, dict):
            available = models.get("availableModels")
            if isinstance(available, list):
                parsed = []
                for raw in available:
                    if not isinstance(raw, dict):
                        continue
                    value = raw.get("modelId") or raw.get("value")
                    if isinstance(value, str) and value:
                        parsed.append(self._model_entry(value, raw.get("name"), raw.get("description"), raw.get("_meta")))
                if parsed:
                    self._models = parsed
            if isinstance(models.get("currentModelId"), str) and models["currentModelId"]:
                self._current_model = models["currentModelId"]
        options = state.get("configOptions")
        if not isinstance(options, list):
            return
        saw_effort = False
        saw_context = False
        for option in options:
            if not isinstance(option, dict):
                continue
            option_id = str(option.get("id") or "")
            category = str(option.get("category") or "")
            if option_id == PERMISSION_OPTION or category == "_permission":
                values = [str(raw.get("value")) for raw in option.get("options") or ()
                          if isinstance(raw, dict) and raw.get("value") is not None]
                if values:
                    self._permission_values = values
                    current = option.get("currentValue")
                    self._permission_current = str(current) if current in values else None
                    built = []
                    for raw in option.get("options") or ():
                        if not isinstance(raw, dict) or raw.get("value") is None:
                            continue
                        value = str(raw["value"])
                        known = MODES_BY_ID.get(value)
                        if known is not None:
                            built.append(known)
                        else:
                            built.append(Mode(value, str(raw.get("name") or value), self._tier_of(value),
                                              str(raw.get("description") or "")))
                    if built:
                        self._modes = built
            elif option_id == MODEL_OPTION or category == "model":
                parsed = self._models_from_option(option)
                if parsed:
                    self._models = parsed
                current = option.get("currentValue")
                if isinstance(current, str) and current:
                    self._current_model = current
            elif option_id in (EFFORT_OPTION, "effort", "thought_level") or category == "thought_level":
                saw_effort = True
                values = [str(raw.get("value")) for raw in option.get("options") or ()
                          if isinstance(raw, dict) and raw.get("value") is not None]
                self._effort_values = values
                current = option.get("currentValue")
                self._effort_current = str(current) if current in values else None
            elif option_id in (CONTEXT_OPTION, "context_window", "contextLimit") or category == "model_config":
                saw_context = True
                current = option.get("currentValue")
                self._context_current = str(current) if current is not None else None
        if not saw_effort:
            self._effort_values = []
            self._effort_current = None
        if not saw_context:
            self._context_current = None

    def _tier_of(self, mode_id: str) -> str:
        if mode_id in MODE_TIERS:
            return MODE_TIERS[mode_id]
        return self.mode_tier({"id": mode_id})

    def mode_tier(self, mode: dict[str, Any]) -> str:
        return MODE_TIERS.get(str(mode.get("id") or ""), super().mode_tier(mode))

    async def _adopt(self, res: dict[str, Any]) -> None:
        """Adopt mcode's control state, then apply the requested mode/model/effort."""
        assert self.peer is not None
        self._ingest_control(res or {})
        # Keep the requested values locally: a config_option_update caused by
        # applying one of them reports the other current values and must not
        # replace the other choices we are about to apply.
        wanted_mode = self.mode
        wanted_model = self.model
        wanted_effort = self.effort

        if self._permission_values:
            wanted = wanted_mode if wanted_mode in self._permission_values else None
            if wanted and wanted != self._permission_current:
                with contextlib.suppress(JsonRpcError):
                    reply = await self.peer.request("session/set_config_option", {
                        "sessionId": self.session_id, "configId": PERMISSION_OPTION, "value": wanted,
                    }, timeout=30)
                    self._ingest_control(reply or {})
            if self._permission_current in self._permission_values:
                self.mode = self._permission_current
            elif wanted:
                self.mode = wanted
            elif self._permission_current:
                self.mode = self._permission_current
        elif not self.mode:
            self.mode = "default"

        if wanted_model and wanted_model != self._current_model:
            with contextlib.suppress(JsonRpcError):
                reply = await self.peer.request("session/set_model", {
                    "sessionId": self.session_id, "modelId": wanted_model,
                }, timeout=30)
                self._ingest_control(reply or {})
        if self._current_model:
            self.model = self._current_model

        if wanted_effort is not None and wanted_effort in self._effort_values and wanted_effort != self._effort_current:
            with contextlib.suppress(JsonRpcError):
                reply = await self.peer.request("session/set_config_option", {
                    "sessionId": self.session_id, "configId": EFFORT_OPTION, "value": wanted_effort,
                }, timeout=30)
                self._ingest_control(reply or {})
        # The config option is authoritative: a model without thinking control
        # has no effort setting, and an omitted selection means its default.
        self.effort = self._effort_current

    async def authenticate(self, error: JsonRpcError) -> bool:
        text = error.message.lower()
        if any(word in text for word in ("auth", "login", "sign in")):
            raise JsonRpcError(-32000, NO_LOGIN_ERROR) from error
        return False

    # ---- user changes ------------------------------------------------------------------

    async def set_mode(self, mode: str) -> None:
        if mode not in {m.id for m in self.modes()}:
            raise ValueError(f"unknown mode {mode}")
        if self.peer is not None and self.ready:
            reply = await self.peer.request("session/set_config_option", {
                "sessionId": self.session_id, "configId": PERMISSION_OPTION, "value": mode,
            }, timeout=30)
            self._ingest_control(reply or {})
            self.mode = self._permission_current if self._permission_current in self._permission_values else mode
        else:
            self.mode = mode
        await self.emit_state()

    async def set_model(self, model: str | None) -> None:
        if model and self.peer is not None and self.ready:
            reply = await self.peer.request("session/set_model", {"sessionId": self.session_id, "modelId": model}, timeout=30)
            self._ingest_control(reply or {})
            self.model = self._current_model or model
            self.effort = self._effort_current
        else:
            self.model = model
        await self.emit_state()

    async def set_effort(self, effort: str | None) -> None:
        if effort is not None and effort not in self._effort_values:
            raise ValueError(f"unknown effort {effort}")
        if effort is not None and self.peer is not None and self.ready:
            reply = await self.peer.request("session/set_config_option", {
                "sessionId": self.session_id, "configId": EFFORT_OPTION, "value": effort,
            }, timeout=30)
            self._ingest_control(reply or {})
            self.effort = self._effort_current or effort
        else:
            self.effort = effort
        await self.emit_state()

    async def _notification(self, method: str, params: Any) -> None:
        if method == "session/update":
            update = (params or {}).get("update") or {}
            kind = update.get("sessionUpdate")
            if kind == "current_mode_update":
                # Interaction mode (plan vs normal), not a permission mode.
                now_mono = time.monotonic()
                self._last_update = now_mono
                self.last_event_at = now_mono
                self._interaction_mode = update.get("currentModeId") or self._interaction_mode
                return
            if kind == "config_option_update":
                now_mono = time.monotonic()
                self._last_update = now_mono
                self.last_event_at = now_mono
                self._ingest_control({"configOptions": update.get("configOptions") or []})
                if not self._loading:
                    if self._permission_current in self._permission_values:
                        self.mode = self._permission_current
                    if self._current_model:
                        self.model = self._current_model
                    self.effort = self._effort_current
                    await self.emit_state()
                return
        await super()._notification(method, params)


async def _ignore_event(_driver: Any, _event: dict[str, Any]) -> None:
    return None


async def probe_models(mcode: str, cwd: str, env: dict[str, str], timeout: float = 20.0) -> list[dict[str, Any]] | None:
    """Check mcode's own login and list models through ACP, without a prompt.

    `None` means the probe failed (usually not signed in); an empty list means
    it signed in but advertised no model. ACP `session/new` reserves an id
    lazily and no turn is started, so this does not persist a conversation.
    """
    driver = McodeDriver(mcode=mcode, cwd=cwd, sink=_ignore_event, env=subscription_env(env))
    try:
        await asyncio.wait_for(driver.start(), timeout)
        return await driver.models()
    except Exception as exc:  # noqa: BLE001 - a failed probe is simply "not logged in"
        log.debug("mcode login probe failed: %s", exc)
        return None
    finally:
        with contextlib.suppress(Exception):
            await driver.stop()
