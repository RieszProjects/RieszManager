import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { settings } from "./settings";
import type { LiveInfo, Project, SessionState, SessionSummary } from "@/api/types";
import { excerptFor } from "./index";
import { collect, lifetime, type Agent } from "./people";
import { initial, watchRoster, type Roster } from "./roster";

const now = 1800000000;
const live: LiveInfo = { hosted: true, pid: 1, busy: true };
const project: Project = {
  id: "studio", name: "画室", path: "/work/studio", exists: true, isRoot: false, external: false, isGit: false,
  filesAllowed: true, mtime: null, sessionCount: 0, liveCount: 0, lastActivity: null,
};

function row(sessionId: string, extra: Partial<SessionSummary> = {}): SessionSummary {
  return {
    sessionId, title: "会话", customTitle: null, firstPrompt: null, lastPrompt: null, createdAt: null,
    updatedAt: null, promptCount: 1, model: "model", effort: "high", permissionMode: "plan", live: null,
    mtime: now, size: 0, cwd: "/work/studio", project: project.id, gitBranch: null, ...extra,
  };
}
function agent(agentId: string, extra: Partial<Agent> = {}): Agent {
  return {
    agentId, toolUseId: agentId, mtime: now, description: "任务", agentType: "", finished: true,
    background: false, ...extra,
  };
}

test("交接后按当前父会话归属，子会话保留自己的目录和权限，原生子代理按父会话区分", () => {
  const old = row("old", { handedOffTo: "a" });
  const a = row("a", { title: "画稿", subagents: 2 });
  const b = row("b", { subagents: 1, project: "ext:abc", cwd: "/outside" });
  const c = row("c", { subagentOf: "old", project: "other", cwd: "/work/other", permissionMode: "auto",
    harness: "codex", mtime: now - 5000 });
  const lists = new Map([
    ["a", [agent("same", { model: "mini" }), agent("rz-c", { sessionId: "c" })]],
    ["b", [agent("same")]],
  ]);
  const result = collect([project], "/work", { old, a, b, c }, { c: { ...live, waiting: true } }, lists, now);
  assert.equal(result.projects[1].path, "/outside");
  assert.deepEqual(result.people.map(p => [p.id, p.project, p.intern]), [
    ["a", "studio", false], ["a:same", "studio", true], ["b", "ext:abc", false],
    ["b:same", "ext:abc", true], ["c", "studio", true],
  ]);
  const [main, native, , , child] = result.people;
  assert.equal(main.title, "画稿");
  assert.equal(native.mentor, "a");
  assert.equal(child.mentor, "a");
  assert.equal(native.model, "mini");
  assert.deepEqual([native.harness, native.effort, native.cwd, native.access], ["", "", "", ""]);
  assert.equal(result.people[3].model, "");
  assert.equal(child.session, "c");
  assert.equal(child.agent, undefined);
  assert.equal(child.cwd, "/work/other");
  assert.equal(child.state, "waiting");
  assert.equal(child.harness, "Codex");
  assert.equal(child.access, "auto");
});

test("原生子代理只显示自己的参数，实时列表按工具调用或代理 ID 纠正缓存", () => {
  const a = row("a", { subagents: 4, runningChildren: [] });
  const lists = new Map([["a", [
    agent("native", { model: "", running: true }),
    agent("other", { toolUseId: "call", running: false, cwd: "/child", effort: "high", permissionMode: "child" }),
    agent("agy", { harness: "antigravity", toolUseId: null, running: false }),
    agent("managed", { sessionId: "child", running: true }),
  ]]]);
  const { people } = collect([project], "", { a }, { a: { ...live, agents: ["call", "agy"] } }, lists, now);
  assert.deepEqual(people.slice(1).map(p => [p.id, p.state]), [
    ["a:native", "idle"], ["a:other", "busy"], ["a:agy", "busy"], ["child", "idle"],
  ]);
  assert.equal(people[1].model, "");
  assert.equal(people[2].cwd, "/child");
  assert.equal(people[2].access, "child");
  assert.ok(people[2].effort);
  assert.equal(collect([project], "", { a }, {}, lists, now).people[1].state, "busy");
});

test("大项目只补查近期或运行中的未知子代理，30 分钟边界剔除已结束的子代理", () => {
  const sessions: Record<string, SessionSummary> = {};
  for (let i = 0; i < 10000; i++) {
    sessions[i] = row(String(i), { mtime: now - 3600, subagents: 8, subagentsActive: now - 3600 });
  }
  sessions.a = row("a", { subagents: 5, mtime: now - 3600, subagentsActive: now - 5 });
  sessions.b = row("b", { subagents: 1, runningChildren: ["c"] });
  sessions.c = row("c", { subagentOf: "b", mtime: now - 3600 });
  const lists = new Map([["a", [
    agent("active", { mtime: now - 3600 }), agent("old", { mtime: now - lifetime }),
    agent("new", { mtime: now - lifetime + 1 }), agent("running", { running: true, mtime: now - 3600 }),
  ]]]);
  const result = collect([project], "/work", sessions, { a: { ...live, agents: ["active", "running"] } }, lists, now);
  assert.deepEqual([...result.wanted.keys()], ["a"]);
  assert.equal(result.people.length, 10006);
  assert.deepEqual(result.people.filter(p => p.intern).map(p => [p.id, p.state]),
    [["a:active", "busy"], ["a:new", "idle"], ["a:running", "busy"], ["c", "busy"]]);
  assert.equal(result.expires, now + 1);
});

class Wire {
  static OPEN = 1;
  static current: Wire;
  sent: string[] = [];
  readyState = 0;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor() { Wire.current = this; }
  send(data: string) { this.sent.push(JSON.parse(data).op); }
  connect() {
    this.readyState = Wire.OPEN;
    this.onopen?.();
    assert.deepEqual(this.sent, ["sub_global"]);
    this.emit({ ev: "live", live: [] });
  }
  emit(event: unknown) { this.onmessage?.({ data: JSON.stringify(event) }); }
  close() { this.readyState = 3; this.onclose?.({ code: 1006 }); }
}

type Test = import("node:test").TestContext;

function browser(t: Test, get: (url: URL) => unknown) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: now * 1000 });
  const window = Object.assign(new EventTarget(), {
    location: new URL("https://example.test"), setTimeout, clearTimeout, setInterval, clearInterval,
  });
  const fake = {
    window, document: new EventTarget(), WebSocket: Wire,
    fetch: async (url: URL) => Response.json(await get(url)),
  };
  for (const [key, value] of Object.entries(fake)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return async (ms = 100) => {
    await setImmediate();
    t.mock.timers.tick(ms);
    await setImmediate();
  };
}

test("首次加载与推送并发，断线补回新增和删除，子代理到时自动离开，卸载后停止请求", async t => {
  let resolve!: (rows: SessionSummary[]) => void;
  const first = new Promise<SessionSummary[]>(done => { resolve = done; });
  let requests = 0;
  let snapshots = 0;
  const tick = browser(t, async url => {
    requests++;
    if (url.pathname === "/api/projects") return { projects: [project] };
    if (url.pathname === "/api/harnesses") return { harnesses: [] };
    if (url.pathname === "/api/sessions") {
      snapshots++;
      return { sessions: snapshots === 1 ? await first : [row("next", { subagents: 1 })] };
    }
    assert.equal(url.pathname, "/api/sessions/next/subagents");
    return { subagents: [agent("native", { mtime: now - lifetime + 2 })] };
  });
  const results: Roster[] = [initial];
  const stop = watchRoster(r => results.push(r));
  const last = () => results.at(-1)!;
  try {
    const ws = Wire.current;
    ws.connect();
    ws.emit({ ev: "sessions", sessions: [row("a", { title: "已改名" })], removed: ["gone"] });
    ws.emit({ ev: "session_live", sessionId: "a", live: { ...live, waiting: true } });
    resolve([row("a"), row("gone")]);
    await tick();
    assert.equal(last().online, true);
    assert.equal(last().loading, false);
    assert.deepEqual(last().people.map(p => [p.title, p.state]), [["已改名", "waiting"]]);
    ws.close();
    assert.equal(last().online, false);
    await tick(1000);
    assert.notEqual(Wire.current, ws);
    Wire.current.connect();
    await tick();
    assert.deepEqual(last().people.map(p => p.id), ["next", "next:native"]);
    await tick(800);
    assert.deepEqual(last().people.map(p => p.id), ["next"]);
    assert.equal(snapshots, 2);
  } finally {
    stop();
  }
  const count = requests;
  await tick(120000);
  assert.equal(requests, count);
});

test("名单刷新失败时用实时空列表结束忙碌，恢复原状态后清除失效错误", async t => {
  const active = { ...live, agents: ["call"] };
  let loads = 0;
  const tick = browser(t, url => {
    if (url.pathname === "/api/projects") return { projects: [project] };
    if (url.pathname === "/api/harnesses") return { harnesses: [] };
    if (url.pathname === "/api/sessions") return { sessions: [row("a", { subagents: 1, live: active })] };
    if (++loads > 1) throw Error();
    return { subagents: [agent("native", { toolUseId: "call", running: true })] };
  });
  const results: Roster[] = [];
  const stop = watchRoster(r => results.push(r));
  try {
    const ws = Wire.current;
    ws.connect();
    await tick();
    assert.equal(results.at(-1)?.people[1].state, "busy");
    ws.emit({ ev: "session_live", sessionId: "a", live: { ...live, agents: [] } });
    await tick();
    await tick();
    assert.ok(results.at(-1)?.error);
    assert.equal(results.at(-1)?.people[1].state, "idle");
    ws.emit({ ev: "session_live", sessionId: "a", live: active });
    await tick();
    assert.equal(results.at(-1)?.people[1].state, "busy");
    assert.equal(results.at(-1)?.error, "");
    assert.equal(loads, 2);
  } finally {
    stop();
  }
});

test("快问只读取目标的最新回复，排除思考、工具、用户输入和合成消息", async t => {
  const paths: string[] = [];
  browser(t, url => {
    paths.push(url.pathname);
    assert.equal(url.searchParams.get("limit"), "32");
    return { items: [
      { kind: "assistant", blocks: [{ type: "text", text: "旧" }] },
      { kind: "assistant", blocks: [{ type: "thinking", text: "隐去" }, { type: "text", text: "最新\n 回复" }] },
      { kind: "assistant", blocks: [{ type: "tool", text: "工具" }] },
      { kind: "assistant", synthetic: true, blocks: [{ type: "text", text: "合成" }] },
      { kind: "user", text: "输入" },
    ] };
  });
  const { people } = collect([project], "", { a: row("a", { subagents: 1 }), b: row("b", { subagentOf: "a" }) },
    { a: { ...live, agents: ["native"] } }, new Map([["a", [agent("native")]]]), now);
  assert.equal(paths.length, 0);
  for (const p of people) assert.equal(await excerptFor(p), "最新 回复");
  assert.deepEqual(paths, ["/api/sessions/a/items", "/api/sessions/a/subagents/native/items", "/api/sessions/b/items"]);
});

test("列表请求限制并发，失败只重试对应父会话，重复推送不重建名单", async t => {
  const sessions = Array.from({ length: 9 }, (_, i) => row(String(i), { subagents: 1 }));
  const seen: string[] = [];
  let retry = false;
  let proceed!: () => void;
  const hold = new Promise<void>(resolve => { proceed = resolve; });
  const tick = browser(t, async url => {
    if (url.pathname === "/api/projects") return { projects: [project] };
    if (url.pathname === "/api/sessions") return { sessions };
    if (url.pathname === "/api/harnesses") return { harnesses: [] };
    const id = url.pathname.split("/")[3];
    seen.push(id);
    await hold;
    if (id === "0" && !retry) throw Error();
    return { subagents: [agent("child")] };
  });
  const results: Roster[] = [];
  const stop = watchRoster(r => results.push(r));
  try {
    Wire.current.connect();
    await tick();
    assert.equal(seen.length, 4);
    proceed();
    await tick();
    await tick();
    await tick();
    assert.equal(seen.length, 9);
    assert.ok(results.at(-1)?.error);
    assert.equal(results.at(-1)?.people.length, 17);
    retry = true;
    await tick(10000);
    await tick();
    assert.equal(seen.length, 10);
    assert.equal(seen.at(-1), "0");
    assert.equal(results.at(-1)?.error, "");
    assert.equal(results.at(-1)?.people.length, 18);
    const previous = results.length;
    Wire.current.emit({ ev: "sessions", sessions, removed: [] });
    await tick();
    assert.equal(results.length, previous);
  } finally {
    stop();
  }
});

test("快问跳过连续的工具记录，按字符截取，不截断表情", async t => {
  const cursors: (string | null)[] = [];
  browser(t, url => {
    const before = url.searchParams.get("before");
    cursors.push(before);
    if (!before) return { hasMore: true, items: [{ kind: "output", seq: 52 }] };
    return { items: [{ kind: "assistant", blocks: [{ type: "text", text: "🐦".repeat(200) }] }] };
  });
  const { people } = collect([project], "", { a: row("a") }, {}, new Map(), now);
  assert.equal(await excerptFor(people[0]), "🐦".repeat(159) + "…");
  assert.deepEqual(cursors, [null, "52"]);
});

test("离线时先用 HTTP，失败后重试，恢复连接后用新快照纠正状态", async t => {
  let attempts = 0;
  const tick = browser(t, url => {
    if (url.pathname === "/api/projects") return { projects: [project] };
    if (url.pathname === "/api/harnesses") return { harnesses: [] };
    if (++attempts === 1) throw Error();
    return { sessions: [row("a", { live: attempts === 2 ? live : null })] };
  });
  const results: Roster[] = [];
  const stop = watchRoster(r => results.push(r));
  try {
    await tick(600);
    assert.ok(results.at(-1)?.error);
    assert.deepEqual(results.at(-1)?.people, []);
    await tick(5000);
    assert.equal(results.at(-1)?.online, false);
    assert.equal(results.at(-1)?.error, "");
    assert.equal(results.at(-1)?.people[0].state, "busy");
    Wire.current.connect();
    await tick();
    assert.equal(results.at(-1)?.online, true);
    assert.equal(results.at(-1)?.people[0].state, "idle");
  } finally {
    stop();
  }
});

test("握手期间的 HTTP 名单立即显示，随后补回订阅前的变化", async t => {
  let finish!: (rows: SessionSummary[]) => void;
  let requests = 0;
  const tick = browser(t, async url => {
    if (url.pathname === "/api/projects") return { projects: [project] };
    if (url.pathname === "/api/harnesses") return { harnesses: [] };
    requests++;
    return { sessions: await new Promise<SessionSummary[]>(resolve => { finish = resolve; }) };
  });
  const results: Roster[] = [];
  const stop = watchRoster(r => results.push(r));
  try {
    await tick(100);
    assert.equal(requests, 1);
    Wire.current.connect();
    finish([row("first")]);
    await tick(0);
    assert.equal(results.at(-1)?.people[0].id, "first");
    assert.equal(requests, 2);
    finish([row("updated")]);
    await tick(0);
    assert.equal(results.at(-1)?.people[0].id, "updated");
  } finally {
    stop();
  }
});

test("按会话详情、工具和模型目录解析权限与推理强度，尊重显式默认和不可调模式", () => {
  const session = row("employee", { permissionMode: null, effort: null });
  const state: SessionState = {
    hosted: true, alive: true, busy: false, queue: [], permissions: [], partial: null,
    model: "m1", permissionMode: "default",
  };
  const catalog = {
    models: [{ value: "alias", resolvedModel: "m1", displayName: "模型一", defaultEffort: "medium" }],
    defaults: null, routes: [],
  };
  const facts = (patch: Partial<SessionState>) => settings({ session, state: { ...state, ...patch } }, catalog, [], "plan");
  const employee = facts({});
  assert.equal(employee.access, "逐项确认");
  assert.equal(employee.model, "模型一");
  assert.equal(employee.effort, "中");
  assert.equal(facts({ effort: "default" }).effort, "默认");
  assert.equal(facts({ effort: "xhigh" }).effort, "很高");
  assert.equal(facts({ permissionMode: null }).access, "计划模式");
  assert.equal(facts({ harness: "codex", permissionMode: null, modes: [{ id: "go", name: "允许" }] }).access, "允许");
  assert.equal(settings({ session, state }, { ...catalog, models: [] }, []).effort, "");
  assert.equal(settings({ session, state }, { ...catalog, models: [
    { ...catalog.models[0], managed: true },
  ] }, []).effort, "不适用");
});
