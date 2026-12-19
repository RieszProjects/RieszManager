"""Session identifiers accepted in the browser-facing URL paths.

Claude Code's ids are UUIDs. MiniMax Code's ACP `session/new` returns a native
`mvs_` plus 32 lowercase hex digits, which every session-scoped proxy route
must accept along with the existing UUID form.
"""

from __future__ import annotations

import re

UUID_PATTERN = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
MCODE_SESSION_PATTERN = r"mvs_[0-9a-f]{32}"
SESSION_ID_PATTERN = rf"(?:{UUID_PATTERN}|{MCODE_SESSION_PATTERN})"

SESSION_ID_RE = re.compile(rf"^{SESSION_ID_PATTERN}$")
