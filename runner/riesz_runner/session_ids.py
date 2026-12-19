"""Identifier shapes accepted by session-scoped runner APIs.

Riesz-managed sessions use UUIDs. MiniMax Code's official ACP `session/new`
returns a native `mvs_` plus 32 lowercase hex digits and uses that id for
every later request, so a mcode session must not be forced into a UUID shape.
"""

from __future__ import annotations

import re

UUID_PATTERN = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
MCODE_SESSION_PATTERN = r"mvs_[0-9a-f]{32}"
SESSION_ID_PATTERN = rf"(?:{UUID_PATTERN}|{MCODE_SESSION_PATTERN})"

UUID_RE = re.compile(rf"^{UUID_PATTERN}$")
SESSION_ID_RE = re.compile(rf"^{SESSION_ID_PATTERN}$")
