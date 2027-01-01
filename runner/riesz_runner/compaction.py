"""Per-harness native auto-compaction overrides, read only when starting a CLI."""
from __future__ import annotations

import json
import logging
from pathlib import Path

# A bare integer denotes tokens. Percentages always carry the suffix, including on disk.
UNITS = {"claude": ("tokens",), "codex": ("tokens",), "antigravity": ("%", "tokens"),
         "gemini": ("%",), "dsh": ("%",)}


def codex_reference() -> dict:
    from .drivers.codex import window_bounds, codex_compact_at

    normal, maximum = window_bounds(None)
    return {"value": str(codex_compact_at(normal, reported=False)),
            "cap": codex_compact_at(maximum, reported=False)}


def defaults(agy_model: str, claude: dict[str, int] | None = None) -> dict[str, dict]:
    """Settings references for the default models. Never pass these to the CLIs as overrides."""
    # Gemini CLI DEFAULT_COMPRESSION_THRESHOLD and dsh-compaction-basic DEFAULT_THRESHOLD_RATIO.
    result = {"gemini": {"value": "50%"}, "dsh": {"value": "80%"},
              "codex": codex_reference()}
    if claude and claude["autocompactBuffer"] > 0:
        limit = claude["maxTokens"] - claude["autocompactBuffer"]
        result["claude"] = {"value": str(limit), "cap": limit}
    # ACP reports the full window, not the server's auto-compact point. Only use a
    # reference verified with /context for this model, never infer one from other models.
    if agy_model == "gemini-4-carbon-high":
        result["antigravity"] = {"value": "512000", "window": 1048576, "estimate": True}
    return result


def validate(harness: str, value: str) -> None:
    if not isinstance(harness, str) or harness not in UNITS or not isinstance(value, str):
        raise ValueError("无效的工具或阈值")
    if not value:
        return
    unit = "%" if value.endswith("%") else "tokens"
    digits = value.removesuffix("%")
    if (unit not in UNITS[harness] or not digits.isascii() or not digits.isdecimal()
            or len(digits) > 10 or digits.startswith("0")
            or int(digits) > (100 if unit == "%" else 2**31 - 1)):
        raise ValueError("请输入正整数，百分比范围为 1–100")


def read(folder: Path) -> dict[str, str]:
    path = folder / "compaction.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("invalid compaction settings")
        for key, value in data.items():
            validate(key, value)
        return data
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        logging.getLogger(__name__).exception("Cannot read compaction settings")
        return {}


def update(folder: Path, changes: dict[str, str]) -> dict[str, str]:
    values = read(folder)
    for key, value in changes.items():
        validate(key, value)
        if key == "codex" and value:
            cap = codex_reference()["cap"]
            if int(value) > cap:
                raise ValueError(f"Codex 默认模型的自动压缩阈值不能超过 {cap:,} tokens")
        if value:
            values[key] = value
        else:
            values.pop(key, None)
    path = folder / "compaction.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(values), encoding="utf-8")
    tmp.replace(path)
    return values


def threshold(value: str, window: int) -> int:
    return max(1, window * int(value[:-1]) // 100) if value.endswith("%") else int(value)


def claude_window(value: str, limits: dict[str, int]) -> int:
    # Claude reserves part of its configured auto-compact window for output and compaction.
    return min(limits["maxTokens"], int(value) + limits["autocompactBuffer"])


def dsh_patch(folder: Path, value: str) -> str:
    path = folder / f"dsh-compact-{int(value[:-1])}.yml"
    text = json.dumps([{"id": "compaction-basic", "config": {"thresholdRatio": int(value[:-1]) / 100}}])
    if not path.exists() or path.read_text(encoding="utf-8") != text:
        path.write_text(text, encoding="utf-8")
    return str(path)
