import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import { socket } from "@/api/socket";
import type { ServerEvent, SessionSummary } from "@/api/types";
import { AgentLists, applyDelta, campusPeople, selectProject, subscribeCampus, type Project } from "../src/feed";

const now = 100_000;
const busy = { hosted: true, busy: true, pid: 1 };
const projects = ["a", "b", "c"].map((id, i): Project => ({
  id,
  name: id,
  path: "/",
  exists: true,
  external: false,
  isRoot: false,
  isGit: false,
  filesAllowed: false,
  mtime: 0,
  sessionCount: 0,
  lastActivity: now - i,
  liveCount: 0,
}));
function row(sessionId: string, fields: Partial<SessionSummary> = {}): SessionSummary {
  return {
    sessionId,
    project: "a",
    mtime: 1,
    size: 0,
    live: null,
    title: null,
    customTitle: null,
    cwd: null,
    gitBranch: null,
    firstPrompt: null,
    lastPrompt: null,
    createdAt: null,
    updatedAt: null,
    promptCount: 1,
    model: null,
    permissionMode: null,
    ...fields,
  };
}
const sessions = (...rows: SessionSummary[]) => new Map(rows.map((s) => [s.sessionId, s]));

test("取活跃项目，跨目录和嵌套子会话归母项目，交接和重复条目只显示一次", () => {
  const all = sessions(
    row("old", { project: "b", handedOffTo: "mother" }),
    row("mother", { project: "b", handoffFrom: "old", runningChildren: ["child"] }),
    row("child", { subagentOf: "old", live: { ...busy, busy: false, waiting: true }, harness: "codex" }),
    row("grandchild", { subagentOf: "child", mtime: now - 1 }),
    row("loop", { subagentOf: "loop" }),
    row("expired", { subagentOf: "mother" }),
    row("other"),
  );
  const view = selectProject(projects, all, null);
  assert.deepEqual(
    view.projects.map((p) => p.id),
    ["b", "a", "c"],
  );
  assert.equal(view.projects[0]?.waiting, true);
  const people = campusPeople(
    view,
    new Map([["mother", [{ sessionId: "child", agentId: "rz-child", mtime: 2, description: "检查" }]]]),
    now,
  );
  assert.deepEqual(
    people.map((p) => p.id),
    ["mother", "grandchild", "child"],
  );
  assert.equal(people[0]?.busy, false);
  assert.equal(people[1]?.parentId, "child");
  assert.deepEqual(people[2], {
    id: "child",
    sessionId: "child",
    parentId: "mother",
    title: "检查",
    harness: "codex",
    model: null,
    permissionMode: null,
    cwd: null,
    api: undefined,
    effort: undefined,
    handoffFrom: undefined,
    intern: true,
    waiting: true,
    busy: true,
    mtime: 2,
  });
  assert.deepEqual(
    campusPeople(selectProject(projects, all, "a"), new Map(), now).map((p) => p.id),
    ["other"],
  );
});

test("原生子代理按母会话区分，运行中的保留，闲置满半小时离开", () => {
  const view = selectProject(
    projects,
    sessions(
      row("one", { live: { ...busy, agents: ["tool"] } }),
      row("two", { harness: "codex", subagentsActive: now }),
    ),
    "a",
  );
  const active = { agentId: "x", toolUseId: "tool", mtime: 0 };
  const lists = new Map([
    ["one", [active, active, { agentId: "gone", mtime: now - 1800 }]],
    [
      "two",
      [
        { agentId: "x", running: false, mtime: now - 1799 },
        { agentId: "y", running: true, mtime: 0 },
        { agentId: "rz-only", sessionId: "only", running: true, mtime: 0 },
      ],
    ],
  ]);
  const people = campusPeople(view, lists, now);
  assert.equal(new Set(people.map((p) => p.id)).size, 6);
  assert.equal(people.find((p) => p.id === "two")?.busy, false);
  const native = people.find((p) => p.toolUseId === "tool");
  assert.equal(native?.sessionId, "one");
  assert.equal(native?.agentId, "x");
  assert.equal(native?.busy, true);
  assert.equal(people.find((p) => p.id === "only")?.agentId, undefined);
  assert.equal(campusPeople(view, lists, now + 1).length, 5);
});

test("进程列表不覆盖托管权限，外部会话结束后清除状态", () => {
  const rows = sessions(row("host"), row("external"));
  applyDelta(rows, { ev: "session_live", sessionId: "host", live: { ...busy, waiting: true } });
  applyDelta(rows, {
    ev: "live",
    live: [
      {
        sessionId: "external",
        status: "busy",
        hosted: false,
        pid: 8,
        cwd: null,
        name: null,
        kind: null,
        entrypoint: null,
      },
    ],
  });
  assert.equal(rows.get("external")?.live?.busy, true);
  applyDelta(rows, { ev: "live", live: [] });
  assert.equal(rows.get("host")?.live?.waiting, true);
  assert.equal(rows.get("external")?.live, null);
});

function mockApi(t: TestContext) {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { origin: "http://localhost" } },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  const calls: { path: string; finish: (payload: unknown) => void }[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    (url: URL) =>
      new Promise<Response>((resolve) => {
        calls.push({ path: url.pathname, finish: (data) => resolve(Response.json(data)) });
      }),
  );
  return calls;
}

test("重连回补保留快照期间的新事件，过期请求不会覆盖新快照", async (t) => {
  const calls = mockApi(t);
  let event!: (e: ServerEvent) => void;
  let state!: (s: "open" | "closed") => void;
  t.mock.method(socket, "onEvent", (fn: typeof event) => {
    event = fn;
    return () => {};
  });
  t.mock.method(socket, "onState", (fn: typeof state) => {
    state = fn;
    return () => {};
  });
  for (const method of ["start", "stop", "subscribeGlobal"] as const) t.mock.method(socket, method, () => {});
  let latest!: Parameters<Parameters<typeof subscribeCampus>[0]>[0];
  t.after(
    subscribeCampus((data) => {
      latest = data;
    }),
  );
  state("open");
  event({ ev: "live", live: [] });
  await sleep(10);
  state("closed");
  state("open");
  event({ ev: "live", live: [] });
  await sleep(10);
  event({ ev: "sessions", sessions: [row("new")], removed: ["gone"] });
  event({ ev: "session_live", sessionId: "new", live: busy });
  calls[2]!.finish({ projects });
  calls[3]!.finish({ sessions: [row("gone"), row("kept")] });
  await setImmediate();
  calls[0]!.finish({ projects: [] });
  calls[1]!.finish({ sessions: [row("stale")] });
  await setImmediate();
  assert.deepEqual([...latest.sessions.keys()], ["kept", "new"]);
  assert.equal(latest.sessions.get("new")?.live?.busy, true);
  assert.equal(latest.online, true);
  assert.equal(latest.loading, false);
});

test("大项目跳过历史记录，合并重复更新，限制并发，切换项目后丢弃迟到结果", async (t) => {
  const calls = mockApi(t);
  let published = 0;
  const queue = new AgentLists(() => published++);
  t.after(() => queue.stop());
  const many = Array.from({ length: 2000 }, (_, i) => row(String(i), { subagents: 1, mtime: i < 1990 ? 1 : now }));
  const view = selectProject(projects, sessions(...many), "a");
  assert.equal(campusPeople(view, new Map(), now).length, 2000);
  for (let i = 0; i < 20; i++) queue.sync(view, now, 1);
  await sleep(550);
  assert.deepEqual(
    calls.map((c) => c.path),
    [1990, 1991, 1992, 1993].map((n) => `/api/sessions/${n}/subagents`),
  );
  queue.stop();
  for (const call of calls) call.finish({ subagents: [] });
  await setImmediate();
  assert.equal(published, 0);
});

test("母会话的最新运行列表可以清除过期的忙碌标记", () => {
  const view = selectProject(
    projects,
    sessions(
      row("root", { live: { ...busy, agents: [] }, runningChildren: [] }),
      row("child", { subagentOf: "root", mtime: now }),
    ),
    "a",
  );
  const people = campusPeople(
    view,
    new Map([
      [
        "root",
        [
          { sessionId: "child", agentId: "rz-child", running: true, mtime: now },
          { agentId: "native", toolUseId: "call", running: true, mtime: now },
        ],
      ],
    ]),
    now,
  );
  assert.equal(people.length, 3);
  assert.deepEqual(
    people.filter((p) => p.busy).map((p) => p.id),
    ["root"],
  );
});

test("列表请求失败后保留主会话，重试成功后清除错误", async (t) => {
  const calls = mockApi(t);
  const errors: string[] = [];
  const queue = new AgentLists((_, error) => errors.push(error));
  t.after(() => queue.stop());
  const stamp = Date.now() / 1000;
  const view = selectProject(projects, sessions(row("host", { subagents: 1, mtime: stamp })), "a");
  queue.sync(view, stamp, 1);
  calls[0]!.finish(null);
  await setImmediate();
  assert.ok(errors[0]);
  assert.equal(campusPeople(view, new Map(), stamp)[0]?.id, "host");
  queue.sync(view, stamp + 35, 1);
  await sleep(120);
  calls[1]!.finish({ subagents: [] });
  await setImmediate();
  assert.equal(errors[1], "");
});
