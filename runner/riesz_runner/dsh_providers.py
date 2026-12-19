"""Riesz-owned DeepSeek Harness provider routes, model catalogs and write-only credentials.

A logical provider owns one API key and one shared model catalog. Each protocol
connection under it supplies only the wire protocol and Base URL; the store
expands every connection into its own additive DSH provider row. DSH itself only
accepts one ``api`` and one ``baseURL`` per provider row.
"""

from __future__ import annotations

import copy
import asyncio
import ipaddress
import json
import math
import os
import re
import socket
import time
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import aiohttp

from .config import Config


APIS = ("openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai")
API_LABELS = {
    "openai-completions": "OpenAI Chat Completions",
    "openai-responses": "OpenAI Responses",
    "anthropic-messages": "Anthropic Messages",
    "google-generative-ai": "Google Generative AI",
}

# Harness compatibility belongs to the protocol connection, not to a URL field
# per harness. A future harness that can use an existing protocol joins this
# list and reuses the same connection instead of duplicating its Base URL.
HARNESS_SUPPORT: tuple[dict[str, Any], ...] = (
    {"id": "dsh", "name": "DeepSeek Harness", "apis": frozenset(APIS)},
)

EFFORTS = ("off", "minimal", "low", "medium", "high", "xhigh", "max")
ID_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,49}")
# A connection id is also its DSH provider key. Legacy connections use
# ``dsh-<provider-id>``; additional connections may carry a short suffix.
ROUTE_RE = re.compile(r"(?P<id>dsh-[a-z0-9][a-z0-9-]{0,79}):key")
REDACTED = "__RIESZ_WRITE_ONLY__"
MAX_DOCUMENT_BYTES = 1_000_000
MAX_DISCOVERY_BYTES = 4_000_000
HTTP_TIMEOUT = aiohttp.ClientTimeout(total=30)

# The public provider-row schema in DSH 0.3.0-rc.2. Keeping this list explicit
# prevents arbitrary Loader/plugin configuration from being uploaded through the API.
PROVIDER_FIELDS = {
    "displayName", "api", "baseURL", "apiKeyEnv", "headers", "models", "modelOverrides", "compat",
    "defaultContextWindow", "defaultMaxTokens", "defaultInput", "reasoning", "thinkingBudgets", "cacheRetention",
    "transport", "timeoutMs", "websocketConnectTimeoutMs", "streamIdleTimeoutMs", "retryPolicy",
    "maxRequestImageBytes", "maxRequestImages", "imageOffloadCountQuantum", "requestImageBudgetCount",
    "requestImagePixelBudget", "requestImageMaxDimension", "requestImageMaxBytes",
}
MODEL_FIELDS = {"id", "name", "contextWindow", "maxTokens", "input", "reasoningEfforts", "compat"}
CONNECTION_FIELDS = {"id", "api", "baseURL", "headers", "allowPrivateNetwork"}
RECORD_FIELDS = {"config", "connections", "defaultModel", "updatedAt", "keyUpdatedAt"}
STORED_CONNECTION_FIELDS = CONNECTION_FIELDS | {"configVersion", "keyAuthorized"}


def harnesses_for(api: str) -> list[dict[str, str]]:
    """Harnesses that can use a connection speaking this wire protocol."""
    return [{"id": item["id"], "name": item["name"]} for item in HARNESS_SUPPORT
            if api in item["apis"]]


def harness_support() -> list[dict[str, Any]]:
    """The protocol-capability table the settings UI uses for unsaved connections."""
    return [{"id": item["id"], "name": item["name"], "apis": [api for api in APIS if api in item["apis"]]}
            for item in HARNESS_SUPPORT]


def default_connection_id(provider_id: str) -> str:
    """The pre-connection-schema route, kept stable for existing sessions."""
    return f"dsh-{provider_id}"


def managed_connection(route: str | None) -> str | None:
    """The DSH provider key inside a Riesz-managed route, or None."""
    found = ROUTE_RE.fullmatch(route or "")
    return found.group("id") if found else None


def env_for(provider_id: str) -> str:
    return "RIESZ_DSH_" + provider_id.upper().replace("-", "_") + "_API_KEY"


def _json_value(value: Any, depth: int = 0) -> None:
    if depth > 12:
        raise DshProviderError("provider configuration is nested too deeply")
    if value is None or isinstance(value, (str, bool, int)):
        return
    if isinstance(value, float):
        if not math.isfinite(value):
            raise DshProviderError("provider configuration numbers must be finite")
        return
    if isinstance(value, list):
        for item in value:
            _json_value(item, depth + 1)
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str) or len(key) > 200:
                raise DshProviderError("invalid configuration key")
            _json_value(item, depth + 1)
        return
    raise DshProviderError("provider configuration must contain JSON values only")


def _positive_int(value: Any, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= 100_000_000:
        raise DshProviderError(f"{field} must be a positive integer")
    return value


def validate_model(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict) or set(raw) - MODEL_FIELDS:
        raise DshProviderError("invalid or unsupported model fields")
    model = copy.deepcopy(raw)
    model_id = model.get("id")
    if not isinstance(model_id, str) or not model_id.strip() or len(model_id) > 256 or any(ord(c) < 32 for c in model_id):
        raise DshProviderError("each model needs a valid id")
    model["id"] = model_id.strip()
    if "name" in model and (not isinstance(model["name"], str) or len(model["name"]) > 256):
        raise DshProviderError("invalid model name")
    for field in ("contextWindow", "maxTokens"):
        if field in model:
            _positive_int(model[field], field)
    if "input" in model:
        values = model["input"]
        if not isinstance(values, list) or not values or any(v not in ("text", "image") for v in values):
            raise DshProviderError("model input must contain text and/or image")
    efforts = model.get("reasoningEfforts")
    if efforts is not None and efforts is not False:
        if not isinstance(efforts, dict) or not efforts or set(efforts) - set(EFFORTS):
            raise DshProviderError("invalid reasoningEfforts")
        normalized_efforts: dict[str, str | None] = {}
        for level, wire in efforts.items():
            if level == "off" and wire is None:
                normalized_efforts[level] = None
                continue
            if not isinstance(wire, str) or not wire.strip():
                raise DshProviderError("reasoning effort mappings need a non-empty wire value")
            normalized_efforts[level] = wire.strip()
        model["reasoningEfforts"] = normalized_efforts
    _json_value(model)
    return model


def validate_base_url(value: Any) -> str:
    if not isinstance(value, str) or len(value) > 2000:
        raise DshProviderError("baseURL must be a URL")
    value = value.strip().rstrip("/")
    if "?" in value or "#" in value:
        raise DshProviderError("baseURL cannot contain query or fragment")
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as exc:
        raise DshProviderError("invalid baseURL") from exc
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise DshProviderError("baseURL must be an HTTP(S) URL without userinfo")
    if parsed.query or parsed.fragment or (port is not None and not 1 <= port <= 65535):
        raise DshProviderError("baseURL cannot contain credentials, query or fragment")
    return value


def _address(value: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    address = ipaddress.ip_address(value.split("%", 1)[0])
    return getattr(address, "ipv4_mapped", None) or address


class _PinnedResolver(aiohttp.resolver.AbstractResolver):
    """Resolve only the validated URL host, to the addresses checked above."""

    def __init__(self, hostname: str, addresses: list[str]) -> None:
        self.hostname = hostname
        self.addresses = addresses

    async def resolve(self, host: str, port: int = 0, family: int = socket.AF_INET) -> list[dict[str, Any]]:
        if host != self.hostname:
            raise OSError("unexpected discovery host")
        out = []
        for value in self.addresses:
            address = _address(value)
            out.append({"hostname": host, "host": value, "port": port,
                        "family": socket.AF_INET6 if address.version == 6 else socket.AF_INET,
                        "proto": socket.IPPROTO_TCP, "flags": 0})
        return out

    async def close(self) -> None:
        return None


class DshProviderError(Exception):
    pass


class DshProviders:
    def __init__(self, cfg: Config) -> None:
        self.path = cfg.state_dir / "dsh-providers.json"
        self.keys_dir = cfg.state_dir / "dsh-keys"

    # ---- storage ---------------------------------------------------------------------

    @staticmethod
    def _validate_stored_record(provider_id: str, raw: dict[str, Any]) -> None:
        """Validate a registry record before any read or write observes it.

        A registry is local state, but a malformed entry must still fail as a
        domain error: otherwise a single bad connection can turn the whole
        harness listing into a 500 or let set_key change the key before the
        registry write fails.
        """
        def invalid() -> None:
            raise DshProviderError("provider registry is invalid")

        if set(raw) - RECORD_FIELDS or not {"config", "connections", "defaultModel", "updatedAt"} <= set(raw):
            invalid()
        config = raw.get("config")
        if not isinstance(config, dict) or set(config) - PROVIDER_FIELDS:
            invalid()
        if config.get("apiKeyEnv") != env_for(provider_id):
            invalid()
        display_name = config.get("displayName")
        if (not isinstance(display_name, str) or not display_name.strip()
                or len(display_name) > 100):
            invalid()
        models = config.get("models")
        if not isinstance(models, list) or len(models) > 1000:
            invalid()
        try:
            checked_models = [validate_model(model) for model in models]
        except (DshProviderError, TypeError, ValueError):
            invalid()
        model_ids = {model["id"] for model in checked_models}
        if len(model_ids) != len(checked_models):
            invalid()
        default_model = raw.get("defaultModel")
        if default_model is not None and (not isinstance(default_model, str) or default_model not in model_ids):
            invalid()
        if config.get("cacheRetention", "none") not in ("none", "short", "long"):
            invalid()
        if config.get("transport", "auto") not in ("sse", "websocket", "websocket-cached", "auto"):
            invalid()
        if config.get("reasoning") is not None and config.get("reasoning") not in EFFORTS:
            invalid()
        for field in ("defaultContextWindow", "defaultMaxTokens", "maxRequestImageBytes", "maxRequestImages",
                      "imageOffloadCountQuantum", "requestImageBudgetCount", "requestImagePixelBudget",
                      "requestImageMaxDimension", "requestImageMaxBytes"):
            if field in config:
                try:
                    _positive_int(config[field], field)
                except DshProviderError:
                    invalid()
        for field in ("timeoutMs", "websocketConnectTimeoutMs", "streamIdleTimeoutMs"):
            if field in config and (isinstance(config[field], bool) or not isinstance(config[field], int)
                                    or not 0 <= config[field] <= 600_000):
                invalid()
        if "defaultInput" in config and (not isinstance(config["defaultInput"], list) or not config["defaultInput"]
                                         or any(v not in ("text", "image") for v in config["defaultInput"])):
            invalid()
        try:
            _json_value(config)
        except DshProviderError:
            invalid()
        for field in ("updatedAt", "keyUpdatedAt"):
            value = raw.get(field)
            if value is not None:
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    invalid()
                if isinstance(value, float) and not math.isfinite(value):
                    invalid()

        connections = raw.get("connections")
        if not isinstance(connections, list) or not 1 <= len(connections) <= 32:
            invalid()
        seen_ids: set[str] = set()
        seen_endpoints: set[tuple[str, str]] = set()
        required_connection_fields = STORED_CONNECTION_FIELDS
        for connection in connections:
            if (not isinstance(connection, dict) or set(connection) != required_connection_fields):
                invalid()
            connection_id = connection["id"]
            if not isinstance(connection_id, str) or ROUTE_RE.fullmatch(f"{connection_id}:key") is None:
                invalid()
            if connection_id in seen_ids:
                invalid()
            seen_ids.add(connection_id)
            api = connection["api"]
            if api not in APIS:
                invalid()
            try:
                base_url = validate_base_url(connection["baseURL"])
            except (DshProviderError, TypeError, ValueError):
                invalid()
            if (api, base_url) in seen_endpoints:
                invalid()
            seen_endpoints.add((api, base_url))
            headers = connection["headers"]
            if not isinstance(headers, dict):
                invalid()
            for name, value in headers.items():
                if not isinstance(name, str) or re.fullmatch(r"[A-Za-z0-9-]{1,100}", name) is None:
                    invalid()
                if (not isinstance(value, str) or len(value) > 4000
                        or any(ord(c) < 32 or ord(c) == 127 for c in value)):
                    invalid()
            if type(connection["allowPrivateNetwork"]) is not bool or type(connection["keyAuthorized"]) is not bool:
                invalid()
            config_version = connection["configVersion"]
            if config_version is not None and (not isinstance(config_version, str) or not config_version):
                invalid()

    def _read(self) -> dict[str, dict[str, Any]]:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}
        except (ValueError, OSError, RecursionError):
            raise DshProviderError("provider registry could not be read") from None
        if (not isinstance(data, dict) or set(data) != {"version", "providers"}
                or type(data.get("version")) is not int or data.get("version") != 2):
            raise DshProviderError("provider registry is invalid")
        providers = data.get("providers")
        out: dict[str, dict[str, Any]] = {}
        connection_ids: set[str] = set()
        if not isinstance(providers, dict):
            raise DshProviderError("provider registry is invalid")
        for provider_id, raw in providers.items():
            if not isinstance(provider_id, str) or not ID_RE.fullmatch(provider_id) or not isinstance(raw, dict):
                raise DshProviderError("provider registry is invalid")
            # The registry format is v2 only: main never shipped the old
            # one-connection (v1) shape, so a record without a connection list
            # is damage, not something to migrate silently. Validate the record
            # deeply here, before any listing or key write uses it.
            self._validate_stored_record(provider_id, raw)
            for connection in raw["connections"]:
                if connection["id"] in connection_ids:
                    raise DshProviderError("provider registry is invalid")
                connection_ids.add(connection["id"])
            out[provider_id] = copy.deepcopy(raw)
        return out

    def _write(self, providers: dict[str, dict[str, Any]]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        raw = json.dumps({"version": 2, "providers": providers}, ensure_ascii=False, indent=1)
        if len(raw.encode()) > MAX_DOCUMENT_BYTES:
            raise DshProviderError("provider registry is too large")
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(raw)
        os.replace(tmp, self.path)

    def _key_path(self, provider_id: str) -> Path:
        return self.keys_dir / f"{provider_id}.key"

    def _key_exists(self, provider_id: str) -> bool:
        return self._key_path(provider_id).is_file()

    def _one(self, provider_id: str) -> dict[str, Any]:
        found = self._read().get(provider_id)
        if found is None:
            raise DshProviderError("unknown DSH provider")
        return found

    @staticmethod
    def _shared_fields(config: dict[str, Any]) -> dict[str, Any]:
        """Provider-level settings that affect DSH requests, excluding model metadata and labels."""
        return {key: value for key, value in config.items()
                if key not in ("displayName", "apiKeyEnv", "models", "api", "baseURL", "headers")}

    def _connection_view(self, record: dict[str, Any], connection: dict[str, Any]) -> dict[str, Any]:
        """Everything that turns a DSH request for this connection into a different request."""
        view = self._shared_fields(record["config"])
        view.update({"api": connection.get("api"), "baseURL": connection.get("baseURL"),
                     "headers": connection.get("headers") or {}})
        return view

    def _connection_label(self, provider_id: str, record: dict[str, Any], connection: dict[str, Any]) -> str:
        base = record["config"].get("displayName") or provider_id
        connections = record.get("connections") or []
        if len(connections) <= 1:
            return base
        label = API_LABELS.get(connection.get("api"), connection.get("api") or "未知协议")
        same_api = [item for item in connections if item.get("api") == connection.get("api")]
        if len(same_api) > 1:
            label = f"{label} {same_api.index(connection) + 1}"
        return f"{base} · {label}"

    def _connection_reason(self, provider_id: str, record: dict[str, Any], connection: dict[str, Any],
                           version_issue: str | None = None) -> str | None:
        if version_issue:
            return version_issue
        if not record["config"].get("models"):
            return "尚未配置模型"
        if not self._key_exists(provider_id):
            return "API key 未设置"
        if not connection.get("keyAuthorized"):
            return "此接入点尚未确认共享 API key"
        return None

    def _public_connection(self, provider_id: str, record: dict[str, Any], connection: dict[str, Any],
                           version_issue: str | None = None) -> dict[str, Any]:
        reason = self._connection_reason(provider_id, record, connection, version_issue)
        return {
            "id": connection["id"],
            "route": f"{connection['id']}:key",
            "provider": connection["id"],
            "api": connection.get("api"),
            "baseURL": connection.get("baseURL"),
            "label": self._connection_label(provider_id, record, connection),
            "harnesses": harnesses_for(connection.get("api")),
            "allowPrivateNetwork": bool(connection.get("allowPrivateNetwork")),
            "keyAuthorized": bool(connection.get("keyAuthorized") and self._key_exists(provider_id)),
            "available": reason is None,
            "reason": reason,
        }

    def _public(self, provider_id: str, record: dict[str, Any],
                version_issue: str | None = None) -> dict[str, Any]:
        config = record["config"]
        models = config.get("models") or []
        connections = [self._public_connection(provider_id, record, conn, version_issue)
                       for conn in record.get("connections") or []]
        available = any(conn["available"] for conn in connections)
        if available:
            reason = None
        elif not models:
            reason = "尚未配置模型"
        elif not self._key_exists(provider_id):
            reason = "API key 未设置"
        else:
            reason = next((conn["reason"] for conn in connections if conn["reason"]), "没有可用的协议接入")
        shared = copy.deepcopy(self._shared_fields(config))
        return {
            "id": provider_id,
            "displayName": config.get("displayName") or provider_id,
            "defaultModel": record.get("defaultModel"),
            "models": copy.deepcopy(models),
            "config": shared,
            "connections": connections,
            "key": {"configured": self._key_exists(provider_id), "updatedAt": record.get("keyUpdatedAt")},
            "managed": True,
            "available": available,
            "reason": reason,
            "updatedAt": record.get("updatedAt"),
        }

    def list(self, *, version_issue: str | None = None) -> list[dict[str, Any]]:
        return [self._public(pid, record, version_issue) for pid, record in sorted(self._read().items())]

    def public(self, provider_id: str, *, version_issue: str | None = None) -> dict[str, Any]:
        return self._public(provider_id, self._one(provider_id), version_issue)

    def routes(self, *, version_issue: str | None = None) -> list[dict[str, Any]]:
        out = []
        for provider_id, record in sorted(self._read().items()):
            for connection in record.get("connections") or []:
                reason = self._connection_reason(provider_id, record, connection, version_issue)
                out.append({
                    "id": f"{connection['id']}:key",
                    "provider": connection["id"],
                    "auth": "key",
                    "label": self._connection_label(provider_id, record, connection),
                    "available": reason is None,
                    "reason": reason,
                    "plan": None,
                    "dshManaged": True,
                })
        return out

    # ---- write operations --------------------------------------------------------------

    @staticmethod
    def _new_connection_id(provider_id: str, taken: set[str]) -> str:
        base = default_connection_id(provider_id)
        if base not in taken:
            return base
        while True:
            candidate = f"{base}-{uuid.uuid4().hex[:8]}"
            if candidate not in taken:
                return candidate

    def _validate_connection_headers(self, item: dict[str, Any], old_connection: dict[str, Any] | None,
                                     endpoint_changed: bool) -> dict[str, str]:
        old_headers = copy.deepcopy((old_connection or {}).get("headers") or {})
        if "headers" not in item:
            return {} if (old_connection is None or endpoint_changed) else old_headers
        headers = item.get("headers")
        if not isinstance(headers, dict):
            raise DshProviderError("headers must be an object")
        for name, value in list(headers.items()):
            if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9-]{1,100}", name):
                raise DshProviderError("invalid header name")
            if value == REDACTED:
                if endpoint_changed or name not in old_headers:
                    raise DshProviderError("write-only header placeholder has no saved value")
                headers[name] = old_headers[name]
            elif not isinstance(value, str) or len(value) > 4000 or any(ord(c) < 32 or ord(c) == 127 for c in value):
                raise DshProviderError("header values must be strings")
        return headers

    def save(self, body: dict[str, Any]) -> dict[str, Any]:
        providers = self._read()
        requested_id = body.get("id")
        if requested_id is None:
            provider_id = uuid.uuid4().hex[:12]
        elif isinstance(requested_id, str) and ID_RE.fullmatch(requested_id):
            provider_id = requested_id
        else:
            raise DshProviderError("provider id must use lower-case letters, digits and hyphens")
        old = providers.get(provider_id, {})
        supplied = body.get("config")
        if supplied is not None and not isinstance(supplied, dict):
            raise DshProviderError("config must be an object")
        old_config = old.get("config") or {}
        config = copy.deepcopy(supplied if supplied is not None else old_config)
        # api, baseURL and headers live on each connection now.
        for field in ("api", "baseURL", "headers"):
            config.pop(field, None)
        for field in ("displayName", "models"):
            if field in body:
                config[field] = body[field]
        config["apiKeyEnv"] = env_for(provider_id)
        config["displayName"] = config.get("displayName") or provider_id
        if set(config) - PROVIDER_FIELDS:
            raise DshProviderError("unsupported provider configuration fields")
        if not isinstance(config["displayName"], str) or not config["displayName"].strip() or len(config["displayName"]) > 100:
            raise DshProviderError("invalid provider displayName")
        config["displayName"] = config["displayName"].strip()
        models = config.get("models", [])
        if not isinstance(models, list) or len(models) > 1000:
            raise DshProviderError("models must be a list with at most 1000 entries")
        config["models"] = [validate_model(m) for m in models]
        if len({model["id"] for model in config["models"]}) != len(config["models"]):
            raise DshProviderError("model ids must be unique")
        if config.get("cacheRetention", "none") not in ("none", "short", "long"):
            raise DshProviderError("invalid cacheRetention")
        if config.get("transport", "auto") not in ("sse", "websocket", "websocket-cached", "auto"):
            raise DshProviderError("invalid transport")
        if config.get("reasoning") is not None and config.get("reasoning") not in EFFORTS:
            raise DshProviderError("invalid default reasoning effort")
        default_model = body.get("defaultModel", old.get("defaultModel"))
        if default_model is not None and not isinstance(default_model, str):
            raise DshProviderError("defaultModel must be a string or null")
        model_ids = {m["id"] for m in config["models"]}
        if default_model is not None and default_model not in model_ids:
            raise DshProviderError("defaultModel must be one of the configured models")
        for field in ("defaultContextWindow", "defaultMaxTokens", "maxRequestImageBytes", "maxRequestImages",
                      "imageOffloadCountQuantum", "requestImageBudgetCount", "requestImagePixelBudget",
                      "requestImageMaxDimension", "requestImageMaxBytes"):
            if field in config:
                _positive_int(config[field], field)
        for field in ("timeoutMs", "websocketConnectTimeoutMs", "streamIdleTimeoutMs"):
            if field in config and (isinstance(config[field], bool) or not isinstance(config[field], int)
                                    or not 0 <= config[field] <= 600_000):
                raise DshProviderError(f"{field} must be an integer between 0 and 600000")
        if "defaultInput" in config and (not isinstance(config["defaultInput"], list) or not config["defaultInput"]
                                         or any(v not in ("text", "image") for v in config["defaultInput"])):
            raise DshProviderError("defaultInput must contain text and/or image")
        _json_value(config)

        raw_connections = body.get("connections")
        if not isinstance(raw_connections, list) or not raw_connections:
            raise DshProviderError("at least one DSH connection is required")
        if len(raw_connections) > 32:
            raise DshProviderError("too many DSH connections")
        old_connections = old.get("connections") or []
        old_by_id = {conn.get("id"): conn for conn in old_connections if isinstance(conn, dict)}
        taken = {conn["id"] for rec in providers.values() for conn in rec.get("connections") or []
                 if isinstance(conn.get("id"), str)}
        seen_pairs: set[tuple[str, str]] = set()
        seen_ids: set[str] = set()
        connections: list[dict[str, Any]] = []
        version_pairs: list[tuple[dict[str, Any], dict[str, Any] | None]] = []
        for item in raw_connections:
            if not isinstance(item, dict) or set(item) - CONNECTION_FIELDS:
                raise DshProviderError("invalid DSH connection fields")
            requested_connection = item.get("id")
            old_connection = None
            if requested_connection not in (None, ""):
                if not isinstance(requested_connection, str) or requested_connection not in old_by_id:
                    raise DshProviderError("unknown DSH connection")
                if requested_connection in seen_ids:
                    raise DshProviderError("duplicate DSH connection")
                old_connection = old_by_id[requested_connection]
                connection_id = requested_connection
            else:
                connection_id = self._new_connection_id(provider_id, taken)
                taken.add(connection_id)
            if connection_id in seen_ids:
                raise DshProviderError("duplicate DSH connection")
            seen_ids.add(connection_id)
            api = item.get("api")
            if api not in APIS:
                raise DshProviderError("unsupported DSH provider protocol")
            base_url = validate_base_url(item.get("baseURL"))
            pair = (api, base_url)
            if pair in seen_pairs:
                raise DshProviderError("duplicate DSH connection endpoint")
            seen_pairs.add(pair)
            endpoint_changed = (old_connection is not None
                                and (old_connection.get("api") != api or old_connection.get("baseURL") != base_url))
            allow_private = item.get("allowPrivateNetwork", (old_connection or {}).get("allowPrivateNetwork", False))
            if not isinstance(allow_private, bool):
                raise DshProviderError("allowPrivateNetwork must be boolean")
            headers = self._validate_connection_headers(item, old_connection, endpoint_changed)
            if old_connection is None:
                # A new connection is never authorized implicitly, even when a
                # shared key exists: the saved key must be confirmed again for
                # this endpoint.  Only a connection whose endpoint is unchanged
                # keeps the authorization granted by its last key save.
                key_authorized = False
                version = uuid.uuid4().hex
            else:
                key_authorized = bool(old_connection.get("keyAuthorized")) and not endpoint_changed
                version = old_connection.get("configVersion")
            connection = {
                "id": connection_id, "api": api, "baseURL": base_url, "headers": headers,
                "allowPrivateNetwork": allow_private, "configVersion": version,
                "keyAuthorized": key_authorized,
            }
            connections.append(connection)
            version_pairs.append((connection, old_connection))

        now = time.time()
        record = {
            "config": config,
            "connections": connections,
            "defaultModel": default_model,
            "updatedAt": now,
            "keyUpdatedAt": old.get("keyUpdatedAt"),
        }
        for connection, old_connection in version_pairs:
            if old_connection is None:
                continue
            old_view = self._connection_view(old, old_connection)
            new_view = self._connection_view(record, connection)
            if old_view != new_view:
                connection["configVersion"] = uuid.uuid4().hex
        providers[provider_id] = record
        self._write(providers)
        return self.public(provider_id)

    def delete(self, provider_id: str) -> None:
        providers = self._read()
        if provider_id not in providers:
            raise DshProviderError("unknown DSH provider")
        del providers[provider_id]
        self._write(providers)
        try:
            self._key_path(provider_id).unlink()
        except FileNotFoundError:
            pass

    def set_key(self, provider_id: str, key: str) -> None:
        providers = self._read()
        record = providers.get(provider_id)
        if record is None:
            raise DshProviderError("unknown DSH provider")
        key = key.strip()
        if not key or any(c.isspace() for c in key) or len(key) > 4000:
            raise DshProviderError("invalid API key")
        self.keys_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(self.keys_dir, 0o700)
        path = self._key_path(provider_id)
        tmp = path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(key + "\n")
        os.replace(tmp, path)
        record["keyUpdatedAt"] = time.time()
        for connection in record.get("connections") or []:
            connection["keyAuthorized"] = True
        self._write(providers)

    def clear_key(self, provider_id: str) -> None:
        providers = self._read()
        record = providers.get(provider_id)
        if record is None:
            raise DshProviderError("unknown DSH provider")
        try:
            self._key_path(provider_id).unlink()
        except FileNotFoundError:
            pass
        record.pop("keyUpdatedAt", None)
        for connection in record.get("connections") or []:
            connection["keyAuthorized"] = False
        self._write(providers)

    # ---- DSH session integration -------------------------------------------------------

    def _connection_by_route(self, route: str) -> tuple[str, dict[str, Any], dict[str, Any]]:
        connection_id = managed_connection(route)
        if connection_id is None:
            raise DshProviderError("unknown managed DSH route")
        for provider_id, record in self._read().items():
            for connection in record.get("connections") or []:
                if connection.get("id") == connection_id:
                    return provider_id, record, connection
        raise DshProviderError("unknown managed DSH route")

    def by_route(self, route: str) -> dict[str, Any]:
        return self._connection_by_route(route)[1]

    def _connection_for_id(self, provider_id: str, connection_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
        record = self._one(provider_id)
        for connection in record.get("connections") or []:
            if connection.get("id") == connection_id:
                return record, connection
        raise DshProviderError("unknown DSH connection")

    def session_binding(self, route: str, model: str | None = None) -> dict[str, Any]:
        """What a managed DSH session was configured with, without storing credentials.

        A session may keep running with the configuration it started on, but must not
        switch to a newer connection configuration or model definition unnoticed.
        """
        _provider_id, record, connection = self._connection_by_route(route)
        models = record["config"].get("models") or []
        selected_model = model if model is not None else record.get("defaultModel") or (models[0]["id"] if models else None)
        selected = next((item for item in models if item["id"] == selected_model), None)
        if selected is None:
            raise DshProviderError("the model used by this session is no longer configured")
        return {
            "route": f"{connection['id']}:key",
            "version": connection.get("configVersion"),
            "model": {key: copy.deepcopy(value) for key, value in selected.items() if key != "name"},
        }

    def _row_config(self, provider_id: str, record: dict[str, Any], connection: dict[str, Any]) -> dict[str, Any]:
        config = copy.deepcopy(record["config"])
        config["displayName"] = self._connection_label(provider_id, record, connection)
        config["apiKeyEnv"] = env_for(provider_id)
        config["api"] = connection["api"]
        config["baseURL"] = connection["baseURL"]
        headers = connection.get("headers") or {}
        if headers:
            config["headers"] = copy.deepcopy(headers)
        else:
            config.pop("headers", None)
        return config

    def patch(self, route: str, *, require_models: bool = True) -> str:
        provider_id, record, connection = self._connection_by_route(route)
        if require_models and not record["config"].get("models"):
            raise DshProviderError("provider has no configured models")
        row = {"insert": [{
            "id": f"llm-pi-ai-riesz-{connection['id'].removeprefix('dsh-')}",
            "name": "@deepseek-ai/dsh-llm-pi-ai/provider",
            "config": {"provider": connection["id"], **self._row_config(provider_id, record, connection)},
        }]}
        return json.dumps([row], ensure_ascii=False, separators=(",", ":"))

    def models(self, route: str) -> list[dict[str, Any]]:
        _provider_id, record, _connection = self._connection_by_route(route)
        default = record.get("defaultModel")
        efforts = record["config"].get("reasoning")
        out = []
        for model in record["config"].get("models") or []:
            supported = list((model.get("reasoningEfforts") or {}).keys()) if model.get("reasoningEfforts") else []
            out.append({
                "value": model["id"], "displayName": model.get("name") or model["id"],
                "supportedEffortLevels": supported,
                "defaultEffort": efforts if efforts in supported else None,
                "isDefault": model["id"] == (default or record["config"]["models"][0]["id"]),
                "contextWindow": model.get("contextWindow"), "maxTokens": model.get("maxTokens"),
                "input": copy.deepcopy(model.get("input")), "managed": True,
            })
        return out

    def default_model(self, route: str) -> str | None:
        _provider_id, record, _connection = self._connection_by_route(route)
        models = record["config"].get("models") or []
        return record.get("defaultModel") or (models[0]["id"] if models else None)

    async def credential_for_route(self, route: str) -> tuple[str, str]:
        provider_id, _record, connection = self._connection_by_route(route)
        if not self._key_exists(provider_id):
            raise DshProviderError("API key 未设置")
        if not connection.get("keyAuthorized"):
            raise DshProviderError("此接入点尚未确认共享 API key，请重新保存共享 API key")
        try:
            key = self._key_path(provider_id).read_text(encoding="utf-8").strip()
        except FileNotFoundError:
            raise DshProviderError("API key 未设置") from None
        if not key:
            raise DshProviderError("API key 为空")
        return env_for(provider_id), key

    # ---- candidate model discovery ------------------------------------------------------

    def _discovery_request(self, connection: dict[str, Any], key: str) -> tuple[str, dict[str, str]]:
        base = connection["baseURL"]
        api = connection["api"]
        if api in ("openai-completions", "openai-responses"):
            return base + "/models", {"Authorization": f"Bearer {key}"}
        if api == "anthropic-messages":
            url = base + ("/models?limit=1000" if urlsplit(base).path.rstrip("/").endswith("/v1") else "/v1/models?limit=1000")
            return url, {"x-api-key": key, "anthropic-version": "2023-06-01"}
        return base + "/models?pageSize=1000", {"x-goog-api-key": key}

    async def _connector(self, provider_id: str, connection: dict[str, Any], url: str) -> aiohttp.TCPConnector:
        parsed = urlsplit(url)
        hostname = parsed.hostname or ""
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        try:
            infos = await asyncio.get_running_loop().run_in_executor(
                None, lambda: socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM))
        except socket.gaierror:
            raise DshProviderError("model discovery host could not be resolved") from None
        allow_private = bool(connection.get("allowPrivateNetwork"))
        addresses = []
        for info in infos:
            value = info[4][0]
            try:
                address = _address(value)
            except ValueError:
                continue
            if address.is_link_local or address.is_multicast or address.is_unspecified or address.is_reserved:
                continue
            if not allow_private and not address.is_global:
                continue
            if allow_private and not (address.is_global or address.is_private or address.is_loopback):
                continue
            if value not in addresses:
                addresses.append(value)
        if not addresses:
            raise DshProviderError("discovery address is private or otherwise forbidden; explicitly enable a trusted local gateway")
        return aiohttp.TCPConnector(resolver=_PinnedResolver(hostname, addresses))

    async def discover(self, provider_id: str, connection_id: str) -> list[dict[str, Any]]:
        _record, connection = self._connection_for_id(provider_id, connection_id)
        _name, key = await self.credential_for_route(f"{connection['id']}:key")
        url, headers = self._discovery_request(connection, key)
        connector = await self._connector(provider_id, connection, url)
        try:
            async with aiohttp.ClientSession(timeout=HTTP_TIMEOUT, connector=connector, auto_decompress=False) as session:
                async with session.get(url, headers={"Accept": "application/json", "Accept-Encoding": "identity", **headers},
                                       allow_redirects=False) as resp:
                    if resp.status in (301, 302, 303, 307, 308):
                        raise DshProviderError("model discovery redirects are not allowed")
                    if resp.status in (401, 403):
                        raise DshProviderError(f"credential refused (HTTP {resp.status})")
                    if resp.status != 200:
                        raise DshProviderError(f"model discovery returned HTTP {resp.status}")
                    if resp.content_length and resp.content_length > MAX_DISCOVERY_BYTES:
                        raise DshProviderError("model discovery response is too large")
                    chunks: list[bytes] = []
                    total = 0
                    async for chunk in resp.content.iter_chunked(64 * 1024):
                        total += len(chunk)
                        if total > MAX_DISCOVERY_BYTES:
                            raise DshProviderError("model discovery response is too large")
                        chunks.append(chunk)
                    raw = b"".join(chunks)
        except (aiohttp.ClientError, asyncio.TimeoutError) as exc:
            raise DshProviderError(f"model discovery failed: {type(exc).__name__}") from None
        try:
            data = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            raise DshProviderError("model discovery returned invalid JSON") from None
        if not isinstance(data, dict):
            raise DshProviderError("model discovery response has no model list")
        api = connection["api"]
        entries = data.get("models") if api == "google-generative-ai" else data.get("data")
        if not isinstance(entries, list):
            raise DshProviderError("model discovery response has no model list")
        out = []
        for entry in entries[:1000]:
            if not isinstance(entry, dict):
                continue
            model_id = entry.get("id")
            if model_id is None or model_id == "":
                raw_name = entry.get("name")
                model_id = raw_name.removeprefix("models/") if isinstance(raw_name, str) else None
            if not isinstance(model_id, str):
                continue
            model_id = model_id.strip()
            if not model_id or len(model_id) > 256 or any(ord(c) < 32 for c in model_id):
                continue
            methods = entry.get("supportedGenerationMethods")
            if api == "google-generative-ai" and (not isinstance(methods, list) or "generateContent" not in methods):
                continue
            model = {"id": model_id}
            name = entry.get("displayName") or entry.get("display_name") or entry.get("name")
            if isinstance(name, str) and name and name != model_id and not name.startswith("models/"):
                model["name"] = name
            context = entry.get("contextWindow") or entry.get("context_window") or entry.get("inputTokenLimit")
            maximum = entry.get("maxTokens") or entry.get("max_tokens") or entry.get("outputTokenLimit")
            if isinstance(context, int) and context > 0:
                model["contextWindow"] = context
            if isinstance(maximum, int) and maximum > 0:
                model["maxTokens"] = maximum
            out.append(model)
        return out

    async def test(self, provider_id: str, connection_id: str) -> dict[str, Any]:
        try:
            models = await self.discover(provider_id, connection_id)
            return {"ok": True, "detail": f"发现 {len(models)} 个候选模型", "models": len(models)}
        except DshProviderError as exc:
            return {"ok": False, "detail": str(exc), "models": 0}
