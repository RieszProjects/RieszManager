/** Global data: config, projects, session summaries and live process info. */
import { create } from "zustand";
import { api } from "@/api/client";
import type { AppConfig, LiveInfo, LiveProcess, Project, ServerEvent, SessionSummary } from "@/api/types";

interface AppStore {
  config: AppConfig | null;
  projects: Project[];
  projectsLoaded: boolean;
  sessions: Record<string, SessionSummary>;
  sessionsLoaded: boolean;
  live: Record<string, LiveInfo>;
  socketState: "connecting" | "open" | "closed";
  runnerOnline: boolean;
  /** A runner reload waiting for busy sessions to be idle. */
  reload: { since: number | null; waitingFor: string[] } | null;

  loadConfig: () => Promise<void>;
  loadProjects: () => Promise<void>;
  loadSessions: () => Promise<void>;
  upsertSession: (s: SessionSummary) => void;
  renameSession: (sessionId: string, title: string) => Promise<void>;
  handleEvent: (event: ServerEvent) => void;
  setSocketState: (s: AppStore["socketState"]) => void;
}

function liveFromProcesses(list: LiveProcess[], previous: Record<string, LiveInfo>): Record<string, LiveInfo> {
  const out: Record<string, LiveInfo> = {};
  for (const p of list) {
    const prev = previous[p.sessionId];
    out[p.sessionId] = {
      hosted: p.hosted,
      busy: p.hosted && prev ? prev.busy : p.status === "busy",
      pid: p.pid,
      waiting: p.hosted ? prev?.waiting : false,
      agents: prev && prev.pid === p.pid ? prev.agents : undefined,
      kind: p.kind,
      entrypoint: p.entrypoint,
      status: p.status,
    };
  }
  // Hosted sessions announced via session_live but not yet registered on disk.
  for (const [sid, info] of Object.entries(previous)) {
    if (info.hosted && !out[sid]) out[sid] = info;
  }
  return out;
}

export const useApp = create<AppStore>((set, get) => ({
  config: null,
  projects: [],
  projectsLoaded: false,
  sessions: {},
  sessionsLoaded: false,
  live: {},
  socketState: "connecting",
  runnerOnline: true,
  reload: null,

  loadConfig: async () => {
    const config = await api<AppConfig>("config");
    // An earlier HTTP health probe can time out after the event stream is already live.
    set({ config });
  },

  loadProjects: async () => {
    const res = await api<{ projects: Project[] }>("projects");
    set({ projects: res.projects, projectsLoaded: true });
  },

  loadSessions: async () => {
    // All of them: the oldest must not drop off the list as sessions accumulate.
    const res = await api<{ sessions: SessionSummary[] }>("sessions");
    const sessions: Record<string, SessionSummary> = {};
    const live: Record<string, LiveInfo> = { ...get().live };
    for (const s of res.sessions) {
      sessions[s.sessionId] = s;
      // Processes hosted here: the list is current, while `session_live` events may have been missed (the page
      // slept, the socket reconnected). Others come with the "live" process list.
      if (s.live?.hosted || (!s.live && live[s.sessionId]?.hosted)) {
        if (s.live) live[s.sessionId] = s.live;
        else delete live[s.sessionId];
      } else if (s.live && !live[s.sessionId]) {
        live[s.sessionId] = s.live;
      }
    }
    set({ sessions, sessionsLoaded: true, live });
  },

  upsertSession: (s) => set((st) => ({ sessions: { ...st.sessions, [s.sessionId]: s } })),

  renameSession: async (sessionId, title) => {
    const res = await api<{ session: SessionSummary }>(`sessions/${sessionId}/rename`, { body: { title } });
    set((st) => ({ sessions: { ...st.sessions, [sessionId]: { ...st.sessions[sessionId], ...res.session } } }));
  },

  setSocketState: (socketState) => set(socketState === "open" ? { socketState, runnerOnline: true } : { socketState }),

  handleEvent: (event) => {
    switch (event.ev) {
      case "live":
        set((st) => ({ live: liveFromProcesses(event.live, st.live), runnerOnline: true }));
        break;
      case "session_live":
        set((st) => {
          const live = { ...st.live };
          if (event.live) live[event.sessionId] = event.live;
          else delete live[event.sessionId];
          return { live };
        });
        break;
      case "sessions":
        set((st) => {
          const sessions = { ...st.sessions };
          const live = { ...st.live };
          for (const s of event.sessions) sessions[s.sessionId] = { ...sessions[s.sessionId], ...s };
          for (const sid of event.removed) {
            delete sessions[sid];
            delete live[sid];
          }
          return { sessions, live };
        });
        break;
      case "snapshot":
        if (event.session) get().upsertSession(event.session);
        break;
      case "runner_unavailable":
        set({ runnerOnline: false });
        break;
      case "reload":
        set({ reload: event.pending ? { since: event.since ?? null, waitingFor: event.waitingFor ?? [] } : null });
        break;
      default:
        break;
    }
  },
}));

export function sessionTitle(s: SessionSummary | undefined | null): string {
  if (!s) return "新会话";
  return s.title || s.firstPrompt || "未命名会话";
}
