"""Riesz-owned DSH provider rows, model metadata and write-only credentials."""

from __future__ import annotations

import asyncio
import json
import socket
import stat
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from aiohttp.test_utils import TestClient, TestServer

from riesz_runner import dsh_version, routes
from riesz_runner.config import Config
from riesz_runner.credentials import Credentials
from riesz_runner.dsh_providers import (APIS, HARNESS_SUPPORT, MAX_DISCOVERY_BYTES, DshProviderError,
                                          REDACTED, harness_support)
from riesz_runner.drivers.dsh import DshDriver
from riesz_runner.harnesses import Harnesses
from riesz_runner.process import ClaudeProcess, ControlError
from riesz_runner.server import HUB, build_app


def config(tmp: Path) -> Config:
    return Config(workspace_root=tmp, claude_home=tmp / "claude", claude_bin="claude", state_dir=tmp / "state",
                  socket_path=tmp / "runner.sock", browser_enabled=False, token="t" * 32, login_shell=False)


def provider(provider_id: str = "gateway") -> dict:
    return {
        "id": provider_id,
        "displayName": "Example gateway",
        "defaultModel": "model-b",
        "models": [
            {"id": "model-a", "contextWindow": 32768},
            {"id": "model-b", "name": "Model B", "maxTokens": 4096, "input": ["text", "image"],
             "reasoningEfforts": {"low": "low", "high": "high", "off": None}},
        ],
        "config": {"transport": "sse"},
        "connections": [{
            "api": "openai-completions",
            "baseURL": "https://gateway.example/v1/",
            "headers": {"X-Secret": "header-secret"},
        }],
    }


def keep_connection_ids(body: dict, saved: dict) -> dict:
    """Apply edits to saved connections (new bodies omit read-only ids)."""
    for incoming, existing in zip(body["connections"], saved["connections"]):
        incoming["id"] = existing["id"]
    return body


SPECIAL_MODEL_IDS = [
    "vertex/claude-sonnet@20250514",
    "model+alias",
    "model with space",
    "m" * 101,
    "模型/冬季@测试",
    "x" * 256,
]


class Content:
    def __init__(self, raw: bytes, chunk_size: int | None = None) -> None:
        self.raw = raw
        self.chunk_size = chunk_size

    async def iter_chunked(self, n: int):
        step = self.chunk_size or n
        for offset in range(0, len(self.raw), step):
            yield self.raw[offset:offset + step]


class Response:
    status = 200
    content_length = None

    def __init__(self, payload: dict | bytes, *, chunk_size: int | None = None) -> None:
        raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        self.content = Content(raw, chunk_size)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None


class Session:
    def __init__(self, payload: dict | bytes, *, chunk_size: int | None = None) -> None:
        self.payload = payload
        self.chunk_size = chunk_size

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    def get(self, _url: str, **_kwargs) -> Response:
        return Response(self.payload, chunk_size=self.chunk_size)


class StoreTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-dsh-provider-"))
        self.creds = Credentials(config(self.tmp))
        self.store = self.creds.dsh_providers

    def test_additive_provider_row_and_model_metadata(self):
        saved = self.store.save(provider())
        connection = saved["connections"][0]
        self.assertEqual(connection["route"], "dsh-gateway:key")
        self.assertEqual(connection["provider"], "dsh-gateway")
        self.assertEqual(self.store._one("gateway")["config"]["apiKeyEnv"], "RIESZ_DSH_GATEWAY_API_KEY")
        self.assertEqual(connection["baseURL"], "https://gateway.example/v1")
        self.assertEqual(connection["harnesses"], [{"id": "dsh", "name": "DeepSeek Harness"}])
        patch = json.loads(self.store.patch(connection["route"]))
        row = patch[0]["insert"][0]
        self.assertEqual(row["name"], "@deepseek-ai/dsh-llm-pi-ai/provider")
        self.assertEqual(row["config"]["provider"], "dsh-gateway")
        self.assertEqual(row["config"]["models"][1]["name"], "Model B")
        self.assertNotIn("providers", row["config"])       # additive row, not llm-pi-ai config replacement
        models = self.store.models(connection["route"])
        self.assertEqual(models[0]["supportedEffortLevels"], [])
        self.assertEqual(models[1]["supportedEffortLevels"], ["low", "high", "off"])
        self.assertEqual(models[1]["maxTokens"], 4096)
        self.assertTrue(models[1]["isDefault"])
        self.assertEqual(self.store.default_model(connection["route"]), "model-b")
        self.assertEqual(routes.dsh_provider(connection["route"]), "dsh-gateway")

    async def test_credentials_and_headers_are_write_only(self):
        saved = self.store.save(provider())
        route = saved["connections"][0]["route"]
        self.store.set_key("gateway", "sk-private")
        path = self.tmp / "state" / "dsh-keys" / "gateway.key"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(path.parent.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((self.tmp / "state" / "dsh-providers.json").stat().st_mode), 0o600)
        public = json.dumps(self.store.list())
        self.assertNotIn("sk-private", public)
        self.assertNotIn("header-secret", public)
        self.assertEqual(await self.store.credential_for_route(route), ("RIESZ_DSH_GATEWAY_API_KEY", "sk-private"))
        self.assertNotIn("sk-private", self.store.patch(route))
        # Saving unchanged endpoints without sending the hidden header preserves it.
        round_trip = keep_connection_ids(provider(), saved)
        round_trip["displayName"] = "Renamed gateway"
        round_trip["connections"][0].pop("headers")
        self.store.save(round_trip)
        self.assertIn("header-secret", self.store.patch(route))

    def test_corrupt_registry_cannot_be_overwritten_by_save_or_set_key(self):
        self.store.save(provider())
        self.store.set_key("gateway", "sk-original")
        path = self.tmp / "state" / "dsh-providers.json"
        key_path = self.tmp / "state" / "dsh-keys" / "gateway.key"
        path.write_bytes(b"{broken registry\n")

        operations = {
            "save": lambda: self.store.save(provider("other")),
            "set_key": lambda: self.store.set_key("gateway", "sk-replacement"),
        }
        for name, operation in operations.items():
            with self.subTest(operation=name):
                with self.assertRaisesRegex(DshProviderError, "could not be read"):
                    operation()
                self.assertEqual(path.read_bytes(), b"{broken registry\n")
                self.assertEqual(key_path.read_bytes(), b"sk-original\n")

    def test_registry_read_error_cannot_be_overwritten_by_save(self):
        self.store.save(provider())
        path = self.tmp / "state" / "dsh-providers.json"
        original = path.read_bytes()
        with mock.patch.object(Path, "read_text", side_effect=OSError("read failed")):
            with self.assertRaisesRegex(DshProviderError, "could not be read"):
                self.store.save(provider("other"))
        self.assertEqual(path.read_bytes(), original)

    def test_malformed_provider_entry_cannot_be_overwritten_by_save(self):
        self.store.save(provider())
        path = self.tmp / "state" / "dsh-providers.json"
        original = json.loads(path.read_text(encoding="utf-8"))
        valid = original["providers"]["gateway"]
        invalid_v2_connections = deepcopy(valid)
        invalid_v2_connections["connections"] = {}
        cases = {
            "invalid id": {"Invalid!": deepcopy(valid)},
            "invalid raw": {"broken": None},
            "invalid config": {"broken": {"config": []}},
            "invalid v2 connections": {"broken": invalid_v2_connections},
        }
        for name, malformed in cases.items():
            with self.subTest(entry=name):
                document = deepcopy(original)
                document["providers"].update(malformed)
                path.write_text(json.dumps(document), encoding="utf-8")
                before = path.read_bytes()
                with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
                    self.store.save(provider("other"))
                self.assertEqual(path.read_bytes(), before)

    async def test_deeply_invalid_v2_registry_fails_closed_without_side_effects(self):
        self.store.save(provider())
        self.store.set_key("gateway", "sk-original")
        state_dir = self.tmp / "state"
        path = state_dir / "dsh-providers.json"
        key_path = state_dir / "dsh-keys" / "gateway.key"
        original = json.loads(path.read_text(encoding="utf-8"))

        def changed(change):
            document = deepcopy(original)
            change(document)
            return document

        def record(document):
            return document["providers"]["gateway"]

        def connection(document):
            return record(document)["connections"][0]

        def duplicate_connection(document):
            clone = deepcopy(connection(document))
            clone["id"] = "dsh-gateway-2"
            record(document)["connections"].append(clone)

        def reused_connection(document):
            clone = deepcopy(connection(document))
            clone.update({"api": "anthropic-messages", "baseURL": "https://other.example/v1"})
            record(document)["connections"].append(clone)

        def duplicate_across_providers(document):
            other = deepcopy(record(document))
            other["config"]["apiKeyEnv"] = "RIESZ_DSH_OTHER_API_KEY"
            other["connections"][0]["baseURL"] = "https://other.example/v1"
            document["providers"]["other"] = other

        cases = {
            "missing version": changed(lambda d: d.pop("version")),
            "future version": changed(lambda d: d.update({"version": 3})),
            "boolean version": changed(lambda d: d.update({"version": True})),
            "string version": changed(lambda d: d.update({"version": "2"})),
            "unknown document field": changed(lambda d: d.update({"futureField": {}})),
            "providers is not an object": changed(lambda d: d.update({"providers": []})),
            "record extra field": changed(lambda d: record(d).update({"futureField": {}})),
            "record missing updatedAt": changed(lambda d: record(d).pop("updatedAt")),
            "invalid updatedAt": changed(lambda d: record(d).update({"updatedAt": "yesterday"})),
            "non-finite updatedAt": changed(lambda d: record(d).update({"updatedAt": float("inf")})),
            "defaultModel not in catalog": changed(lambda d: record(d).update({"defaultModel": "missing"})),
            "unknown config field": changed(lambda d: record(d)["config"].update({"futureField": {}})),
            "missing apiKeyEnv": changed(lambda d: record(d)["config"].pop("apiKeyEnv")),
            "wrong apiKeyEnv": changed(lambda d: record(d)["config"].update({"apiKeyEnv": "OTHER_KEY"})),
            "blank displayName": changed(lambda d: record(d)["config"].update({"displayName": "  "})),
            "invalid models container": changed(lambda d: record(d)["config"].update({"models": "model-a"})),
            "unknown model field": changed(lambda d: record(d)["config"]["models"][0].update({"futureField": 1})),
            "model missing id": changed(lambda d: record(d)["config"]["models"][0].pop("id")),
            "duplicate model id": changed(
                lambda d: record(d)["config"]["models"][0].update({"id": "model-b"})),
            "model invalid contextWindow": changed(
                lambda d: record(d)["config"]["models"][0].update({"contextWindow": -1})),
            "invalid reasoning mapping": changed(
                lambda d: record(d)["config"]["models"][1]["reasoningEfforts"].update({"low": ""})),
            "invalid transport": changed(lambda d: record(d)["config"].update({"transport": "carrier-pigeon"})),
            "invalid timeout": changed(lambda d: record(d)["config"].update({"timeoutMs": True})),
            "empty connection list": changed(lambda d: record(d).update({"connections": []})),
            "null connection": changed(lambda d: record(d)["connections"].__setitem__(0, None)),
            "string connection": changed(lambda d: record(d)["connections"].__setitem__(0, "dsh-gateway")),
            "connection missing id": changed(lambda d: connection(d).pop("id")),
            "connection missing authorization": changed(lambda d: connection(d).pop("keyAuthorized")),
            "connection extra field": changed(lambda d: connection(d).update({"futureField": {}})),
            "connection invalid id": changed(lambda d: connection(d).update({"id": "gateway"})),
            "connection invalid api": changed(lambda d: connection(d).update({"api": "unknown-protocol"})),
            "connection invalid baseURL": changed(
                lambda d: connection(d).update({"baseURL": "ftp://gateway.example/v1"})),
            "connection headers is not an object": changed(
                lambda d: connection(d).update({"headers": ["X-Test"]})),
            "connection invalid header name": changed(
                lambda d: connection(d).update({"headers": {"Bad Header": "value"}})),
            "connection non-string header value": changed(
                lambda d: connection(d).update({"headers": {"X-Test": 1}})),
            "connection invalid private flag": changed(
                lambda d: connection(d).update({"allowPrivateNetwork": "yes"})),
            "connection invalid key flag": changed(
                lambda d: connection(d).update({"keyAuthorized": 1})),
            "connection invalid configVersion": changed(
                lambda d: connection(d).update({"configVersion": ""})),
            "duplicate connection id": changed(duplicate_connection),
            "duplicate connection endpoint": changed(reused_connection),
            "duplicate connection id across providers": changed(duplicate_across_providers),
        }
        operations = {
            "list": self.store.list,
            "routes": self.store.routes,
            "public": lambda: self.store.public("gateway"),
            "session_binding": lambda: self.store.session_binding("dsh-gateway:key", "model-b"),
            "patch": lambda: self.store.patch("dsh-gateway:key"),
            "models": lambda: self.store.models("dsh-gateway:key"),
            "save": lambda: self.store.save(provider("other")),
            "set_key": lambda: self.store.set_key("gateway", "sk-replacement"),
            "clear_key": lambda: self.store.clear_key("gateway"),
            "delete": lambda: self.store.delete("gateway"),
        }
        for name, document in cases.items():
            path.write_text(json.dumps(document), encoding="utf-8")
            registry_before = path.read_bytes()
            key_before = key_path.read_bytes()
            for operation_name, operation in operations.items():
                with self.subTest(entry=name, operation=operation_name):
                    with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
                        operation()
                    self.assertEqual(path.read_bytes(), registry_before)
                    self.assertEqual(key_path.read_bytes(), key_before)
            with self.subTest(entry=name, operation="credential_for_route"):
                with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
                    await self.store.credential_for_route("dsh-gateway:key")
                self.assertEqual(key_path.read_bytes(), key_before)
            described = await routes.describe("dsh", self.creds, {})
            self.assertIn("deepseek:key", {item["id"] for item in described})
            self.assertFalse(any(item.get("dshManaged") for item in described))

    def test_save_rejects_duplicate_trimmed_model_ids_without_changing_the_registry(self):
        self.store.save(provider())
        path = self.tmp / "state" / "dsh-providers.json"
        before = path.read_bytes()
        duplicate = provider()
        duplicate["models"].append({"id": " model-a "})
        with self.assertRaisesRegex(DshProviderError, "model ids must be unique"):
            self.store.save(duplicate)
        self.assertEqual(path.read_bytes(), before)

    def test_corrupt_registry_cannot_clear_key(self):
        self.store.save(provider())
        self.store.set_key("gateway", "sk-original")
        path = self.tmp / "state" / "dsh-providers.json"
        key_path = self.tmp / "state" / "dsh-keys" / "gateway.key"
        path.write_bytes(b"{broken registry\n")
        with self.assertRaisesRegex(DshProviderError, "could not be read"):
            self.store.clear_key("gateway")
        self.assertEqual(path.read_bytes(), b"{broken registry\n")
        self.assertEqual(key_path.read_bytes(), b"sk-original\n")

    def test_session_binding_tracks_only_the_effective_configuration(self):
        saved = self.store.save(provider())
        route = saved["connections"][0]["route"]
        binding = self.store.session_binding(route, "model-b")
        self.assertNotIn("header-secret", json.dumps(binding))

        harmless = keep_connection_ids(provider(), saved)
        harmless["displayName"] = "Renamed gateway"
        harmless["models"][1]["name"] = "Renamed model"
        harmless["models"].append({"id": "model-c"})
        harmless["defaultModel"] = "model-a"
        self.store.save(harmless)
        self.assertEqual(binding, self.store.session_binding(route, "model-b"))

        changed = keep_connection_ids(provider(), saved)
        changed["models"][1]["contextWindow"] = 65536
        self.store.save(changed)
        changed_binding = self.store.session_binding(route, "model-b")
        self.assertNotEqual(binding, changed_binding)

        changed["connections"][0]["baseURL"] = "https://other.example/v1"
        changed["connections"][0].pop("headers")
        self.store.save(changed)
        self.assertNotEqual(changed_binding, self.store.session_binding(route, "model-b"))

        self.store.delete("gateway")
        with self.assertRaises(DshProviderError):
            self.store.session_binding(route, "model-b")

    async def test_routes_and_delete(self):
        self.store.save(provider())
        found = await routes.describe("dsh", self.creds, {})
        managed = next(r for r in found if r["id"] == "dsh-gateway:key")
        self.assertFalse(managed["available"])
        self.store.set_key("gateway", "sk-test")
        found = await routes.describe("dsh", self.creds, {})
        self.assertTrue(next(r for r in found if r["id"] == "dsh-gateway:key")["available"])
        self.store.delete("gateway")
        self.assertEqual(self.store.list(), [])
        self.assertFalse((self.tmp / "state" / "dsh-keys" / "gateway.key").exists())

    def test_rejects_unsafe_or_unknown_fields(self):
        bad = provider()
        bad["connections"][0]["baseURL"] = "https://user:pass@gateway.example/v1?token=x"
        with self.assertRaises(DshProviderError):
            self.store.save(bad)
        bad = provider()
        bad["config"]["name"] = "arbitrary-plugin-name"
        with self.assertRaises(DshProviderError):
            self.store.save(bad)
        bad = provider()
        bad["models"] = [{"id": "m", "baseURL": "https://wrong.example"}]
        with self.assertRaises(DshProviderError):
            self.store.save(bad)
        bad = provider()
        bad["defaultModel"] = "not-configured"
        with self.assertRaises(DshProviderError):
            self.store.save(bad)
        for suffix in ("?", "#"):
            bad = provider()
            bad["connections"][0]["baseURL"] = "https://gateway.example/v1" + suffix
            with self.assertRaises(DshProviderError):
                self.store.save(bad)
        bad = provider()
        bad["defaultModel"] = []
        with self.assertRaises(DshProviderError):
            self.store.save(bad)
        bad = provider()
        bad["config"]["timeoutMs"] = -1
        with self.assertRaises(DshProviderError):
            self.store.save(bad)

    def test_special_model_ids_remain_valid_when_the_registry_is_read_again(self):
        body = provider()
        body["models"] = [{"id": model_id} for model_id in SPECIAL_MODEL_IDS]
        body["defaultModel"] = SPECIAL_MODEL_IDS[0]
        saved = self.store.save(body)
        route = saved["connections"][0]["route"]

        stored = self.store._read()["gateway"]["config"]["models"]
        self.assertEqual([model["id"] for model in stored], SPECIAL_MODEL_IDS)
        self.assertEqual([model["value"] for model in self.store.models(route)], SPECIAL_MODEL_IDS)
        for model_id in SPECIAL_MODEL_IDS:
            self.assertEqual(self.store.session_binding(route, model_id)["model"]["id"], model_id)

        too_long = provider()
        too_long["models"] = [{"id": "x" * 257}]
        too_long["defaultModel"] = None
        with self.assertRaises(DshProviderError):
            self.store.save(too_long)

    async def test_changing_endpoint_cannot_reuse_old_secrets(self):
        original = self.store.save(provider())
        self.store.set_key("gateway", "sk-original")
        changed = keep_connection_ids(provider(), original)
        changed["connections"][0]["baseURL"] = "https://other.example/v1"
        changed["connections"][0].pop("headers")
        saved = self.store.save(changed)
        self.assertTrue(saved["key"]["configured"])
        self.assertFalse(saved["connections"][0]["keyAuthorized"])
        self.assertFalse(saved["connections"][0]["available"])
        with self.assertRaises(DshProviderError):
            await self.store.credential_for_route(saved["connections"][0]["route"])
        self.store.set_key("gateway", "sk-original")
        self.assertTrue(self.store.public("gateway")["connections"][0]["available"])

    async def test_discovery_returns_candidates_without_saving(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")
        payload = {"data": [{"id": "new-model", "context_window": 65536, "max_tokens": 8192}]}
        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession", return_value=Session(payload)), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            found = await self.store.discover("gateway", connection_id)
        self.assertEqual(found, [{"id": "new-model", "contextWindow": 65536, "maxTokens": 8192}])
        self.assertEqual([m["id"] for m in self.store.public("gateway")["models"]], ["model-a", "model-b"])

    async def test_discovery_reads_a_chunked_response_to_the_end(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")
        payload = {"data": [{"id": f"model-{index:03d}-{'x' * 60}"} for index in range(600)]}
        raw = json.dumps(payload).encode()
        self.assertGreater(len(raw), 8192 * 2)
        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession",
                        return_value=Session(payload, chunk_size=8192)), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            found = await self.store.discover("gateway", connection_id)
        self.assertEqual(len(found), 600)
        self.assertEqual(found[0]["id"], payload["data"][0]["id"])

    async def test_discovery_size_limit_counts_chunks_without_content_length(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")
        raw = b'{"data":[{"id":"' + b"x" * (MAX_DISCOVERY_BYTES + 1) + b'"}]}'
        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession",
                        return_value=Session(raw, chunk_size=65536)), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            with self.assertRaisesRegex(DshProviderError, "too large"):
                await self.store.discover("gateway", connection_id)

    async def test_discovery_rejects_non_object_json_as_a_domain_error(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")
        for payload in ([{"id": "candidate"}], "text", None):
            with self.subTest(payload=payload):
                with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession",
                                return_value=Session(payload)), \
                     mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
                    with self.assertRaisesRegex(DshProviderError, "no model list"):
                        await self.store.discover("gateway", connection_id)

    async def test_discovery_timeout_is_a_domain_error(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")

        class TimeoutContent(Content):
            async def iter_chunked(self, _n):
                if False:                       # make this an async generator
                    yield b""
                raise asyncio.TimeoutError()

        response = Response(b"")
        response.content = TimeoutContent(b"")

        class TimeoutSession:
            def __init__(self, *_args, **_kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            def get(self, *_args, **_kwargs):
                return response

        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession", TimeoutSession), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            with self.assertRaisesRegex(DshProviderError, "model discovery failed: TimeoutError"):
                await self.store.discover("gateway", connection_id)

    async def test_discovery_skips_non_string_model_ids(self):
        saved = self.store.save(provider())
        connection_id = saved["connections"][0]["id"]
        self.store.set_key("gateway", "sk-test")
        payload = {"data": [
            {"id": 123}, {"id": ["x"]}, {"id": None}, {"id": "   "},
            {"id": "good"}, {"id": "bad\nid"},
            {"name": "models/gemini-test"}, {"name": 42},
        ]}
        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession", return_value=Session(payload)), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            found = await self.store.discover("gateway", connection_id)
        self.assertEqual([item["id"] for item in found], ["good", "gemini-test"])

    async def test_private_discovery_requires_explicit_opt_in(self):
        local = provider()
        local["connections"][0]["baseURL"] = "http://127.0.0.1:8000/v1"
        saved = self.store.save(local)
        connection = saved["connections"][0]
        resolved = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 8000))]
        with mock.patch("riesz_runner.dsh_providers.socket.getaddrinfo", return_value=resolved):
            with self.assertRaises(DshProviderError):
                await self.store._connector("gateway", connection, "http://127.0.0.1:8000/v1/models")
        local["connections"][0]["allowPrivateNetwork"] = True
        saved = self.store.save(local)
        connection = saved["connections"][0]
        with mock.patch("riesz_runner.dsh_providers.socket.getaddrinfo", return_value=resolved):
            connector = await self.store._connector("gateway", connection, "http://127.0.0.1:8000/v1/models")
        await connector.close()

    async def test_dsh_version_gate_marks_managed_routes_unavailable(self):
        self.store.save(provider())
        self.store.set_key("gateway", "sk-test")
        issue = "DeepSeek Harness 0.2.2-rc.1 低于最低支持版本 0.3.0-rc.2，请手动升级 DSH 后重试"
        status = dsh_version.DshVersionStatus("/fake/dsh", "0.2.2-rc.1", issue)
        with mock.patch.object(dsh_version, "status", new=mock.AsyncMock(return_value=status)):
            found = await routes.describe("dsh", self.creds, {"dsh": "/fake/dsh"})
        managed = next(route for route in found if route["id"] == "dsh-gateway:key")
        self.assertFalse(managed["available"])
        self.assertEqual(managed["reason"], issue)
        builtin = next(route for route in found if route["id"] == "deepseek:key")
        self.assertFalse(builtin["available"])
        self.assertNotIn("最低支持版本", builtin["reason"])
        listed = self.store.list(version_issue=issue)
        self.assertFalse(listed[0]["available"])
        self.assertEqual(listed[0]["reason"], issue)
        self.assertFalse(listed[0]["connections"][0]["available"])
        self.assertEqual(listed[0]["connections"][0]["reason"], issue)

    async def test_multiple_connections_share_models_and_one_key(self):
        body = provider()
        body["connections"].append({
            "api": "anthropic-messages",
            "baseURL": "https://gateway.example/anthropic",
        })
        saved = self.store.save(body)
        first, second = saved["connections"]
        self.assertEqual(len(saved["models"]), 2)
        self.assertNotEqual(first["route"], second["route"])
        self.assertTrue(second["id"].startswith("dsh-gateway-"))
        self.assertEqual(first["label"], "Example gateway · OpenAI Chat Completions")
        self.assertEqual(second["label"], "Example gateway · Anthropic Messages")
        for connection in (first, second):
            self.assertEqual(connection["harnesses"], [{"id": "dsh", "name": "DeepSeek Harness"}])

        self.store.set_key("gateway", "sk-shared")
        listed = self.store.public("gateway")
        self.assertTrue(all(item["available"] for item in listed["connections"]))
        self.assertEqual(await self.store.credential_for_route(first["route"]),
                         ("RIESZ_DSH_GATEWAY_API_KEY", "sk-shared"))
        self.assertEqual(await self.store.credential_for_route(second["route"]),
                         ("RIESZ_DSH_GATEWAY_API_KEY", "sk-shared"))
        first_row = json.loads(self.store.patch(first["route"]))[0]["insert"][0]["config"]
        second_row = json.loads(self.store.patch(second["route"]))[0]["insert"][0]["config"]
        self.assertEqual(first_row["models"], second_row["models"])
        self.assertEqual((first_row["api"], second_row["api"]),
                         ("openai-completions", "anthropic-messages"))
        self.assertNotEqual(first_row["displayName"], second_row["displayName"])
        first_binding = self.store.session_binding(first["route"], "model-b")
        second_binding = self.store.session_binding(second["route"], "model-b")
        self.assertNotEqual(first_binding["version"], second_binding["version"])
        self.assertEqual(first_binding["model"], second_binding["model"])

        updated = deepcopy(body)
        for item, connection in zip(updated["connections"], (first, second)):
            item["id"] = connection["id"]
            item.pop("headers", None)
        updated["connections"][1]["baseURL"] = "https://gateway.example/anthropic-v2"
        changed = self.store.save(updated)
        self.assertTrue(changed["connections"][0]["available"])
        self.assertFalse(changed["connections"][1]["keyAuthorized"])
        self.assertFalse(changed["connections"][1]["available"])
        self.assertTrue(changed["key"]["configured"])
        self.assertEqual(first_binding, self.store.session_binding(first["route"], "model-b"))
        self.assertNotEqual(second_binding, self.store.session_binding(second["route"], "model-b"))
        with self.assertRaises(DshProviderError):
            await self.store.credential_for_route(second["route"])

        # A newly added connection must not inherit the shared key's old
        # authorization: re-saving the key is what confirms a new endpoint.
        updated["connections"].append({"api": "google-generative-ai", "baseURL": "https://gateway.example/gemini"})
        with_key = self.store.save(updated)
        self.assertFalse(with_key["connections"][2]["keyAuthorized"])
        self.assertFalse(with_key["connections"][2]["available"])
        self.store.set_key("gateway", "sk-shared-again")
        self.assertTrue(all(item["keyAuthorized"] for item in self.store.public("gateway")["connections"]))

    async def test_new_connection_requires_confirmation_after_the_old_one_is_removed(self):
        saved = self.store.save(provider())
        original = saved["connections"][0]
        self.store.set_key("gateway", "sk-shared")
        self.assertTrue(self.store.public("gateway")["connections"][0]["keyAuthorized"])

        # Removing the old connection and adding another with the same endpoint
        # in one save is a new connection, not an endpoint of the old one.
        recreated = {
            "id": "gateway", "displayName": "Example gateway", "defaultModel": "model-b",
            "models": provider()["models"], "config": {},
            "connections": [{
                "api": original["api"], "baseURL": original["baseURL"],
            }],
        }
        saved = self.store.save(recreated)
        replacement = saved["connections"][0]
        self.assertNotEqual(replacement["id"], original["id"])
        self.assertFalse(replacement["keyAuthorized"])
        self.assertFalse(replacement["available"])
        self.assertTrue(saved["key"]["configured"])
        with self.assertRaises(DshProviderError):
            await self.store.credential_for_route(replacement["route"])
        self.store.set_key("gateway", "sk-shared")
        self.assertTrue(self.store.public("gateway")["connections"][0]["available"])

    async def test_connection_headers_and_shared_edits_are_isolated(self):
        body = provider()
        body["connections"].append({
            "api": "anthropic-messages",
            "baseURL": "https://gateway.example/anthropic",
            "headers": {"X-Second": "second-secret"},
        })
        saved = self.store.save(body)
        first, second = saved["connections"]
        self.store.set_key("gateway", "sk-shared")
        first_before = self.store.session_binding(first["route"], "model-b")
        second_before = self.store.session_binding(second["route"], "model-b")

        changed = deepcopy(body)
        for connection, existing in zip(changed["connections"], (first, second)):
            connection["id"] = existing["id"]
        changed["connections"][0]["baseURL"] = "https://other.example/v1"
        changed["connections"][0].pop("headers")       # the form omits write-only headers
        after_endpoint = self.store.save(changed)
        self.assertEqual(after_endpoint["connections"][0]["keyAuthorized"], False)
        self.assertEqual(after_endpoint["connections"][1]["keyAuthorized"], True)
        self.assertTrue(after_endpoint["connections"][1]["available"])
        self.assertNotEqual(first_before, self.store.session_binding(first["route"], "model-b"))
        self.assertEqual(second_before, self.store.session_binding(second["route"], "model-b"))
        self.assertNotIn("header-secret", self.store.patch(first["route"]))
        self.assertIn("second-secret", self.store.patch(second["route"]))

        # Provider-wide settings invalidate every connection's DSH row, not only
        # the connection that was last edited. Hidden per-connection headers survive.
        shared = deepcopy(changed)
        shared["config"]["transport"] = "websocket"
        before_shared = [
            self.store.session_binding(connection["route"], "model-b")
            for connection in after_endpoint["connections"]
        ]
        after_shared = self.store.save(shared)
        self.assertNotEqual(before_shared[0], self.store.session_binding(first["route"], "model-b"))
        self.assertNotEqual(before_shared[1], self.store.session_binding(second["route"], "model-b"))
        self.assertIn("second-secret", self.store.patch(second["route"]))
        self.assertEqual(after_shared["config"]["transport"], "websocket")

        # Saving the shared key re-authorizes the endpoint that was changed above.
        self.store.set_key("gateway", "sk-shared-again")
        self.assertTrue(all(item["keyAuthorized"] for item in self.store.public("gateway")["connections"]))
        self.assertEqual(await self.store.credential_for_route(first["route"]),
                         ("RIESZ_DSH_GATEWAY_API_KEY", "sk-shared-again"))

    def test_rejects_duplicate_or_stolen_connections_atomically(self):
        original = self.store.save(provider())
        other = self.store.save({
            "id": "other", "displayName": "Other", "models": [{"id": "one"}],
            "connections": [{"api": "openai-completions", "baseURL": "https://other.example/v1"}],
        })
        before = self.store.public("gateway")

        duplicate = provider()
        duplicate["connections"].append({
            "api": "openai-completions", "baseURL": "https://gateway.example/v1/",
        })
        with self.assertRaisesRegex(DshProviderError, "duplicate"):
            self.store.save(duplicate)

        reused_id = provider()
        reused_id["connections"].append({
            "id": other["connections"][0]["id"], "api": "anthropic-messages",
            "baseURL": "https://gateway.example/anthropic",
        })
        with self.assertRaisesRegex(DshProviderError, "unknown DSH connection"):
            self.store.save(reused_id)

        repeated_id = provider()
        repeated_id["connections"] = [
            {**provider()["connections"][0], "id": original["connections"][0]["id"]},
            {"id": original["connections"][0]["id"], "api": "anthropic-messages",
             "baseURL": "https://gateway.example/anthropic"},
        ]
        with self.assertRaisesRegex(DshProviderError, "duplicate DSH connection"):
            self.store.save(repeated_id)

        missing = provider()
        missing["connections"] = []
        with self.assertRaisesRegex(DshProviderError, "at least one"):
            self.store.save(missing)
        many = provider()
        many["connections"] = [
            {"api": "anthropic-messages", "baseURL": f"https://gateway.example/{index}"}
            for index in range(33)
        ]
        with self.assertRaisesRegex(DshProviderError, "too many"):
            self.store.save(many)

        self.assertEqual(self.store.public("gateway"), before)
        self.assertEqual(self.store.public("other"), other)

    def test_harnesses_are_derived_from_protocol_capabilities(self):
        """A future harness reuses the connection instead of adding another Base URL field."""
        self.assertEqual(harness_support(), [{
            "id": "dsh", "name": "DeepSeek Harness", "apis": list(APIS),
        }])
        future = (
            {"id": "dsh", "name": "DeepSeek Harness", "apis": frozenset(APIS)},
            {"id": "other", "name": "Another Harness", "apis": frozenset({"anthropic-messages"})},
        )
        body = provider()
        body["connections"].append({"api": "anthropic-messages", "baseURL": "https://gateway.example/anthropic"})
        with mock.patch("riesz_runner.dsh_providers.HARNESS_SUPPORT", future):
            self.assertEqual(HARNESS_SUPPORT[0]["id"], "dsh")
            saved = self.store.save(body)
            # Each protocol connection computes its own applicable list, in one
            # place and without saving harness names or URLs per harness.
            self.assertEqual([item["id"] for item in saved["connections"][0]["harnesses"]], ["dsh"])
            self.assertEqual([item["id"] for item in saved["connections"][1]["harnesses"]], ["dsh", "other"])
            self.assertEqual(len(saved["connections"]), 2)
            stored = self.store._one("gateway")
            self.assertTrue(all("harnesses" not in item for item in stored["connections"]))
            self.assertNotIn("harnesses", self.store.public("gateway"))

    async def test_discovery_uses_the_selected_connection_protocol_and_url(self):
        body = provider()
        body["connections"].append({
            "api": "anthropic-messages", "baseURL": "https://gateway.example/anthropic",
        })
        saved = self.store.save(body)
        self.store.set_key("gateway", "sk-shared")
        calls = []

        class RecordingSession:
            def __init__(self, *_args, **_kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *_args):
                return None

            def get(self, url, **kwargs):
                calls.append((url, kwargs["headers"]))
                return Response({"data": [{"id": "candidate"}]})

        with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession", RecordingSession), \
             mock.patch.object(self.store, "_connector", new=mock.AsyncMock(return_value=None)):
            await self.store.discover("gateway", saved["connections"][1]["id"])
            await self.store.discover("gateway", saved["connections"][0]["id"])
        self.assertEqual(calls[0][0], "https://gateway.example/anthropic/v1/models?limit=1000")
        self.assertEqual(calls[0][1]["x-api-key"], "sk-shared")
        self.assertEqual(calls[0][1]["anthropic-version"], "2023-06-01")
        self.assertEqual(calls[1][0], "https://gateway.example/v1/models")
        self.assertEqual(calls[1][1]["Authorization"], "Bearer sk-shared")
        with self.assertRaisesRegex(DshProviderError, "unknown DSH connection"):
            await self.store.discover("gateway", "dsh-missing")

    def test_legacy_v1_registry_is_rejected_and_never_overwritten(self):
        state = self.tmp / "state"
        state.mkdir(parents=True, exist_ok=True)
        record = {
            "config": {
                "displayName": "Legacy", "api": "openai-completions",
                "baseURL": "https://legacy.example/v1", "models": [{"id": "one"}],
            },
            "keyBinding": {"api": "openai-completions", "baseURL": "https://legacy.example/v1"},
            "defaultModel": None, "updatedAt": 1.0, "keyUpdatedAt": 2.0,
            "allowPrivateNetwork": False, "configVersion": "legacy-version",
        }
        path = state / "dsh-providers.json"
        path.write_text(json.dumps({"version": 1, "providers": {"legacy": record}}), encoding="utf-8")
        before = path.read_bytes()
        (state / "dsh-keys").mkdir()
        key_path = state / "dsh-keys" / "legacy.key"
        key_path.write_text("sk-old\n", encoding="utf-8")

        with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
            self.store.list()
        with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
            self.store.save(provider("other"))
        self.assertEqual(path.read_bytes(), before)
        with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
            self.store.set_key("legacy", "sk-new")
        self.assertEqual(key_path.read_text(encoding="utf-8"), "sk-old\n")

    def test_record_without_a_connection_list_is_rejected(self):
        state = self.tmp / "state"
        state.mkdir(parents=True, exist_ok=True)
        path = state / "dsh-providers.json"
        path.write_text(json.dumps({"version": 2, "providers": {
            "broken": {"config": {"displayName": "Broken", "models": []}, "connections": {}},
        }}), encoding="utf-8")
        before = path.read_bytes()
        with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
            self.store.list()
        with self.assertRaisesRegex(DshProviderError, "registry is invalid"):
            self.store.save(provider("other"))
        self.assertEqual(path.read_bytes(), before)


class ApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-dsh-provider-api-"))
        self.cfg = config(self.tmp)
        self.client = TestClient(TestServer(build_app(self.cfg)))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def call(self, method: str, path: str, body: dict | None = None, status: int = 200) -> dict:
        response = await self.client.request(method, "/v1/" + path, json=body,
                                             headers={"Authorization": "Bearer " + "t" * 32})
        data = await response.json()
        self.assertEqual(response.status, status, data)
        return data

    async def test_crud_and_write_only_key(self):
        unauthenticated = await self.client.get("/v1/dsh/providers")
        self.assertEqual(unauthenticated.status, 401)
        saved = await self.call("POST", "dsh/providers/save", {"provider": provider()})
        self.assertEqual(saved["provider"]["id"], "gateway")
        await self.call("POST", "dsh/providers/gateway/key", {"key": "sk-api-secret"})
        listed = await self.call("GET", "dsh/providers")
        self.assertEqual(listed["harnessSupport"], [{
            "id": "dsh", "name": "DeepSeek Harness", "apis": list(APIS),
        }])
        self.assertTrue(listed["providers"][0]["key"]["configured"])
        self.assertNotIn("sk-api-secret", json.dumps(listed))
        self.assertNotIn("header-secret", json.dumps(listed))
        await self.call("POST", "dsh/providers/gateway/key", {"clear": True})
        self.assertFalse((await self.call("GET", "dsh/providers"))["providers"][0]["key"]["configured"])
        await self.call("POST", "dsh/providers/gateway/delete", {})
        self.assertEqual((await self.call("GET", "dsh/providers"))["providers"], [])

    async def test_used_provider_can_change_and_delete_and_marks_sessions_stale(self):
        saved = await self.call("POST", "dsh/providers/save", {"provider": provider()})
        hub = self.client.server.app[HUB]
        store = hub.credentials.dsh_providers
        route = saved["provider"]["connections"][0]["route"]
        hub.harnesses.records["session"] = {
            "id": "session", "harness": "dsh", "api": route, "model": "model-b",
            "dshProviderBinding": store.session_binding(route, "model-b"),
        }

        cosmetic = keep_connection_ids(provider(), saved["provider"])
        cosmetic["displayName"] = "Renamed gateway"
        await self.call("POST", "dsh/providers/save", {"provider": cosmetic})
        self.assertIsNone(hub.harnesses._provider_config_issue("session"))

        baseline = keep_connection_ids(provider(), saved["provider"])
        await self.call("POST", "dsh/providers/save", {"provider": baseline})
        rec = hub.harnesses.records["session"]
        self.assertIsNone(hub.harnesses._provider_config_issue("session"))
        rec["model"] = "model-b"
        changed = keep_connection_ids(provider(), saved["provider"])
        changed["connections"][0]["baseURL"] = "https://changed.example/v1"
        changed["connections"][0].pop("headers")
        await self.call("POST", "dsh/providers/save", {"provider": changed})
        self.assertTrue(hub.harnesses._provider_config_issue("session"))
        self.assertIn("DSH 服务商", hub.harnesses.state("session")["providerConfigIssue"])

        await self.call("POST", "dsh/providers/gateway/delete", {})
        self.assertEqual((await self.call("GET", "dsh/providers"))["providers"], [])
        self.assertTrue(hub.harnesses._provider_config_issue("session"))

    async def test_validation_error(self):
        bad = provider()
        bad["connections"][0]["api"] = "unknown-protocol"
        await self.call("POST", "dsh/providers/save", {"provider": bad}, 400)

    async def test_corrupt_registry_preserves_builtin_catalog_and_managed_session_guard(self):
        saved = await self.call("POST", "dsh/providers/save", {"provider": provider()})
        hub = self.client.server.app[HUB]
        route = saved["provider"]["connections"][0]["route"]
        hub.harnesses.records["session"] = {
            "id": "session", "harness": "dsh", "api": route, "model": "model-b",
            "dshProviderBinding": hub.credentials.dsh_providers.session_binding(route, "model-b"),
        }
        (self.cfg.state_dir / "dsh-providers.json").write_bytes(b"{broken registry\n")

        listed = await self.call("GET", "harnesses")
        by_id = {item["id"]: item for item in listed["harnesses"]}
        self.assertIn("claude", by_id)
        self.assertIn("codex", by_id)
        dsh_routes = {item["id"] for item in by_id["dsh"]["routes"]}
        self.assertIn("deepseek:key", dsh_routes)
        self.assertNotIn(route, dsh_routes)
        self.assertTrue(hub.harnesses._provider_config_issue("session"))
        with self.assertRaisesRegex(ControlError, "DSH 服务商配置已更改"):
            await hub.harnesses.ensure("session")

    async def test_corrupt_registry_provider_list_is_an_error_not_an_empty_list(self):
        await self.call("POST", "dsh/providers/save", {"provider": provider()})
        path = self.cfg.state_dir / "dsh-providers.json"
        path.write_bytes(b"{broken registry\n")
        error = await self.call("GET", "dsh/providers", status=503)
        self.assertIn("could not be read", error["error"])
        self.assertNotIn("providers", error)
        self.assertEqual(path.read_bytes(), b"{broken registry\n")

    async def test_deeply_invalid_registry_is_a_503_and_failed_writes_change_nothing(self):
        await self.call("POST", "dsh/providers/save", {"provider": provider()})
        await self.call("POST", "dsh/providers/gateway/key", {"key": "sk-original"})
        path = self.cfg.state_dir / "dsh-providers.json"
        key_path = self.cfg.state_dir / "dsh-keys" / "gateway.key"
        document = json.loads(path.read_text(encoding="utf-8"))
        document["providers"]["gateway"]["connections"][0] = None
        path.write_text(json.dumps(document), encoding="utf-8")
        registry_before = path.read_bytes()
        key_before = key_path.read_bytes()

        error = await self.call("GET", "dsh/providers", status=503)
        self.assertIn("registry is invalid", error["error"])
        self.assertNotIn("providers", error)
        await self.call("POST", "dsh/providers/save", {"provider": provider("other")}, 400)
        await self.call("POST", "dsh/providers/gateway/key", {"key": "sk-replacement"}, 400)
        await self.call("POST", "dsh/providers/gateway/key", {"clear": True}, 400)
        self.assertEqual(path.read_bytes(), registry_before)
        self.assertEqual(key_path.read_bytes(), key_before)

    async def test_connection_actions_require_a_connection_id(self):
        await self.call("POST", "dsh/providers/save", {"provider": provider()})
        await self.call("POST", "dsh/providers/gateway/discover", {}, 400)
        await self.call("POST", "dsh/providers/gateway/test", {}, 400)

    async def test_discovery_error_responses_are_400_not_500(self):
        await self.call("POST", "dsh/providers/save", {"provider": provider()})
        await self.call("POST", "dsh/providers/gateway/key", {"key": "sk-test"})
        store = self.client.server.app[HUB].credentials.dsh_providers
        connection = store.public("gateway")["connections"][0]
        for payload in ([{"id": "candidate"}], "text"):
            with self.subTest(payload=payload):
                with mock.patch("riesz_runner.dsh_providers.aiohttp.ClientSession",
                                return_value=Session(payload)), \
                     mock.patch.object(store, "_connector", new=mock.AsyncMock(return_value=None)):
                    error = await self.call(
                        "POST", "dsh/providers/gateway/discover", {"connectionId": connection["id"]}, 400)
                self.assertIn("no model list", error["error"])


class ModelRequestApiTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-dsh-model-request-"))
        self.cfg = config(self.tmp)
        self.client = TestClient(TestServer(build_app(self.cfg)))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.hub = self.client.server.app[HUB]
        body = provider()
        body["models"] = [{"id": model_id} for model_id in SPECIAL_MODEL_IDS]
        body["defaultModel"] = SPECIAL_MODEL_IDS[0]
        saved = self.hub.credentials.dsh_providers.save(body)
        self.hub.credentials.dsh_providers.set_key("gateway", "sk-test")
        self.route = saved["connections"][0]["route"]
        self.sid = "11111111-1111-4111-8111-111111111111"
        self.hub.harnesses.records[self.sid] = {
            "id": self.sid, "harness": "dsh", "api": self.route, "model": SPECIAL_MODEL_IDS[0],
        }
        version_patch = mock.patch.object(dsh_version, "issue", new=mock.AsyncMock(return_value=None))
        version_patch.start()
        self.addCleanup(version_patch.stop)

    async def call(self, method: str, path: str, body: dict, status: int) -> dict:
        response = await self.client.request(method, "/v1/" + path, json=body,
                                             headers={"Authorization": "Bearer " + "t" * 32})
        data = await response.json()
        self.assertEqual(response.status, status, data)
        return data

    def mock_success(self) -> None:
        self.hub.harnesses.create = mock.AsyncMock(return_value=SimpleNamespace(session_id="created-session"))
        self.hub.harnesses.state = mock.Mock(return_value={})
        self.hub.harnesses.set = mock.AsyncMock()
        self.hub.harnesses.set_api = mock.AsyncMock()
        self.hub.delivery.send = mock.AsyncMock(return_value={"uuid": "message-uuid", "held": False})
        self.hub.handoff = mock.AsyncMock(return_value="handed-off-session")
        self.hub.session_state = mock.Mock(return_value={})

    async def entry(self, kind: str, model, route: str | None, status: int = 200) -> None:
        if kind == "create":
            body = {"cwd": str(self.tmp), "harness": "dsh", "model": model}
            if route is not None:
                body["api"] = route
            await self.call("POST", "sessions", body, status)
        elif kind == "send":
            await self.call("POST", f"sessions/{self.sid}/messages", {"text": "hello", "model": model}, status)
        elif kind == "model":
            await self.call("POST", f"sessions/{self.sid}/model", {"model": model}, status)
        elif kind == "api":
            self.assertIsNotNone(route)
            await self.call("POST", f"sessions/{self.sid}/api", {"api": route, "model": model}, status)
        elif kind == "handoff":
            body = {"harness": "dsh", "model": model}
            if route is not None:
                body["api"] = route
            await self.call("POST", f"sessions/{self.sid}/handoff", body, status)
        else:
            self.fail(f"unknown endpoint kind {kind}")

    def assert_model_forwarded(self, kind: str, model: str, route: str | None = None) -> None:
        if kind == "create":
            call = self.hub.harnesses.create.await_args
            self.assertEqual(call.kwargs["model"], model)
            self.assertEqual(call.kwargs["api"], route)
        elif kind == "send":
            self.assertEqual(self.hub.delivery.send.await_args.kwargs["model"], model)
        elif kind == "model":
            self.hub.harnesses.set.assert_awaited_with(self.sid, "model", model)
        elif kind == "api":
            self.hub.harnesses.set_api.assert_awaited_with(self.sid, route, model)
        elif kind == "handoff":
            call = self.hub.handoff.await_args
            self.assertEqual(call.kwargs["model"], model)
            self.assertEqual(call.kwargs["api"], route)

    def assert_nothing_started(self) -> None:
        self.hub.harnesses.create.assert_not_awaited()
        self.hub.harnesses.set.assert_not_awaited()
        self.hub.harnesses.set_api.assert_not_awaited()
        self.hub.delivery.send.assert_not_awaited()
        self.hub.handoff.assert_not_awaited()

    async def test_special_managed_ids_are_accepted_by_all_five_http_entries(self):
        self.mock_success()
        for model_id in SPECIAL_MODEL_IDS:
            for kind in ("create", "send", "model", "api", "handoff"):
                with self.subTest(model=model_id, endpoint=kind):
                    await self.entry(kind, model_id, self.route)
                    self.assert_model_forwarded(kind, model_id, self.route)

    async def test_create_and_handoff_reuse_the_resolved_default_managed_route(self):
        self.mock_success()
        for model_id in SPECIAL_MODEL_IDS:
            for kind in ("create", "handoff"):
                with self.subTest(model=model_id, endpoint=kind):
                    await self.entry(kind, model_id, None)
                    self.assert_model_forwarded(kind, model_id, self.route)

    async def test_special_ids_do_not_relax_builtin_dsh_routes(self):
        self.mock_success()
        self.hub.harnesses.records[self.sid]["api"] = "deepseek:key"
        for model_id in SPECIAL_MODEL_IDS:
            for kind in ("create", "send", "model", "api", "handoff"):
                with self.subTest(model=model_id, endpoint=kind):
                    await self.entry(kind, model_id, "deepseek:key", 400)
        self.assert_nothing_started()

        self.hub.credentials.dsh_providers.delete("gateway")
        self.hub.credentials.set_key("deepseek", "sk-built-in")
        for kind in ("create", "handoff"):
            await self.entry(kind, SPECIAL_MODEL_IDS[0], None, 400)
        self.assert_nothing_started()

    async def test_a_model_must_belong_to_the_actual_managed_route(self):
        self.mock_success()
        candidate = "only+in@another-provider"
        other = provider("other")
        other["models"] = [{"id": candidate}]
        other["defaultModel"] = candidate
        self.hub.credentials.dsh_providers.save(other)
        for kind in ("create", "send", "model", "api", "handoff"):
            with self.subTest(endpoint=kind):
                await self.entry(kind, candidate, self.route, 400)
        self.assert_nothing_started()

    async def test_builtin_bracket_rule_remains_endpoint_specific(self):
        self.mock_success()
        self.hub.harnesses.records[self.sid]["api"] = "deepseek:key"
        model = "model[alias]"
        for kind in ("api", "handoff"):
            await self.entry(kind, model, "deepseek:key")
            self.assert_model_forwarded(kind, model, "deepseek:key")
        for kind in ("create", "send", "model"):
            with self.subTest(endpoint=kind):
                await self.entry(kind, model, "deepseek:key", 400)
        self.hub.harnesses.create.assert_not_awaited()
        self.hub.harnesses.set.assert_not_awaited()
        self.hub.delivery.send.assert_not_awaited()

    async def test_non_string_control_and_untrimmed_ids_fail_cleanly(self):
        self.mock_success()
        for model in (["not-a-string"], "bad\nmodel", f" {SPECIAL_MODEL_IDS[0]} "):
            for kind in ("create", "send", "model", "api", "handoff"):
                with self.subTest(model=model, endpoint=kind):
                    await self.entry(kind, model, self.route, 400)
        self.assert_nothing_started()

    async def test_unknown_managed_route_never_escapes_as_a_server_error(self):
        self.mock_success()
        missing = "dsh-missing:key"
        for kind in ("create", "handoff", "api"):
            with self.subTest(endpoint=kind):
                await self.entry(kind, SPECIAL_MODEL_IDS[0], missing, 400)
        self.hub.harnesses.records[self.sid]["api"] = missing
        for kind in ("send", "model"):
            with self.subTest(endpoint=kind):
                await self.entry(kind, SPECIAL_MODEL_IDS[0], missing, 400)
        self.assert_nothing_started()


class SessionIntegrationTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-dsh-provider-session-"))
        self.cfg = config(self.tmp)
        self.creds = Credentials(self.cfg)
        self.saved = self.creds.dsh_providers.save(provider())
        self.creds.dsh_providers.set_key("gateway", "sk-selected")
        self.harnesses = Harnesses(SimpleNamespace(
            cfg=self.cfg, credentials=self.creds,
            broadcast_global=mock.AsyncMock(), broadcast_session=mock.AsyncMock(),
            tool_server=None, extra_tools=[],
        ))
        self.harnesses.bin = lambda _harness: "/bin/sh"
        # These tests replace the real dsh binary (see `bin` above); the
        # version gate has its own tests in test_dsh_version.py.
        version_patch = mock.patch.object(dsh_version, "issue", new=mock.AsyncMock(return_value=None))
        version_patch.start()
        self.addCleanup(version_patch.stop)

    async def test_environment_contains_only_the_selected_managed_key(self):
        self.creds.set_key("deepseek", "sk-unrelated")
        with mock.patch.object(ClaudeProcess, "_child_env", return_value={
            "PATH": "/bin", "OPENAI_API_KEY": "stale", "DEEPSEEK_API_KEY": "stale",
            "RIESZ_DSH_OTHER_API_KEY": "other",
        }):
            env = await self.harnesses._env("dsh", "dsh-gateway:key")
        self.assertEqual(env["RIESZ_DSH_GATEWAY_API_KEY"], "sk-selected")
        self.assertNotIn("RIESZ_DSH_OTHER_API_KEY", env)
        self.assertNotIn("OPENAI_API_KEY", env)
        self.assertNotIn("DEEPSEEK_API_KEY", env)

    async def test_session_patch_is_private_and_additive(self):
        path = await self.harnesses._patch("dsh", "session-id", "dsh-gateway:key")
        self.assertEqual(stat.S_IMODE(Path(path).stat().st_mode), 0o600)
        data = json.loads(Path(path).read_text())
        self.assertEqual(data[0]["insert"][0]["config"]["provider"], "dsh-gateway")
        self.assertNotIn("sk-selected", Path(path).read_text())
        models = await self.harnesses.models(harness="dsh", route="dsh-gateway:key")
        self.assertEqual([m["value"] for m in models], ["model-a", "model-b"])

    def _record(self, session_id: str = "session") -> dict:
        route = "dsh-gateway:key"
        return {
            "id": session_id, "harness": "dsh", "cwd": str(self.tmp), "api": route, "model": "model-b",
            "effort": "high", "mode": None, "dshProviderBinding": self.creds.dsh_providers.session_binding(route, "model-b"),
        }

    async def test_changed_provider_blocks_sending_until_a_route_is_selected(self):
        self.harnesses.records["session"] = self._record()
        changed = keep_connection_ids(provider(), self.saved)
        changed["models"][1]["contextWindow"] = 65536
        self.creds.dsh_providers.save(changed)
        self.assertIn("DSH 服务商", self.harnesses._provider_config_issue("session"))
        with self.assertRaisesRegex(ControlError, "DSH 服务商配置已更改"):
            await self.harnesses.send("session", "hello", [], "message-uuid")

        self.harnesses.summary = lambda _session_id: {"sessionId": "session"}
        self.harnesses.state = lambda _session_id: {}
        await self.harnesses.set_api("session", "dsh-gateway:key", "model-b")
        self.assertIsNone(self.harnesses._provider_config_issue("session"))

    async def test_explicit_model_on_send_adopts_current_provider(self):
        self.harnesses.records["session"] = self._record()
        changed = keep_connection_ids(provider(), self.saved)
        changed["models"] = [{"id": "model-c"}]
        changed["defaultModel"] = "model-c"
        self.creds.dsh_providers.save(changed)
        self.assertTrue(self.harnesses._provider_config_issue("session"))
        self.harnesses.summary = lambda _session_id: {"sessionId": "session"}

        driver = SimpleNamespace(send=mock.AsyncMock(), effort=None)
        ensure = mock.AsyncMock(return_value=driver)
        with mock.patch.object(self.harnesses, "ensure", ensure):
            await self.harnesses.send("session", "hello", [], "message-uuid", model="model-c")
        ensure.assert_awaited_once_with("session", allow_provider_change=True)
        driver.send.assert_awaited_once()
        self.assertIsNone(self.harnesses._provider_config_issue("session"))
        self.assertIsNone(self.harnesses.records["session"]["effort"])  # do not resurrect it on a later resume

    async def test_model_change_rebinds_session_at_the_same_provider_version(self):
        rec = self._record()
        self.harnesses.records["session"] = rec
        driver = SimpleNamespace(alive=True, model="model-b", effort="high", mode=None,
                                 set_model=mock.AsyncMock())

        async def set_model(value: str, *, supported_efforts=None) -> None:
            driver.model = value
            if supported_efforts is not None and driver.effort not in supported_efforts:
                driver.effort = None

        driver.set_model = set_model
        self.harnesses.drivers["session"] = driver
        await self.harnesses.set("session", "model", "model-a")
        self.assertEqual(rec["model"], "model-a")
        self.assertIsNone(self.harnesses._provider_config_issue("session"))
        self.assertEqual(rec["dshProviderBinding"], self.creds.dsh_providers.session_binding("dsh-gateway:key", "model-a"))

    async def test_new_managed_model_is_written_into_the_patch_before_restart(self):
        rec = self._record()
        self.harnesses.records["session"] = rec
        changed = keep_connection_ids(provider(), self.saved)
        changed["models"].append({"id": "model-c"})
        self.creds.dsh_providers.save(changed)
        patch_path = self.harnesses.cache_dir / "session.dsh-patch.yml"
        calls = []

        class Driver:
            alive = True
            busy = False
            permissions: dict = {}
            tasks: set = set()
            model = "model-b"
            effort = "high"
            mode = None
            default_model = "model-b"

            async def set_model(self, value, *, supported_efforts=None):
                calls.append(("set_model", value, patch_path.read_text(encoding="utf-8")))
                self.model = value
                if supported_efforts is not None and self.effort not in supported_efforts:
                    self.effort = None

        self.harnesses.drivers["session"] = Driver()
        await self.harnesses.set("session", "model", "model-c")
        self.assertEqual([call[:2] for call in calls], [("set_model", "model-c")])
        self.assertIn('"id":"model-c"', calls[0][2])
        self.assertEqual(rec["model"], "model-c")
        self.assertIsNone(rec["effort"])
        self.assertIsNone(self.harnesses._provider_config_issue("session"))
        self.assertEqual(rec["dshProviderBinding"],
                         self.creds.dsh_providers.session_binding("dsh-gateway:key", "model-c"))

    async def test_unknown_managed_model_fails_before_any_restart_or_record_change(self):
        rec = self._record()
        self.harnesses.records["session"] = rec
        patch_path = await self.harnesses._patch("dsh", "session", "dsh-gateway:key")
        before_patch = Path(patch_path).read_text(encoding="utf-8")
        before_record = json.dumps(rec, sort_keys=True)
        driver = SimpleNamespace(alive=True, model="model-b", effort="high", mode=None, default_model="model-b",
                                 set_model=mock.AsyncMock())
        self.harnesses.drivers["session"] = driver
        with self.assertRaisesRegex(ControlError, "no longer configured"):
            await self.harnesses.set("session", "model", "not-a-configured-model")
        driver.set_model.assert_not_awaited()
        self.assertEqual(json.dumps(rec, sort_keys=True), before_record)
        self.assertEqual(Path(patch_path).read_text(encoding="utf-8"), before_patch)

    async def test_dsh_version_gate_blocks_a_managed_start_and_route_switch(self):
        rec = self._record()
        self.harnesses.records["session"] = rec
        issue = "DeepSeek Harness 0.2.2-rc.1 低于最低支持版本 0.3.0-rc.2，请手动升级 DSH 后重试"
        with mock.patch.object(dsh_version, "issue", new=mock.AsyncMock(return_value=issue)):
            with self.assertRaisesRegex(ControlError, "低于最低支持版本"):
                await self.harnesses._make(
                    "dsh", cwd=str(self.tmp), session_id="session", route="dsh-gateway:key",
                    model="model-b", effort=None, mode=None,
                )
            with self.assertRaisesRegex(ControlError, "低于最低支持版本"):
                await self.harnesses.set_api("session", "dsh-gateway:key", "model-a")
        self.assertEqual(rec["model"], "model-b")
        self.assertEqual(rec["api"], "dsh-gateway:key")

    async def test_old_dsh_version_reason_only_applies_when_managed_routes_exist(self):
        issue = "DeepSeek Harness 0.2.2-rc.1 低于最低支持版本 0.3.0-rc.2，请手动升级 DSH 后重试"
        self.harnesses.hub.bins = lambda: {}
        with mock.patch.object(dsh_version, "issue", new=mock.AsyncMock(return_value=issue)):
            listed = {item["id"]: item for item in await self.harnesses.available()}
            self.assertFalse(listed["dsh"]["available"])
            self.assertIn("低于最低支持版本", listed["dsh"]["reason"])

            self.creds.dsh_providers.delete("gateway")
            listed = {item["id"]: item for item in await self.harnesses.available()}
            self.assertFalse(listed["dsh"]["available"])
            self.assertEqual(listed["dsh"]["reason"], "没有可用的订阅或 API key")

    def test_legacy_dsh_record_gets_binding_on_load(self):
        rec = self._record()
        rec["id"] = "legacy"
        del rec["dshProviderBinding"]
        self.harnesses.records["legacy"] = rec
        self.harnesses._save()
        reloaded = Harnesses(SimpleNamespace(cfg=self.cfg, credentials=self.creds))
        self.assertEqual(reloaded.records["legacy"]["dshProviderBinding"],
                         self.creds.dsh_providers.session_binding("dsh-gateway:key", "model-b"))

    async def test_route_and_model_changes_reset_incompatible_effort(self):
        self.harnesses.summary = lambda _session_id: {"sessionId": "session"}
        self.harnesses.state = lambda _session_id: {}
        self.harnesses.records["session"] = {
            "id": "session", "harness": "dsh", "cwd": str(self.tmp),
            "api": "dsh-gateway:key", "model": "model-b", "effort": "high",
        }
        await self.harnesses.set_api("session", "dsh-gateway:key", "model-a")
        self.assertIsNone(self.harnesses.records["session"]["effort"])

        driver = await self.harnesses._make(
            "dsh", cwd=str(self.tmp), session_id="session", route="dsh-gateway:key",
            model="model-a", effort="high", mode=None,
        )
        self.assertIsNone(driver.effort)
        self.assertEqual(driver.model, "model-a")

        driver = await self.harnesses._make(
            "dsh", cwd=str(self.tmp), session_id="session", route="dsh-gateway:key",
            model="model-b", effort="high", mode=None,
        )
        self.assertEqual(driver.effort, "high")

        driver._apply_restart = mock.AsyncMock()
        await driver.set_model("model-a", supported_efforts=[])
        self.assertIsNone(driver.effort)
        driver._apply_restart.assert_awaited_once()

    async def test_new_managed_model_supporting_current_effort_preserves_it(self):
        rec = self._record()
        self.harnesses.records["session"] = rec
        changed = keep_connection_ids(provider(), self.saved)
        changed["models"].append({"id": "model-c", "reasoningEfforts": {"low": "low", "high": "high"}})
        self.creds.dsh_providers.save(changed)
        driver = DshDriver(cwd=str(self.tmp), sink=None, session_id="session", provider="dsh-gateway",
                           model="model-b", default_model="model-b", effort="high", mode=None)
        driver.alive = True
        driver._apply_restart = mock.AsyncMock()
        self.harnesses.drivers["session"] = driver

        await self.harnesses.set("session", "model", "model-c")

        self.assertEqual(driver.model, "model-c")
        self.assertEqual(driver.effort, "high")
        self.assertEqual(rec["effort"], "high")
        driver._apply_restart.assert_awaited_once()
        patch = (self.harnesses.cache_dir / "session.dsh-patch.yml").read_text(encoding="utf-8")
        self.assertIn('"id":"model-c"', patch)

    async def test_set_api_uses_the_managed_default_models_effort_capabilities(self):
        self.harnesses.summary = lambda _session_id: {"sessionId": "session"}
        self.harnesses.state = lambda _session_id: {}
        changed = keep_connection_ids(provider(), self.saved)
        changed["models"].append({"id": "model-c", "reasoningEfforts": {"high": "high"}})
        for default_model, expected in (("model-c", "high"), ("model-a", None)):
            with self.subTest(default=default_model):
                rec = self._record()
                self.harnesses.records["session"] = rec
                changed["defaultModel"] = default_model
                self.creds.dsh_providers.save(changed)
                await self.harnesses.set_api("session", "dsh-gateway:key", None)
                self.assertIsNone(rec["model"])
                self.assertEqual(rec["effort"], expected)

    async def test_set_api_preserves_effort_for_builtin_dsh_and_codex(self):
        self.harnesses.summary = lambda _session_id: {"sessionId": "session"}
        self.harnesses.state = lambda _session_id: {}
        cases = (
            ("dsh", "deepseek:key", "deepseek-v4-pro", "high", "high"),
            ("dsh", "deepseek:key", "deepseek-v4-pro", "medium", None),
            ("dsh", "openai:key", "gpt-other", "medium", "medium"),
            ("codex", "deepseek:key", "deepseek-v4-pro", "high", "high"),
        )
        for harness, route, model, effort, expected in cases:
            with self.subTest(harness=harness, route=route, effort=effort):
                self.harnesses.records["session"] = {
                    "id": "session", "harness": harness, "cwd": str(self.tmp),
                    "api": route, "model": "previous-model", "effort": effort, "mode": None,
                }
                await self.harnesses.set_api("session", route, model)
                self.assertEqual(self.harnesses.records["session"]["effort"], expected)

    def test_reasoning_effort_wire_mapping_trim_and_validation(self):
        body = provider("mapped-gw")
        body["defaultModel"] = "custom-r1"
        body["models"] = [{
            "id": "custom-r1",
            "reasoningEfforts": {"off": " none ", "low": "low", "max": " xhigh "},
        }]
        saved = self.creds.dsh_providers.save(body)
        self.assertEqual(
            saved["models"][0]["reasoningEfforts"],
            {"off": "none", "low": "low", "max": "xhigh"},
        )
        bad = provider("bad-wire-gw")
        bad["defaultModel"] = "custom-r1"
        bad["models"] = [{"id": "custom-r1", "reasoningEfforts": {"high": "   "}}]
        with self.assertRaises(DshProviderError):
            self.creds.dsh_providers.save(bad)


if __name__ == "__main__":
    unittest.main()
