"""Gemini CLI sessions, through its ACP mode (`gemini --acp`).

Gemini CLI signs in with a Gemini API key here (GEMINI_API_KEY): personal
Google accounts were moved to Antigravity CLI in June 2026, and Google's terms
rule out using a Gemini CLI login from other software. Gemini skips system
settings outside root-owned directories. Merge our overrides into a temporary
user profile (GEMINI_CLI_HOME) without changing HOME or moving transcripts.
"""

from __future__ import annotations

import json
import tempfile
from pathlib import Path
from typing import Any

from .acp import AcpDriver
from .base import Capabilities, Mode

MODES = [
    Mode("default", "逐项确认", "ask", "编辑文件和运行命令前都先问你"),
    Mode("autoEdit", "自动接受编辑", "edits", "编辑文件自动通过，命令仍需确认"),
    Mode("yolo", "全部自动", "full", "不再询问任何操作"),
    Mode("plan", "计划模式", "readonly", "只读，先给出计划"),
]
MODE_NAMES = {m.id: m.name for m in MODES}
DEFAULT_MODE = "default"

SETTINGS = {
    # Hide variables such as GEMINI_API_KEY from the commands it runs (off by default in Gemini CLI).
    "security": {"auth": {"selectedType": "gemini-api-key"}, "environmentVariableRedaction": {"enabled": True}},
    "privacy": {"usageStatisticsEnabled": False},
}


def settings_file(state_dir: Path, limit: str | None = None) -> str:
    name = f"system-settings-{int(limit[:-1])}.json" if limit else "system-settings.json"
    path = state_dir / "gemini" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    settings = dict(SETTINGS)
    if limit:
        settings["model"] = {"compressionThreshold": int(limit[:-1]) / 100}
    text = json.dumps(settings, indent=1)
    if not path.is_file() or path.read_text(encoding="utf-8") != text:
        path.write_text(text, encoding="utf-8")
    return str(path)


class GeminiDriver(AcpDriver):
    harness = "gemini"
    capabilities = Capabilities(queue=True, approve_for_session=True, user_questions=True, model_switch="next-turn", effort_switch="none")
    default_modes = MODES

    def __init__(self, *, gemini: str = "gemini", settings: str | None = None,
                 native_off: frozenset[str] = frozenset(), **kwargs: Any) -> None:
        super().__init__(argv=[gemini, "--acp", "--skip-trust"], **kwargs)
        self.mode = self.mode or DEFAULT_MODE
        self.settings = settings
        self.native_off = native_off
        self._profile: tempfile.TemporaryDirectory | None = None

    def _profile_home(self, env: dict[str, str], settings: Path) -> str:
        # Share the CLI's transcript directories so session/load still works when
        # this process exits. Never overwrite the user's settings or policy files.
        home = Path(env.get("GEMINI_CLI_HOME") or env.get("HOME") or Path.home()).resolve()
        original = home / ".gemini"
        source = original / "settings.json"
        data: dict[str, Any] = {}
        if source.is_file():
            import json5  # Gemini accepts comments in settings.json
            data = json5.loads(source.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Gemini CLI 的 settings.json 必须是 JSON 对象")
        for key, values in json.loads(settings.read_text(encoding="utf-8")).items():
            section = data.setdefault(key, {})
            for field, value in values.items():
                if isinstance(value, dict):
                    section.setdefault(field, {}).update(value)
                else:
                    section[field] = value
        if "subagents" in self.native_off:
            # enableAgents alone still exposes invoke_agent in ACP.
            excluded = data.setdefault("tools", {}).setdefault("exclude", [])
            if "invoke_agent" not in excluded:
                excluded.append("invoke_agent")
        if "memory" in self.native_off:
            data.setdefault("experimental", {})["autoMemory"] = False
        self._profile = tempfile.TemporaryDirectory(dir=settings.parent, prefix="profile-")
        root = Path(self._profile.name)
        folder = root / ".gemini"
        folder.mkdir(mode=0o700)
        for name in ("tmp", "history"):
            (original / name).mkdir(parents=True, exist_ok=True)
        for name in ("tmp", "history", "projects.json", "GEMINI.md", ".env", "policies", "skills",
                     "agents", "commands", "extensions", "config", "trustedFolders.json", "installation_id"):
            if (original / name).exists():
                (folder / name).symlink_to(original / name)
        if (home / ".agents").is_dir():
            (root / ".agents").symlink_to(home / ".agents")
        path = folder / "settings.json"
        path.touch(mode=0o600)
        path.write_text(json.dumps(data), encoding="utf-8")
        return str(root)

    def _env(self) -> dict[str, str]:
        env = super()._env()
        if self.settings:
            env["GEMINI_CLI_HOME"] = self._profile_home(env, Path(self.settings))
            env["GEMINI_CLI_AUTH_OVERRIDE"] = "gemini-api-key"
        return env

    def _cleanup_profile(self) -> None:
        if self._profile:
            self._profile.cleanup()
            self._profile = None

    async def start(self) -> None:
        try:
            await super().start()
        except BaseException:
            self._cleanup_profile()
            raise

    async def _exited(self, code: int | None) -> None:
        self._cleanup_profile()
        await super()._exited(code)

    def mode_name(self, mode: dict[str, Any]) -> str:
        return MODE_NAMES.get(str(mode.get("id")), super().mode_name(mode))
