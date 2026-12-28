import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import { socket } from "@/api/socket";
import type { Project as ApiProject, ServerEvent, SessionSummary } from "@/api/types";

export type Project = ApiProject & { busy?: boolean; waiting?: boolean };

export interface Person {
  id: string;
  title: string;
  harness: string;
  busy: boolean;
  waiting: boolean;
  intern: boolean;
  sessionId: string;
  parentId?: string;
  agentId?: string;
  toolUseId?: string;
  mtime: number;
  model?: string | null;
  effort?: string | null;
  cwd?: string | null;
  permissionMode?: string | null;
  api?: string | null;
  handoffFrom?: string | null;
}

interface Agent {
  sessionId?: string;
  agentId: string;
  toolUseId?: string | null;
  description?: string;
  agentType?: string;
  model?: string;
  cwd?: string;
  effort?: string;
  permissionMode?: string;
  harness?: string;
  running?: boolean;
  mtime: number;
}

const RECENT = 30 * 60;
const seconds = () => Date.now() / 1000;
type Sessions = Map<string, SessionSummary>;
type Lists = Map<string, Agent[]>;
type Delta = Extract<ServerEvent, { ev: "sessions" | "session_live" | "live" }>;

export function applyDelta(rows: Sessions, event: Delta) {
  if (event.ev === "sessions") {
    for (const s of event.sessions) rows.set(s.sessionId, { ...rows.get(s.sessionId), ...s });
    for (const id of event.removed) rows.delete(id);
  } else if (event.ev === "session_live") {
    const s = rows.get(event.sessionId);
    if (s) rows.set(s.sessionId, { ...s, live: event.live });
  } else {
    // The process list omits other harnesses and hosted permission state.
    const external = new Map(event.live.filter((p) => !p.hosted).map((p) => [p.sessionId, p]));
    for (const [id, s] of rows) {
      const p = external.get(id);
      if (s.live?.hosted || (!p && !s.live)) continue;
      const live = p
        ? {
            hosted: false,
            busy: p.status === "busy",
            status: p.status,
            pid: p.pid,
            agents: s.live?.pid === p.pid ? s.live.agents : undefined,
          }
        : null;
      rows.set(id, { ...s, live });
    }
  }
}

interface Directory {
  projects: ApiProject[];
  sessions: Sessions;
  loading: boolean;
  online: boolean;
  error: string;
  generation: number;
}

const initial: Directory = {
  projects: [],
  sessions: new Map(),
  online: false,
  loading: true,
  error: "",
  generation: 0,
};

export function subscribeCampus(publish: (data: Directory) => void) {
  let data = initial;
  let controller: AbortController | undefined;
  let replay: Delta[] = [];
  const pending: Delta[] = [];
  let batch: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const update = (patch: Partial<Directory>) => {
    data = { ...data, ...patch };
    publish(data);
  };
  function flush() {
    clearTimeout(batch);
    batch = undefined;
    if (!pending.length) return;
    const sessions = new Map(data.sessions);
    for (const event of pending.splice(0)) applyDelta(sessions, event);
    update({ sessions });
  }
  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    replay = [];
    try {
      const [p, s] = await Promise.all([
        api<{ projects: ApiProject[] }>("projects", { signal }),
        api<{ sessions: SessionSummary[] }>("sessions", { signal }),
      ]);
      if (request.signal.aborted) return;
      const sessions = new Map(s.sessions.map((row) => [row.sessionId, row]));
      // A socket update can overtake the HTTP snapshot, including a removal.
      for (const event of replay) applyDelta(sessions, event);
      pending.length = 0;
      update({ projects: p.projects, sessions, error: "", loading: false });
      schedule(data.online ? 60_000 : 15_000);
    } catch (err) {
      if (request.signal.aborted) return;
      request.abort();
      update({ error: err instanceof Error ? err.message : "加载项目失败", loading: false });
      schedule(10_000);
    } finally {
      if (controller === request) {
        controller = undefined;
        replay = [];
      }
    }
  }
  const offEvent = socket.onEvent((event) => {
    if (event.ev === "runner_unavailable") {
      update({ online: false, loading: false, error: "运行器未连接" });
    }
    if (event.ev !== "sessions" && event.ev !== "live" && event.ev !== "session_live") return;
    // A successful WS handshake can precede a runner failure. sub_global
    // confirms the upstream connection with its initial process list.
    if (!data.online && event.ev === "live") {
      update({ online: true, generation: data.generation + 1 });
      schedule(0);
    }
    if (controller) replay.push(event);
    pending.push(event);
    batch ??= setTimeout(flush, 80);
  });
  const offState = socket.onState((state) => {
    if (state === "closed" && data.online) {
      update({ online: false });
      schedule(5_000);
    }
  });
  // Let sub_global establish the stream first. HTTP still works if WS is blocked.
  schedule(700);
  socket.subscribeGlobal();
  socket.start();
  return () => {
    offEvent();
    offState();
    controller?.abort();
    clearTimeout(timer);
    clearTimeout(batch);
    socket.stop();
  };
}

function ownerOf(s: SessionSummary, sessions: Sessions) {
  if (!s.subagentOf) return { project: s.project, parentId: undefined };
  const seen = new Set<string>();
  let row: SessionSummary | undefined = s;
  let parentId: string | undefined;
  while (row && !seen.has(row.sessionId)) {
    seen.add(row.sessionId);
    if (row.handedOffTo) {
      if (row.sessionId === parentId) parentId = row.handedOffTo;
      row = sessions.get(row.handedOffTo);
    } else if (row.subagentOf) {
      row = sessions.get(row.subagentOf);
      if (!parentId) parentId = row?.sessionId;
    } else {
      return { project: row.project, parentId };
    }
  }
}

export function selectProject(projects: ApiProject[], sessions: Sessions, projectId: string | null) {
  const index = new Map(
    projects.map((p) => [
      p.id,
      {
        ...p,
        sessionCount: 0,
        liveCount: 0,
        busy: false,
        waiting: false,
      },
    ]),
  );
  const groups = new Map<string, { session: SessionSummary; parentId?: string }[]>();
  for (const s of sessions.values()) {
    if (s.handedOffTo) continue;
    const owner = ownerOf(s, sessions);
    const p = owner?.project && index.get(owner.project);
    if (!p) continue;
    const rows = groups.get(p.id) ?? [];
    rows.push({ session: s, parentId: owner.parentId });
    groups.set(p.id, rows);
    if (!owner.parentId) p.sessionCount++;
    if (s.live) p.liveCount++;
    p.waiting ||= !!s.live?.waiting;
    p.busy ||= !!(s.live?.busy || s.live?.agents?.length || s.runningChildren?.length || s.live?.waiting);
    if (s.mtime > (p.lastActivity ?? 0)) p.lastActivity = s.mtime;
  }
  const sorted = [...index.values()].sort(
    (a, b) => Number(b.busy) - Number(a.busy) || (b.lastActivity ?? 0) - (a.lastActivity ?? 0),
  );
  const id = projectId ?? sorted[0]?.id;
  return { id, projects: sorted, rows: id ? (groups.get(id) ?? []) : [] };
}

type View = ReturnType<typeof selectProject>;

export function campusPeople(view: View, lists: Lists, now: number): Person[] {
  const people = new Map<string, Person>();
  const managed = new Map<string, Agent>();
  const running = new Set(view.rows.flatMap(({ session }) => session.runningChildren ?? []));
  for (const { session: s } of view.rows) {
    const parentId = s.sessionId;
    const list = lists.get(parentId);
    if (!list?.length) continue;
    const live = new Set(s.live?.agents);
    for (const a of list) {
      if (a.sessionId) {
        const busy = s.runningChildren ? running.has(a.sessionId) : !!a.running;
        managed.set(a.sessionId, { ...a, running: busy });
        if (busy || a.mtime > now - RECENT) {
          people.set(a.sessionId, {
            id: a.sessionId,
            sessionId: a.sessionId,
            parentId,
            intern: true,
            model: a.model,
            cwd: a.cwd,
            effort: a.effort,
            permissionMode: a.permissionMode,
            title: a.description || a.agentType || "子代理",
            harness: a.harness || "claude",
            busy,
            waiting: false,
            mtime: a.mtime,
          });
        }
        continue;
      }
      const busy = s.live?.agents ? live.has(a.toolUseId || a.agentId) : !!a.running;
      if (!busy && a.mtime <= now - RECENT) continue;
      const id = `agent:${parentId}:${a.agentId}`;
      people.set(id, {
        id,
        parentId,
        sessionId: parentId,
        intern: true,
        agentId: a.agentId,
        model: a.model,
        cwd: a.cwd,
        effort: a.effort,
        permissionMode: a.permissionMode,
        toolUseId: a.toolUseId || undefined,
        title: a.description || a.agentType || "子代理",
        harness: a.harness || s.harness || "claude",
        busy,
        waiting: false,
        mtime: a.mtime,
      });
    }
  }
  for (const { session: s, parentId } of view.rows) {
    const id = s.sessionId;
    const a = managed.get(id);
    const waiting = !!s.live?.waiting;
    const busy = !!(s.live?.busy || waiting || running.has(id) || a?.running);
    const mtime = Math.max(s.mtime || 0, a?.mtime ?? 0);
    if (parentId && !busy && mtime <= now - RECENT) continue;
    people.set(id, {
      id,
      sessionId: id,
      parentId,
      intern: !!parentId,
      waiting,
      busy,
      mtime,
      model: s.model,
      effort: s.effort,
      cwd: s.cwd,
      permissionMode: s.permissionMode,
      api: s.api,
      handoffFrom: s.handoffFrom,
      harness: s.harness || a?.harness || "claude",
      title: s.customTitle || s.title || a?.description || s.firstPrompt || "未命名会话",
    });
  }
  return [...people.values()].sort((a, b) => Number(a.intern) - Number(b.intern) || b.mtime - a.mtime);
}

/** One queue per selected project. Updates coalesce by parent, even while fetching. */
export class AgentLists {
  private lists: Lists = new Map();
  private loaded = new Map<string, string>();
  private desired = new Map<string, string>();
  private running = new Set<string>();
  private failed = new Map<string, number>();
  private timer?: ReturnType<typeof setTimeout>;
  private controller = new AbortController();

  private publish: (lists: Lists, error: string) => void;

  constructor(publish: (lists: Lists, error: string) => void) {
    this.publish = publish;
  }

  sync(view: View, now: number, generation: number) {
    this.desired.clear();
    for (const { session: s } of view.rows) {
      const native = s.live?.agents ?? [];
      const children = s.runningChildren ?? [];
      if (!native.length && !children.length) {
        if (!s.subagents) continue;
        // Claude reports the latest native transcript write. Other harnesses
        // report a count. Antigravity's separate log can outlive the parent.
        if (s.harness !== "antigravity" && Math.max(s.mtime, s.subagentsActive ?? 0) <= now - RECENT) continue;
      }
      const key = JSON.stringify([
        generation,
        s.subagents,
        native,
        children,
        Math.floor((s.subagentsActive ?? 0) / 15),
        native.length || children.length ? Math.floor(now / 60) : 0,
      ]);
      if (now >= (this.failed.get(s.sessionId) ?? Infinity)) this.loaded.set(s.sessionId, "retry");
      this.desired.set(s.sessionId, key);
    }
    let changed = false;
    for (const id of this.loaded.keys()) {
      if (this.desired.has(id)) continue;
      this.loaded.delete(id);
      this.failed.delete(id);
      this.lists.delete(id);
      changed = true;
    }
    if (changed) this.emit();
    this.pump();
  }

  private emit() {
    this.publish(new Map(this.lists), this.failed.size ? "部分子代理暂时无法加载" : "");
  }

  private pump() {
    if (this.timer || this.running.size >= 4 || this.controller.signal.aborted) return;
    for (const [id, key] of this.desired) {
      if (this.running.has(id) || this.loaded.get(id) === key) continue;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.pump();
      }, 100);
      void this.fetch(id, key);
      return;
    }
  }

  private async fetch(id: string, key: string) {
    this.running.add(id);
    const { signal } = this.controller;
    try {
      const result = await api<{ subagents: Agent[] }>(`sessions/${id}/subagents`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      });
      if (signal.aborted || this.desired.get(id) !== key) return;
      this.lists.set(id, result.subagents);
      this.failed.delete(id);
    } catch {
      if (signal.aborted || this.desired.get(id) !== key) return;
      this.failed.set(id, seconds() + 30);
    } finally {
      this.running.delete(id);
      if (!signal.aborted && this.desired.get(id) === key) {
        this.loaded.set(id, key);
        this.emit();
      }
      this.pump();
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.controller.abort();
  }
}

export function useCampus(projectId: string | null) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(seconds);
  useEffect(() => {
    const unsubscribe = subscribeCampus(setData);
    const timer = setInterval(() => setNow(seconds()), 5_000);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);
  const view = useMemo(
    () => selectProject(data.projects, data.sessions, projectId),
    [data.projects, data.sessions, projectId],
  );
  const [agents, setAgents] = useState<{ id?: string; lists: Lists; error: string }>();
  const queue = useRef<AgentLists | null>(null);
  const id = view.id;
  useEffect(() => {
    const loader = new AgentLists((lists, error) => setAgents({ id, lists, error }));
    setAgents(undefined);
    queue.current = loader;
    return () => loader.stop();
  }, [id]);
  useEffect(() => {
    queue.current?.sync(view, now, data.generation);
  }, [view, now, data.generation]);
  const current = agents?.id === id ? agents : undefined;
  const people = useMemo(() => campusPeople(view, current?.lists ?? new Map(), now), [view, current, now]);
  return {
    projects: view.projects,
    people,
    online: data.online,
    loading: data.loading,
    error: data.error || current?.error || "",
  };
}
