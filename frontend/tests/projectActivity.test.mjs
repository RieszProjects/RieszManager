import test from "node:test";
import assert from "node:assert/strict";
import { projectActivity, runningAgentCount } from "../src/features/sessions/projectActivity.ts";

const idle = { hosted: true, busy: false, pid: 1, agents: [] };
const main = { sessionId: "main", project: "one", harness: "antigravity" };
const child = { sessionId: "child", subagentOf: "main", project: "other" };

function status(row, live, hidden = child) {
  const grouped = new Map([["one", [row]], ["other", [{ sessionId: "two" }]]]);
  const activity = projectActivity(grouped, { main: row, child: hidden }, live);
  assert.ok(!activity.has("other"));
  return activity.get("one");
}

test("a managed child with background work keeps a project busy regardless of parent process", () => {
  const row = { ...main, runningChildren: ["child"] };
  assert.ok(status(row, { main: idle, child: idle }).busy);
  assert.ok(status(row, { child: idle }).busy);
  assert.equal(idle.busy, false);
  assert.equal(runningAgentCount(row, idle), 1);
});

test("a live child in a separate worktree counts before the parent summary arrives", () => {
  const busy = { ...idle, busy: true };
  assert.ok(status(main, { child: busy }).busy);
  assert.equal(status(main, { child: busy }, { ...child, handedOffTo: "next" }), undefined);
  assert.equal(status(main, { child: idle }), undefined);
});

test("confirmation in a child or its parent takes priority over other activity", () => {
  const waiting = { ...idle, waiting: true };
  assert.ok(status(main, { main: { ...idle, busy: true }, child: waiting }).waiting);
  assert.ok(status(main, { main: waiting, child: { ...idle, busy: true } }).waiting);
});

test("native agents count even with no main turn; history and recent completions do not", () => {
  const row = { ...main, subagents: 789, subagentsActive: 0 };
  assert.ok(status(row, { main: { ...idle, agents: ["a"] } }).busy);
  assert.equal(status(row, { main: idle }).busy, false);
  assert.equal(status(row, {}), undefined);
  assert.equal(status({ ...row, harness: undefined, subagentsActive: 1700000000 }, { main: idle }).busy, false);
  assert.equal(status({ ...row, runningChildren: [], subagentsActive: 2 }, { main: idle }).busy, false);
});

test("a legacy non-Claude summary includes native agents in its count", () => {
  const row = { ...main, subagents: 789, subagentsActive: 2 };
  assert.equal(runningAgentCount(row, { ...idle, agents: ["native"] }), 2);
  assert.ok(status(row, { main: idle }).busy);
});
