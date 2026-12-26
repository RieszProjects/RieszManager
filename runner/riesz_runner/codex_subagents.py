"""Native Codex children: index parent events and read the child's turns without resuming it."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .drivers.codex import CLIENT_INFO, CodexDriver
from .drivers.jsonrpc import JsonRpcPeer

ACTIVITY = "subAgentActivity"


def observe(record: dict, items: list[dict], active: set[str] | None = None) -> bool:
    """The same child has separate start, interaction and completion calls. Replays are not live."""
    agents = record.setdefault("codexAgents", {})
    previous = agents.copy()
    running = active.copy() if active is not None else None
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("blocks"), list):
            continue
        for block in item.get("blocks") or ():
            if not isinstance(block, dict) or block.get("type") != "tool" or block.get("name") != ACTIVITY:
                continue
            info = block.get("input") or {}
            if not isinstance(info, dict):
                continue
            aid = info.get("agentThreadId")
            if not isinstance(aid, str) or not aid or aid == record.get("id"):
                continue
            kind = info.get("kind")
            prev = agents.get(aid, {})
            if not prev and kind != "started":
                continue  # agents can also send messages to parents or peers
            try:
                stamp = datetime.fromisoformat(item["ts"].replace("Z", "+00:00")).timestamp()
            except (KeyError, AttributeError, ValueError):
                stamp = record.get("updatedAt", 0)
            path = str(info.get("agentPath") or "")
            agents[aid] = {
                "agentId": aid, "toolUseId": prev.get("toolUseId") or block.get("id"),
                "description": path.removeprefix("/root/") or prev.get("description") or aid,
                "model": info.get("model") or prev.get("model"),
                # A replay can assign today's timestamp to undated old items.
                "mtime": previous[aid]["mtime"] if active is None and aid in previous else stamp,
            }
            if active is not None:
                if kind in ("started", "interacted"):
                    active.add(aid)
                elif kind == "completed":
                    active.discard(aid)
    return previous != agents or running != active


def entries(record: dict, active: set[str]) -> list[dict]:
    return [{**entry, "agentType": "Codex", "harness": "codex", "background": True, "size": 0,
             "running": aid in active, "finished": aid not in active}
            for aid, entry in record.get("codexAgents", {}).items()]


async def read_child(peer: JsonRpcPeer, parent: str, child: str, cwd: str) -> tuple[list[dict], float, bool] | None:
    result = await peer.request("thread/read", {"threadId": child, "includeTurns": False}, timeout=30)
    thread = result["thread"]
    source = thread.get("source")
    subagent = source.get("subAgent") if isinstance(source, dict) else None
    spawn = subagent.get("thread_spawn") if isinstance(subagent, dict) else None
    parent_id = thread.get("parentThreadId") or (spawn or {}).get("parent_thread_id")
    if thread.get("id") != child or parent_id != parent:
        return None

    # A detached reader sees notLoaded even for a live thread. Only use it for offline parents.
    running = (thread.get("status") or {}).get("type") == "active"

    async def discard(*_: Any) -> None:
        pass

    reader = CodexDriver(cwd=cwd, session_id=child, model=thread.get("model"), sink=discard)
    reader.peer = peer
    await reader.load_history()
    return reader.items.items, thread.get("updatedAt") or 0, running


async def items(harnesses: Any, parent: str, child: str) -> tuple[list[dict], float, bool] | None:
    record = harnesses.records[parent]
    if child not in record.get("codexAgents", {}):
        return None
    driver = harnesses.drivers.get(parent)
    if driver and driver.alive and driver.peer:
        return await read_child(driver.peer, parent, child, driver.cwd)

    # No thread/start, resume, fork or turn/start. The workspace root remains available
    # even when the original project has moved.
    cwd = str(harnesses.cfg.workspace_root)
    env = await harnesses._env("codex", "")
    peer = JsonRpcPeer([harnesses.bin("codex"), "app-server"], cwd=cwd, env=env, version=False)
    await peer.start()
    try:
        await peer.request("initialize", {"clientInfo": CLIENT_INFO, "capabilities": None}, timeout=30)
        await peer.notify("initialized")
        return await read_child(peer, parent, child, cwd)
    finally:
        await peer.stop()
