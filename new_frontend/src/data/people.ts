import type { HarnessMode, LiveInfo, Project as ApiProject, SessionSummary } from "@/api/types";
import type { SubagentEntry } from "@/features/sessions/SessionSubagents";
import { effortLabel, PERMISSION_MODES } from "@/lib/format";
import { harnessLabel, harnessMeta } from "@/lib/harnesses";
import { sessionTitle } from "@/store/app";

export type Project = Pick<ApiProject, "id" | "name" | "path">;
export type Person = {
  id: string;
  project: string;
  title: string;
  intern: boolean;
  mentor?: string;
  session: string;
  agent?: string;
  tool?: string;
  harness: string;
  model: string;
  effort: string;
  cwd: string;
  access: string;
  state: "busy" | "idle" | "waiting";
  excerpt: string;
};

export type Agent = SubagentEntry & Partial<Pick<SessionSummary, "model" | "effort" | "cwd" | "permissionMode">>;
export const lifetime = 30 * 60; // Runner timestamps are Unix seconds.

export function access(harness: string, mode: string | null, options?: HarnessMode[]) {
  if (!mode) return "";
  const modes = harness === "claude" ? PERMISSION_MODES : undefined;
  return (options ?? harnessMeta(harness)?.modes)?.find(m => m.id === mode)?.name
    ?? modes?.find(m => m.value === mode)?.label ?? mode;
}

// Summaries are immutable. Reuse unchanged people across unrelated live updates.
const cache = new WeakMap<SessionSummary, { person: Person; meta: ReturnType<typeof harnessMeta> }>();

function person(s: SessionSummary, project: string, state: Person["state"], mentor: string, agent?: Agent): Person {
  const harness = agent ? agent.harness || "" : s.harness || "claude";
  const meta = harnessMeta(harness);
  const prior = !agent && cache.get(s);
  if (prior && prior.meta === meta && prior.person.state === state && prior.person.project === project &&
    (!prior.person.intern || prior.person.mentor === mentor)) return prior.person;
  // A native agent belongs to this session but can use different execution settings.
  const settings = agent ?? s;
  const result: Person = {
    id: agent ? `${s.sessionId}:${agent.agentId}` : s.sessionId,
    session: s.sessionId,
    intern: Boolean(agent || s.subagentOf),
    ...(agent || s.subagentOf ? { mentor } : {}),
    ...(agent && { agent: agent.agentId }),
    ...(agent?.toolUseId && { tool: agent.toolUseId }),
    title: agent ? agent.description || agent.agentType || "子代理" : s.customTitle || sessionTitle(s),
    project, state,
    harness: harness ? harnessLabel(harness) : "",
    model: settings.model || "",
    effort: effortLabel(settings.effort),
    cwd: settings.cwd || "",
    access: access(harness, settings.permissionMode ?? null),
    excerpt: "",
  };
  if (!agent) cache.set(s, { person: result, meta });
  return result;
}

type Sessions = Record<string, SessionSummary>;

// A child may work outside the workspace. Follow its owner, including a handoff.
function owner(s: SessionSummary, sessions: Sessions) {
  if (!s.subagentOf) return s;
  const seen = new Set<string>();
  let row: SessionSummary | undefined = s;
  while (row && (row.subagentOf || row.handedOffTo)) {
    if (seen.has(row.sessionId)) return;
    seen.add(row.sessionId);
    row = sessions[row.handedOffTo || row.subagentOf || ""];
  }
  return row;
}

export function collect(
  projects: ApiProject[], root: string, sessions: Sessions, live: Record<string, LiveInfo>,
  lists: ReadonlyMap<string, Agent[]>, now: number,
) {
  const rows = Object.values(sessions);
  const known = new Map<string, number>();
  const running = new Set<string>();
  for (const s of rows) {
    if (s.handedOffTo) continue;
    if (s.subagentOf) known.set(s.subagentOf, (known.get(s.subagentOf) ?? 0) + 1);
    for (const id of s.runningChildren ?? []) running.add(id);
  }
  const byId = new Map<string, Project>();
  const deleted = new Set<string>();
  for (const { id, name, path, exists } of projects) {
    if (exists === false) deleted.add(id);
    else byId.set(id, { id, name, path });
  }
  const people: Person[] = [];
  const wanted = new Map<string, string>();
  let expires = Infinity;
  function visible(busy: boolean, time: number) {
    if (busy) return true;
    if (!(time + lifetime > now)) return false;
    expires = Math.min(expires, time + lifetime);
    return true;
  }

  for (const s of rows) {
    if (s.handedOffTo) continue;
    const parent = owner(s, sessions);
    const project = parent?.project;
    if (!project || deleted.has(project)) continue;
    // The projects endpoint can omit external directories only used by other harnesses.
    if (!byId.has(project)) {
      const path = project.startsWith("ext:") || !root ? parent.cwd || ""
        : project === "~root" ? root : `${root.replace(/\/$/, "")}/${project}`;
      byId.set(project, { id: project, name: path.split("/").pop() || project, path });
    }

    const id = s.sessionId;
    const info = live[id];
    const state = info?.waiting ? "waiting" : info?.busy || running.has(id) ? "busy" : "idle";
    if (!s.subagentOf || visible(state !== "idle", s.mtime)) people.push(person(s, project, state, parent.sessionId));

    // Managed children are already sessions. Only look up parents with native or missing children.
    if (!s.subagents && !s.runningChildren?.length && !info?.agents?.length && !s.subagentsActive) continue;
    const agents = info?.agents ?? [];
    const missing = s.runningChildren?.filter(child => !sessions[child]) ?? [];
    const signal = s.subagentsActive ?? 0;
    const recent = Math.max(s.mtime, signal) + lifetime > now;
    const unknown = (s.subagents ?? 0) > (known.get(id) ?? 0) || signal > lifetime;
    const legacy = !s.runningChildren && signal > 0 && signal < lifetime;
    const listed = lists.get(id);
    if (!agents.length && !missing.length && !legacy && !(unknown && (recent || info?.busy ||
      listed?.some(a => a.mtime + lifetime > now)))) continue;
    wanted.set(id, JSON.stringify([s.subagents, signal, agents, missing]));

    // A live empty list explicitly ends previous activity. Antigravity uses agent IDs.
    const tools = info?.agents && new Set(info.agents);
    for (const a of listed ?? []) {
      if (a.sessionId && sessions[a.sessionId]) continue;
      const active = a.sessionId ? s.runningChildren?.includes(a.sessionId)
        : tools?.has(a.toolUseId || a.agentId);
      const busy = active ?? !!a.running;
      if (!visible(busy, a.mtime)) continue;
      if (a.sessionId) {
        // A just-started child may not have a summary until its first prompt.
        people.push(person({
          ...s, sessionId: a.sessionId, subagentOf: id, title: a.description || a.agentType,
          customTitle: null, firstPrompt: null, harness: a.harness, model: a.model || null,
          cwd: a.cwd ?? null, effort: a.effort ?? null, permissionMode: a.permissionMode ?? null,
        }, project, busy ? "busy" : "idle", parent.sessionId));
      } else {
        people.push(person(s, project, busy ? "busy" : "idle", parent.sessionId, a));
      }
    }
  }
  return { projects: Array.from(byId.values()), people, wanted, expires };
}
