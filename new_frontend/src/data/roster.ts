import { shallow } from "zustand/vanilla/shallow";
import { api } from "@/api/client";
import { socket } from "@/api/socket";
import type { LiveInfo, Project as ApiProject, ServerEvent, SessionSummary } from "@/api/types";
import { preloadHarnesses } from "@/lib/harnesses";
import { useApp } from "@/store/app";
import { collect, type Agent, type Person, type Project } from "./people";

export type Roster = { projects: Project[]; people: Person[]; online: boolean; loading: boolean; error: string };
export const initial: Roster = { projects: [], people: [], online: false, loading: true, error: "" };

function reuse<T extends object>(old: T[], next: T[]) {
  let same = old.length === next.length;
  for (let i = 0; i < next.length; i++) {
    if (old[i] === next[i]) continue;
    if (shallow(old[i], next[i])) next[i] = old[i];
    else same = false;
  }
  return same ? old : next;
}

// Only activity shown in the office warrants scanning the full session catalog.
function sameActivity(current: Record<string, LiveInfo>, previous: Record<string, LiveInfo>) {
  if (current === previous) return true;
  const ids = Object.keys(current);
  if (ids.length !== Object.keys(previous).length) return false;
  return ids.every(id => {
    const a = current[id], b = previous[id];
    return a === b || (b && a.busy === b.busy && a.waiting === b.waiting && shallow(a.agents, b.agents));
  });
}

function apply(event: ServerEvent) {
  const app = useApp.getState();
  app.handleEvent(event);
  if (event.ev !== "sessions") return;
  const live = { ...app.live };
  for (const s of event.sessions) {
    if (s.live) live[s.sessionId] = s.live;
    else if (s.live === null) delete live[s.sessionId];
  }
  for (const id of event.removed) delete live[id];
  useApp.setState({ live });
}

export function watchRoster(publish: (r: Roster) => void) {
  let roster = initial;
  let last = initial;
  let ready = false;
  let root = "";
  let pending: ServerEvent[] | undefined;
  let refresh: AbortController | undefined;
  let catchUp = false;
  let closed = false;
  let updateTimer: number | undefined;
  let expiryTimer: number | undefined;
  let retryTimer: number | undefined;
  const lists = new Map<string, Agent[]>();
  const loaded = new Map<string, string>();
  const fetching = new Map<string, AbortController>();
  const failed = new Map<string, number>();

  function emit() {
    const next = failed.size && !roster.error ? { ...roster, error: "部分子代理加载失败" } : roster;
    if (shallow(last, next)) return;
    last = next;
    publish(next);
  }

  function schedule() {
    if (closed || updateTimer !== undefined) return;
    updateTimer = window.setTimeout(update, 60);
  }

  async function load(id: string, key: string) {
    const request = new AbortController();
    fetching.set(id, request);
    try {
      const { subagents } = await api<{ subagents: Agent[] }>(`sessions/${encodeURIComponent(id)}/subagents`, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
      });
      if (request.signal.aborted) return;
      if (!Array.isArray(subagents)) throw new Error();
      lists.set(id, subagents);
      loaded.set(id, key);
      failed.delete(id);
    } catch {
      if (!request.signal.aborted) failed.set(id, Date.now() + 10000);
    } finally {
      fetching.delete(id);
      schedule();
    }
  }

  function update() {
    window.clearTimeout(updateTimer);
    updateTimer = undefined;
    if (!ready) return emit();
    const app = useApp.getState();
    const now = Date.now();
    const result = collect(app.projects, root, app.sessions, app.live, lists, now / 1000);
    let next = result.expires * 1000;
    for (const id of [...lists.keys(), ...failed.keys(), ...fetching.keys()]) {
      if (result.wanted.has(id)) continue;
      fetching.get(id)?.abort();
      lists.delete(id);
      loaded.delete(id);
      failed.delete(id);
    }
    for (const [id, key] of result.wanted) {
      if (loaded.get(id) === key) {
        failed.delete(id);
        continue;
      }
      if (fetching.has(id)) continue;
      const retry = failed.get(id);
      if (retry && retry > now) next = Math.min(next, retry);
      else if (fetching.size < 4) void load(id, key);
    }
    window.clearTimeout(expiryTimer);
    if (Number.isFinite(next)) expiryTimer = window.setTimeout(update, Math.max(1, Math.ceil(next - now)));
    roster = {
      ...roster,
      projects: reuse(roster.projects, result.projects),
      people: reuse(roster.people, result.people),
    };
    emit();
  }

  async function sync() {
    if (closed || refresh) return;
    window.clearTimeout(retryTimer);
    const request = new AbortController();
    refresh = request;
    pending = [];
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
    try {
      const [catalog, { sessions }] = await Promise.all([
        api<{ projects: ApiProject[]; workspaceRoot?: string }>("projects", { signal }),
        api<{ sessions: SessionSummary[] }>("sessions", { signal }),
      ]);
      if (request.signal.aborted) return;
      if (!Array.isArray(catalog.projects) || !Array.isArray(sessions)) throw new Error();
      const live: Record<string, LiveInfo> = {};
      for (const s of sessions) if (s.live) live[s.sessionId] = s.live;
      root = catalog.workspaceRoot || "";
      useApp.setState({
        projects: catalog.projects, projectsLoaded: true, sessionsLoaded: true,
        sessions: Object.fromEntries(sessions.map(s => [s.sessionId, s])), live, runnerOnline: true,
      });
      // Preserve updates and deletions received while the snapshot was in flight.
      for (const event of pending) apply(event);
      ready = true;
      roster = { ...roster, loading: false, error: "" };
    } catch {
      if (request.signal.aborted) return;
      request.abort();
      roster = { ...roster, loading: false, error: "项目和会话同步失败" };
      retryTimer = window.setTimeout(sync, 5000);
    } finally {
      if (request === refresh) {
        refresh = undefined;
        pending = undefined;
        update();
        if (catchUp) {
          catchUp = false;
          void sync();
        }
      }
    }
  }

  let subscribed = false;
  const offState = socket.onState(state => {
    useApp.getState().setSocketState(state);
    if (state !== "open") {
      subscribed = false;
      roster = { ...roster, online: false };
      emit();
    }
  });
  const offEvent = socket.onEvent(event => {
    if (event.ev === "runner_unavailable") {
      roster = { ...roster, online: false };
      emit();
    }
    if (event.ev === "live" && !subscribed) {
      // The initial live event acknowledges sub_global. Catch up after that point.
      subscribed = true;
      roster = { ...roster, online: true };
      // Let the initial HTTP snapshot render even if the handshake finishes mid-request.
      // Follow it with a subscribed snapshot to cover the gap before sub_global.
      catchUp = !!refresh;
      for (const request of fetching.values()) request.abort();
      loaded.clear();
      failed.clear();
      emit();
      void sync();
      apply(event);
      return;
    }
    if (event.ev === "sessions" || event.ev === "session_live" || event.ev === "live") pending?.push(event);
    apply(event);
  });
  const offApp = useApp.subscribe((current, previous) => {
    if (current.sessions !== previous.sessions || current.projects !== previous.projects ||
      !sameActivity(current.live, previous.live)) schedule();
  });

  function visible() {
    if (!document.hidden) void sync();
  }
  document.addEventListener("visibilitychange", visible);
  preloadHarnesses();
  socket.start();
  socket.subscribeGlobal();
  // A quick handshake needs just one snapshot. Slow connections can open from HTTP.
  if (!subscribed) retryTimer = window.setTimeout(sync, 100);
  const timer = window.setInterval(visible, 60000);
  return () => {
    closed = true;
    offApp();
    offEvent();
    offState();
    socket.stop();
    document.removeEventListener("visibilitychange", visible);
    window.clearInterval(timer);
    window.clearTimeout(updateTimer);
    window.clearTimeout(expiryTimer);
    window.clearTimeout(retryTimer);
    refresh?.abort();
    refresh = undefined;
    for (const request of fetching.values()) request.abort();
  };
}
