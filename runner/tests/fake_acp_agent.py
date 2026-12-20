#!/usr/bin/env python3
"""A scripted ACP agent for testing drivers/acp.py (run as `fake_acp_agent.py --acp --skip-trust`).

session/prompt text decides what happens: "edit" asks permission for an edit and reports the diff;
"wait" streams a little, then waits for session/cancel; anything else is answered with "echo: <text>".
"""

import json
import os
import sys
import threading

# FAKE_ACP_AUTH=signed-in: session/new needs `authenticate` first, which succeeds;
# FAKE_ACP_AUTH=signed-out: it needs it and `authenticate` fails (no cached sign-in).
AUTH = os.environ.get("FAKE_ACP_AUTH")
# FAKE_ACP_RECORD=<file>: session/new and session/load parameters are appended to it, one JSON per line.
RECORD = os.environ.get("FAKE_ACP_RECORD")
authenticated = [AUTH is None]

lock = threading.Lock()
pending = {}
next_id = [5000]
cancelled = threading.Event()
mode = ["default"]
active_steer = [None]

# FAKE_ACP_MODES=mcode: mcode's ACP control state (configOptions), with its
# permission mode separate from the default/plan interaction mode.
MCODE = os.environ.get("FAKE_ACP_MODES") == "mcode"
MCODE_PERMISSION = ["default"]
MCODE_CURRENT = ["minimax/MiniMax-M2.5"]
MCODE_EFFORT = ["high"]
MCODE_MODELS = {
    "minimax/MiniMax-M2.5": ("MiniMax M2.5", "MiniMax coding model", ["low", "high"], "high", 200000),
    "minimax/MiniMax-M3": ("MiniMax M3", "MiniMax model without thinking control", [], None, 1000000),
}
# FAKE_ACP_MCODE_DEFAULT=1: the literal default effort shape returned by current mcode.
if os.environ.get("FAKE_ACP_MCODE_DEFAULT") == "1":
    MCODE_EFFORT = ["default"]
    MCODE_MODELS["minimax/MiniMax-M2.5"] = (
        "MiniMax M2.5", "MiniMax coding model", ["low", "medium", "high", "xhigh", "max", "default"], "default", 200000,
    )


def mcode_model_options():
    out = []
    for model_id, (name, description, efforts, default, context) in MCODE_MODELS.items():
        meta = {"providerId": "minimax", "modelId": model_id.split("/", 1)[1], "contextLimit": context}
        if efforts:
            meta["thinking"] = {"effortOptions": efforts, "defaultEffort": default}
        out.append({"modelId": model_id, "name": name, "description": description,
                    "_meta": {"minimax-code/model": meta}})
    return out


def mcode_config_options():
    out = [{
        "type": "select", "id": "permissionMode", "name": "Permission mode", "category": "_permission",
        "currentValue": MCODE_PERMISSION[0],
        "options": [{"value": "default", "name": "Ask"}, {"value": "auto", "name": "Auto"},
                    {"value": "bypassPermissions", "name": "Full access"}],
        "_meta": {"minimax-code/scope": "process"},
    }]
    models = mcode_model_options()
    out.append({
        "type": "select", "id": "model", "name": "Model", "category": "model",
        "currentValue": MCODE_CURRENT[0],
        "options": [{"value": m["modelId"], "name": m["name"], "description": m["description"], "_meta": m["_meta"]}
                    for m in models],
    })
    efforts = MCODE_MODELS[MCODE_CURRENT[0]][2]
    if efforts:
        if MCODE_EFFORT[0] not in efforts:
            MCODE_EFFORT[0] = MCODE_MODELS[MCODE_CURRENT[0]][3]
        out.append({
            "type": "select", "id": "thinkingEffort", "name": "Thinking effort", "category": "thought_level",
            "currentValue": MCODE_EFFORT[0], "options": [{"value": e, "name": e.title()} for e in efforts],
        })
    else:
        MCODE_EFFORT[0] = None
    return out


def mcode_session_state():
    return {
        "modes": {"currentModeId": mode[0], "availableModes": [
            {"id": "default", "name": "Default"}, {"id": "plan", "name": "Plan"}]},
        "models": {"currentModelId": MCODE_CURRENT[0], "availableModels": mcode_model_options()},
        "configOptions": mcode_config_options(),
    }


def mcode_set_model(model_id):
    if model_id not in MCODE_MODELS:
        return False
    MCODE_CURRENT[0] = model_id
    return True


def send(msg):
    with lock:
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", **msg}) + "\n")
        sys.stdout.flush()


def update(sid, u):
    send({"method": "session/update", "params": {"sessionId": sid, "update": u}})


def ask(params, method="session/request_permission"):
    next_id[0] += 1
    ev = threading.Event()
    pending[next_id[0]] = [ev, None]
    send({"id": next_id[0], "method": method, "params": params})
    ev.wait()
    return pending.pop(next_id[0])[1]


def prompt(rid, p):
    sid = p["sessionId"]
    text = "".join(b.get("text", "") for b in p["prompt"] if b.get("type") == "text")
    images = sum(1 for b in p["prompt"] if b.get("type") == "image")
    steer_reply = None
    with lock:
        cur = active_steer[0]
        if cur is not None:
            if text == "steer_perm_race":
                # Simulate agy rejecting a steer that raced with a permission/question prompt.
                steer_reply = {"id": rid, "error": {"code": -32603, "message": "Can't add this prompt to session: the running prompt is waiting for a permission or question answer"}}
            else:
                prev_rid = cur["rid"]
                cur["rid"] = rid
                cur["steers"].append(text)
                steer_reply = {"id": prev_rid, "result": {"stopReason": "end_turn"}}
    if steer_reply is not None:
        send(steer_reply)
        return
    if text == "steer_work":
        state = {"rid": rid, "steers": []}
        with lock:
            active_steer[0] = state
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "st1", "title": "sleep 1", "kind": "execute", "status": "in_progress"})
        cancelled.wait(0.5)
        with lock:
            active_steer[0] = None
            final_rid = state["rid"]
            steers = list(state["steers"])
        if cancelled.is_set():
            cancelled.clear()
            send({"id": final_rid, "result": {"stopReason": "cancelled"}})
            return
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "st1", "status": "completed",
                     "content": [{"type": "content", "content": {"type": "text", "text": "step1 ok"}}]})
        reply = "steered: " + " | ".join(steers) if steers else "unsteered done"
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": reply}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1300, "size": 1000000})
        send({"id": final_rid, "result": {"stopReason": "end_turn"}})
        return
    update(sid, {"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": "thinking…"}})
    if text == "edit":
        call = {"toolCallId": "t1", "title": "WriteFile notes.txt", "kind": "edit", "status": "pending",
                "content": [{"type": "diff", "path": "/w/notes.txt", "oldText": "a\n", "newText": "b\n"}],
                "locations": [{"path": "/w/notes.txt"}]}
        update(sid, {"sessionUpdate": "tool_call", **call})
        answer = ask({"sessionId": sid, "toolCall": call, "options": [
            {"optionId": "proceed_always", "name": "Allow for this session", "kind": "allow_always"},
            {"optionId": "proceed_once", "name": "Allow", "kind": "allow_once"},
            {"optionId": "cancel", "name": "Reject", "kind": "reject_once"}]})
        outcome = answer["outcome"]
        chosen = outcome.get("optionId", outcome["outcome"])
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t1",
                     "status": "completed" if chosen.startswith("proceed") else "failed",
                     "content": [{"type": "content", "content": {"type": "text", "text": f"chose {chosen}"}}]})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"done {chosen}"}})
    elif text == "perm_separate_id":
        # Some ACP agents use an ephemeral permission ID (e.g. perm_<hex>) in
        # session/request_permission and a separate toolCallId for the actual tool_call.
        perm_call = {"toolCallId": "perm_deadbeef", "title": "Bash echo hi", "kind": "execute",
                     "rawInput": {"command": "echo hi"}}
        answer = ask({"sessionId": sid, "toolCall": perm_call, "options": [
            {"optionId": "proceed_once", "name": "Allow", "kind": "allow_once"},
            {"optionId": "cancel", "name": "Reject", "kind": "reject_once"}]})
        outcome = answer["outcome"]
        chosen = outcome.get("optionId", outcome["outcome"])
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "real_call_1", "title": "echo hi",
                     "kind": "execute", "status": "in_progress", "rawInput": {"command": "echo hi"}})
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "real_call_1",
                     "status": "completed" if chosen.startswith("proceed") else "failed",
                     "content": [{"type": "content", "content": {"type": "text", "text": "hi"}}]})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"separate {chosen}"}})
    elif text == "perm_before_update":
        # Agent sends rich tool details only in request_permission, then completes the same ID via tool_call_update.
        perm_call = {"toolCallId": "t_later", "title": "WriteFile later.txt", "kind": "edit",
                     "content": [{"type": "diff", "path": "/w/later.txt", "oldText": "old\n", "newText": "new\n"}],
                     "locations": [{"path": "/w/later.txt"}]}
        answer = ask({"sessionId": sid, "toolCall": perm_call, "options": [
            {"optionId": "proceed_once", "name": "Allow", "kind": "allow_once"},
            {"optionId": "cancel", "name": "Reject", "kind": "reject_once"}]})
        outcome = answer["outcome"]
        chosen = outcome.get("optionId", outcome["outcome"])
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t_later",
                     "status": "completed" if chosen.startswith("proceed") else "failed",
                     "content": [{"type": "content", "content": {"type": "text", "text": "saved"}}]})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"later {chosen}"}})
    elif text == "question":
        call = {"toolCallId": "tq1", "name": "ask_question", "title": "Run ask_question", "kind": "other", "status": "in_progress",
                "args": {"questions": [
                    {"question": "Pick color", "is_multi_select": False, "options": ["Red, warm", "Blue"]},
                    {"question": "Pick drinks", "is_multi_select": True, "options": ["Tea", "Coffee"]},
                ]}}
        update(sid, {"sessionUpdate": "tool_call", **call})
        ans = ask({
            "sessionId": sid, "toolCallId": "tq1", "mode": "form", "message": "The agent has 2 questions.",
            "requestedSchema": {"type": "object", "properties": {
                "q1": {"type": "string", "title": "Pick color",
                       "oneOf": [{"const": "1", "title": "Red, warm"}, {"const": "2", "title": "Blue"}]},
                "q1_other": {"type": "string", "title": "Other"},
                "q2": {"type": "array", "title": "Pick drinks",
                       "items": {"anyOf": [{"const": "1", "title": "Tea"}, {"const": "2", "title": "Coffee"}]}},
                "q2_other": {"type": "string", "title": "Other"},
            }},
        }, method="elicitation/create")
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "tq1", "status": "completed"})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"answers: {json.dumps(ans, sort_keys=True)}"}})
    elif text == "bg":
        # Like Antigravity: a long command goes on after the turn has ended, then reports.
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "t3", "title": "make paper", "kind": "execute", "status": "in_progress"})
        send({"id": rid, "result": {"stopReason": "end_turn"}})

        def later():
            cancelled.wait(0.6)
            update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t3", "status": "completed",
                         "content": [{"type": "content", "content": {"type": "text", "text": "built"}}]})
            update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "paper built"}})
        threading.Thread(target=later, daemon=True).start()
        return
    elif text == "timer":
        # Like Antigravity's schedule tool: it sets its own timer, ends the turn, then wakes up and works.
        # (The call stays in progress until the timer fires, as Antigravity's does.)
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "t4", "title": "Run schedule", "kind": "other", "status": "in_progress",
                     "rawInput": {"DurationSeconds": 1, "Prompt": "check again"}})
        send({"id": rid, "result": {"stopReason": "end_turn"}})

        def wake():
            cancelled.wait(1.0)
            update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t4", "status": "completed"})
            update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "checked again"}})
        threading.Thread(target=wake, daemon=True).start()
        return
    elif text == "timer_ask":
        # Autonomous wake-up that requests user permission mid-turn.
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "t5", "title": "Run schedule", "kind": "other", "status": "in_progress",
                     "rawInput": {"DurationSeconds": 1, "Prompt": "check and edit"}})
        send({"id": rid, "result": {"stopReason": "end_turn"}})

        def wake_and_ask():
            cancelled.wait(0.2)
            update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t5", "status": "completed"})
            call = {"toolCallId": "t6", "title": "WriteFile auto.txt", "kind": "edit", "status": "pending",
                    "content": [{"type": "diff", "path": "/w/auto.txt", "oldText": "x\n", "newText": "y\n"}],
                    "locations": [{"path": "/w/auto.txt"}]}
            update(sid, {"sessionUpdate": "tool_call", **call})
            answer = ask({"sessionId": sid, "toolCall": call, "options": [
                {"optionId": "proceed_once", "name": "Allow", "kind": "allow_once"},
                {"optionId": "cancel", "name": "Reject", "kind": "reject_once"}]})
            outcome = answer["outcome"]
            chosen = outcome.get("optionId", outcome["outcome"])
            update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "t6",
                         "status": "completed" if chosen.startswith("proceed") else "failed"})
            update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"autonomous {chosen}"}})
        threading.Thread(target=wake_and_ask, daemon=True).start()
        return
    elif text == "held_timer":
        # Real `agy acp` behavior: keeps `session/prompt` RPC open until the background timer fires,
        # while still accepting and answering concurrent follow-up `session/prompt` requests immediately.
        update(sid, {"sessionUpdate": "usage_update", "used": 1000, "size": 1000000})
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "ht1", "title": "Run schedule", "kind": "other",
                     "status": "in_progress", "rawInput": {"DurationSeconds": 60, "Prompt": "ping"}})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "timer armed"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1100, "size": 1000000})
        cancelled.wait(1.0)
        if cancelled.is_set():
            cancelled.clear()
            update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "ht1", "status": "completed"})
            send({"id": rid, "result": {"stopReason": "cancelled"}})
            return
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "ht1", "status": "completed"})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "timer fired"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1200, "size": 1000000})
        send({"id": rid, "result": {"stopReason": "end_turn"}})
        return
    elif text == "held_bg_long_think":
        # Background command finishes and triggers a reactive wake-up whose tool-call generation stays silent
        # longer than `autonomous_quiet` while `session/prompt` stays open.
        update(sid, {"sessionUpdate": "usage_update", "used": 1000, "size": 1000000})
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "hb1", "title": "dotnet build", "kind": "execute",
                     "status": "in_progress"})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "bg started"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1100, "size": 1000000})
        cancelled.wait(0.4)
        if cancelled.is_set():
            cancelled.clear()
            send({"id": rid, "result": {"stopReason": "cancelled"}})
            return
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "hb1", "status": "completed"})
        update(sid, {"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": "planning large edit"}})
        cancelled.wait(0.7)
        if cancelled.is_set():
            cancelled.clear()
            send({"id": rid, "result": {"stopReason": "cancelled"}})
            return
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "large edit done"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1500, "size": 1000000})
        send({"id": rid, "result": {"stopReason": "end_turn"}})
        return
    elif text == "held_cron":
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "hc1", "title": "Run schedule", "kind": "other",
                     "status": "in_progress", "rawInput": {"CronExpression": "*/30 * * * *", "Prompt": "poll"}})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "cron armed"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1100, "size": 1000000})
        cancelled.wait(30)
        cancelled.clear()
        send({"id": rid, "result": {"stopReason": "cancelled"}})
        return
    elif text == "fg_text_then_tool":
        # Foreground tool call preceded by text + usage_update: tool_call arrives right after usage_update
        # and runs for 0.6s; driver must stay busy until the foreground tool completes.
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "running fg..."}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1050, "size": 1000000})
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "fg1", "title": "sleep 1", "kind": "execute", "status": "in_progress"})
        cancelled.wait(0.6)
        update(sid, {"sessionUpdate": "tool_call_update", "toolCallId": "fg1", "status": "completed",
                     "content": [{"type": "content", "content": {"type": "text", "text": "fg ok"}}]})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": " fg done"}})
        update(sid, {"sessionUpdate": "usage_update", "used": 1200, "size": 1000000})
        send({"id": rid, "result": {"stopReason": "end_turn"}})
        return
    elif text == "wait":
        update(sid, {"sessionUpdate": "tool_call", "toolCallId": "t2", "title": "sleep 60", "kind": "execute", "status": "in_progress"})
        cancelled.wait(30)
        cancelled.clear()
        send({"id": rid, "result": {"stopReason": "cancelled"}})
        return
    else:
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "echo: "}})
        state_text = mode[0]
        if MCODE:
            state_text = f"{mode[0]}, permission={MCODE_PERMISSION[0]}, model={MCODE_CURRENT[0]}, effort={MCODE_EFFORT[0]}"
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"{text} [{images} images, {state_text}]"}})
    update(sid, {"sessionUpdate": "usage_update", "used": 1200, "size": 1000000})
    send({"id": rid, "result": {"stopReason": "end_turn"}})


# FAKE_ACP_MODES=agy: Antigravity's modes (none approves everything) instead of default and yolo.
MODES = ([{"id": "default", "name": "Default"}, {"id": "accept-edits", "name": "Accept edits"}, {"id": "plan", "name": "Plan"}]
         if os.environ.get("FAKE_ACP_MODES") == "agy" else [{"id": "default", "name": "Default"}, {"id": "yolo", "name": "YOLO"}])
SESSION = {"modes": {"currentModeId": "default", "availableModes": MODES},
           "models": {"currentModelId": "gemini-pro", "availableModels": [{"modelId": "gemini-pro", "name": "Gemini Pro"},
                                                                          {"modelId": "gemini-flash", "name": "Gemini Flash"}]}}

for line in sys.stdin:
    msg = json.loads(line)
    if "method" not in msg:
        slot = pending.get(msg["id"])
        if slot:
            slot[1] = msg.get("result")
            slot[0].set()
        continue
    method, rid, p = msg["method"], msg.get("id"), msg.get("params") or {}
    if RECORD and method in ("session/new", "session/load"):
        with open(RECORD, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"method": method, "params": p}) + "\n")
    if method == "initialize":
        send({"id": rid, "result": {"protocolVersion": 1, "agentCapabilities": {"loadSession": True}, "authMethods": []}})
    elif method == "authenticate":
        if AUTH == "signed-in":
            authenticated[0] = True
            send({"id": rid, "result": {}})
        else:
            send({"id": rid, "error": {"code": -32000, "message": "browser sign-in needed"}})
    elif method == "session/new":
        if not authenticated[0]:
            send({"id": rid, "error": {"code": -32000, "message": "Authentication required"}})
            continue
        payload = mcode_session_state() if MCODE else SESSION
        # mcode's real session/new returns mvs_<32 hex>, not a UUID. Keep that
        # shape here so the session API is tested with the native identifier.
        session_id = ("mvs_11111111222243338444555555555555" if MCODE
                      else "11111111-2222-4333-8444-555555555555")
        send({"id": rid, "result": {"sessionId": session_id, **payload}})
    elif method == "session/load":
        sid = p["sessionId"]
        payload = mcode_session_state() if MCODE else SESSION
        if os.environ.get("FAKE_ACP_LATE_REPLAY"):
            # Like Antigravity: answer first, then send the history.
            send({"id": rid, "result": payload})

            def replay(sid=sid):
                cancelled.wait(0.2)
                update(sid, {"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": "earlier question"}})
                update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "earlier answer"}})
            threading.Thread(target=replay, daemon=True).start()
            continue
        update(sid, {"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": "earlier question"}})
        update(sid, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "earlier answer"}})
        send({"id": rid, "result": payload})
    elif method == "session/prompt":
        threading.Thread(target=prompt, args=(rid, p), daemon=True).start()
    elif method == "session/cancel":
        cancelled.set()
    elif method == "session/set_mode":
        mode[0] = p["modeId"]
        update(p["sessionId"], {"sessionUpdate": "current_mode_update", "currentModeId": p["modeId"]})
        send({"id": rid, "result": {}})
    elif method == "session/set_model":
        if MCODE:
            if not mcode_set_model(p.get("modelId")):
                send({"id": rid, "error": {"code": -32602, "message": "Unknown model"}})
                continue
            options = mcode_config_options()
            update(p["sessionId"], {"sessionUpdate": "config_option_update", "configOptions": options})
            send({"id": rid, "result": {"models": {"currentModelId": MCODE_CURRENT[0],
                                                   "availableModels": mcode_model_options()},
                                        "configOptions": options}})
        else:
            send({"id": rid, "result": {}})
    elif method == "session/set_config_option" and MCODE:
        config_id, value = p.get("configId"), p.get("value")
        if config_id == "permissionMode" and value in ("default", "auto", "bypassPermissions"):
            MCODE_PERMISSION[0] = value
        elif config_id == "model" and mcode_set_model(value):
            pass
        elif config_id == "thinkingEffort" and value in MCODE_MODELS[MCODE_CURRENT[0]][2]:
            MCODE_EFFORT[0] = value
        else:
            send({"id": rid, "error": {"code": -32602, "message": f"Unsupported Session configuration option: {config_id}"}})
            continue
        options = mcode_config_options()
        update(p["sessionId"], {"sessionUpdate": "config_option_update", "configOptions": options})
        send({"id": rid, "result": {"configOptions": options}})
    elif rid is not None:
        send({"id": rid, "error": {"code": -32601, "message": f"no {method}"}})
