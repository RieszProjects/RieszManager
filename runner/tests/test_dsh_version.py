"""The DeepSeek Harness minimum-version gate for managed DSH provider routes."""

from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from riesz_runner import dsh_version


class FakeProcess:
    def __init__(self, stdout: bytes = b"0.3.0-rc.2\n", stderr: bytes = b"", code: int = 0,
                 hang: bool = False) -> None:
        self.stdout = stdout
        self.stderr = stderr
        self.code = code
        self.hang = hang
        self.killed = False

    @property
    def returncode(self) -> int:
        return self.code

    async def communicate(self) -> tuple[bytes, bytes]:
        if self.hang:
            await asyncio.sleep(3600)
        return self.stdout, self.stderr

    def kill(self) -> None:
        self.killed = True

    async def wait(self) -> int:
        return self.code


class DshVersionTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        dsh_version.clear_cache()
        self.tmp = Path(tempfile.mkdtemp(prefix="rz-dsh-version-"))
        self.binary = self.tmp / "dsh"
        self.binary.write_text("#!/bin/sh\n", encoding="utf-8")

    async def status(self, process: FakeProcess):
        with mock.patch.object(dsh_version.asyncio, "create_subprocess_exec",
                               new=mock.AsyncMock(return_value=process)) as spawn:
            result = await dsh_version.status(str(self.binary))
        return result, spawn

    def test_supported_versions_use_semver_prerelease_ordering(self):
        for version in ("0.3.0-rc.2", "0.3.0-rc.10", "0.3.0", "0.3.1", "0.4.0-alpha.1"):
            self.assertTrue(dsh_version.supported(version), version)
        for version in (None, "", "0.2.2-rc.1", "0.3.0-alpha.1", "0.3.0-rc.1", "0.2.9"):
            self.assertFalse(dsh_version.supported(version), version)

    def test_parse_version_accepts_a_v_prefix_and_surrounding_text(self):
        self.assertEqual(dsh_version.parse_version("dsh v0.3.0-rc.3\n"), "0.3.0-rc.3")
        self.assertEqual(dsh_version.parse_version("version 0.3.0 (abc)"), "0.3.0")
        self.assertIsNone(dsh_version.parse_version("no version here"))

    async def test_minimum_version_is_accepted(self):
        result, spawn = await self.status(FakeProcess(b"0.3.0-rc.2\n"))
        self.assertEqual(result.current, "0.3.0-rc.2")
        self.assertTrue(result.ok)
        self.assertIsNone(result.issue)
        command = spawn.await_args.args
        self.assertEqual(command[:2], (str(self.binary), "--version"))

    async def test_probe_prepends_the_binary_directory_and_preserves_the_environment(self):
        with mock.patch.dict(os.environ, {"PATH": "/service/bin", "PROBE_SENTINEL": "kept"}, clear=True):
            result, spawn = await self.status(FakeProcess())
        self.assertTrue(result.ok)
        env = spawn.await_args.kwargs["env"]
        binary_dir = os.path.dirname(os.path.abspath(str(self.binary)))
        self.assertEqual(env["PATH"], binary_dir + os.pathsep + "/service/bin")
        self.assertEqual(env["PROBE_SENTINEL"], "kept")
        self.assertIsNot(env, os.environ)

    @unittest.skipIf(os.name == "nt", "requires POSIX shebang execution")
    async def test_env_node_is_found_beside_dsh_when_path_has_no_node(self):
        bin_dir = self.tmp / "nvm" / "bin"
        bin_dir.mkdir(parents=True)
        node = bin_dir / "node"
        node.write_text("#!/bin/sh\nprintf '0.3.0-rc.2\\n'\n", encoding="utf-8")
        node.chmod(0o755)
        binary = bin_dir / "dsh"
        binary.write_text("#!/usr/bin/env node\n", encoding="utf-8")
        binary.chmod(0o755)
        path_without_node = self.tmp / "path-without-node"
        path_without_node.mkdir()

        with mock.patch.dict(os.environ, {"PATH": str(path_without_node)}, clear=True):
            result = await dsh_version.status(str(binary))

        self.assertTrue(result.ok)
        self.assertEqual(result.current, "0.3.0-rc.2")

    async def test_old_version_is_reported_with_both_versions(self):
        result, _spawn = await self.status(FakeProcess(b"0.2.2-rc.1\n"))
        self.assertFalse(result.ok)
        self.assertIn("0.2.2-rc.1", result.issue)
        self.assertIn(dsh_version.MINIMUM_VERSION, result.issue)
        self.assertIn("升级", result.issue)
        self.assertEqual(result.public()["minimum"], dsh_version.MINIMUM_VERSION)
        self.assertFalse(result.public()["supported"])

    async def test_probe_failure_or_unparseable_output_blocks_without_a_false_version(self):
        for process in (FakeProcess(b"", code=1), FakeProcess(b"not a version\n")):
            with self.subTest(process=(process.stdout, process.code)):
                result, _spawn = await self.status(process)
                self.assertFalse(result.ok)
                self.assertIsNone(result.current)
                self.assertIn(dsh_version.MINIMUM_VERSION, result.issue)
                self.assertIn("无法确认", result.issue)

    async def test_probe_timeout_blocks_and_kills_the_process(self):
        process = FakeProcess(hang=True)
        with mock.patch.object(dsh_version, "PROBE_TIMEOUT", 0.01):
            result, _spawn = await self.status(process)
        self.assertFalse(result.ok)
        self.assertIn("无法确认", result.issue)
        self.assertTrue(process.killed)

    async def test_result_is_cached_until_the_binary_changes(self):
        supported = FakeProcess(b"0.3.0-rc.2\n")
        with mock.patch.object(dsh_version.asyncio, "create_subprocess_exec",
                               new=mock.AsyncMock(return_value=supported)) as spawn:
            first = await dsh_version.status(str(self.binary))
            again = await dsh_version.status(str(self.binary))
            self.assertEqual(spawn.await_count, 1)
            self.assertEqual(first, again)
            stat = self.binary.stat()
            os.utime(self.binary, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
            spawn.return_value = FakeProcess(b"0.2.2-rc.1\n")
            refreshed = await dsh_version.status(str(self.binary))
            self.assertEqual(spawn.await_count, 2)
            self.assertFalse(refreshed.ok)

    async def test_unsupported_version_is_rechecked_after_the_failure_ttl(self):
        with mock.patch.object(dsh_version, "FAILURE_TTL", 0.0), \
             mock.patch.object(dsh_version.asyncio, "create_subprocess_exec",
                               new=mock.AsyncMock(return_value=FakeProcess(b"0.2.2-rc.1\n"))) as spawn:
            first = await dsh_version.status(str(self.binary))
            spawn.return_value = FakeProcess(b"0.3.0-rc.2\n")
            refreshed = await dsh_version.status(str(self.binary))
        self.assertFalse(first.ok)
        self.assertTrue(refreshed.ok)
        self.assertEqual(spawn.await_count, 2)

    async def test_missing_binary_path_is_not_a_supported_status(self):
        result = await dsh_version.status(str(self.tmp / "missing"))
        self.assertFalse(result.ok)
        self.assertIsNone(result.current)
        self.assertIn("无法确认", result.issue)

    async def test_no_binary_path_leaves_the_gate_to_installation_checks(self):
        self.assertIsNone(await dsh_version.status(None))
        self.assertIsNone(await dsh_version.issue(None))


if __name__ == "__main__":
    unittest.main()
