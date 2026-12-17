"""Variables from the login shell reach harness processes, without overriding the runner's own (login_env.py)."""

from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from riesz_runner import login_env


class ParseTest(unittest.TestCase):
    def test_env0_and_what_is_added(self):
        raw = b"A=1\0MULTI=x\ny\0EMPTY=\0_=/usr/bin/env\0SHLVL=1\0BASH_FUNC_f%%=() { :; }\0PATH=/login\0"
        env = login_env.parse_env(raw)
        self.assertEqual(env["MULTI"], "x\ny")
        self.assertEqual(env["EMPTY"], "")
        added = login_env.missing_from(env, {"PATH": "/runner", "A": "own"})
        self.assertEqual(added, {"MULTI": "x\ny", "EMPTY": ""})      # the runner's PATH and A stay its own


class LoginShellTest(unittest.IsolatedAsyncioTestCase):
    async def test_reads_a_login_shell_and_rereads_after_a_change(self):
        with tempfile.TemporaryDirectory() as home:
            Path(home, ".profile").write_text('. "$HOME/.bashrc"\n')
            Path(home, ".bashrc").write_text("export RZ_LOGIN_PROBE=one\ncase $- in *i*) ;; *) return;; esac\nexport RZ_INTERACTIVE_ONLY=x\n")
            environ = {k: v for k, v in os.environ.items() if not k.startswith("RZ_")}
            environ["HOME"] = home
            with mock.patch.dict(os.environ, environ, clear=True):
                login_env._cache = None
                added = await login_env.additions()
                self.assertEqual(added.get("RZ_LOGIN_PROBE"), "one")
                self.assertNotIn("RZ_INTERACTIVE_ONLY", added)
                self.assertNotIn("PATH", added)

                Path(home, ".bashrc").write_text("export RZ_LOGIN_PROBE=two\n")
                os.utime(Path(home, ".bashrc"), (1, 1))                  # a different stamp, whatever the clock
                self.assertEqual((await login_env.additions()).get("RZ_LOGIN_PROBE"), "two")
            login_env._cache = None


if __name__ == "__main__":
    unittest.main()
