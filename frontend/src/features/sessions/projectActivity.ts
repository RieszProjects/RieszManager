import type { LiveInfo, SessionSummary } from "@/api/types";

/** Native agents run inside their parent. Managed agents have their own sessions. */
export function runningAgentCount(session: SessionSummary, live?: LiveInfo): number {
  const native = live?.agents?.length ?? 0;
  if (session.runningChildren) return native + session.runningChildren.length;
  // Older runners only sent a count for non-Claude harnesses. On Claude the
  // same field includes a timestamp and remains positive after completion.
  return session.harness && session.harness !== "claude" ? Math.max(native, session.subagentsActive ?? 0) : native;
}

/** Include independent live events even before the parent's next summary.
 * A child can be in a different worktree. Attribute it to the visible parent. */
export function projectActivity(
  grouped: ReadonlyMap<string, SessionSummary[]>,
  sessions: Record<string, SessionSummary>,
  live: Record<string, LiveInfo>,
): Map<string, LiveInfo> {
  const children = new Map<string, "busy" | "waiting">();
  for (const [id, info] of Object.entries(live)) {
    const child = sessions[id];
    const parent = child?.subagentOf;
    if (!parent || child.handedOffTo) continue;
    if (info.waiting) children.set(parent, "waiting");
    else if ((info.busy || info.agents?.length) && !children.has(parent)) children.set(parent, "busy");
  }

  const result = new Map<string, LiveInfo>();
  for (const [project, rows] of grouped) {
    let online = false;
    let busy = false;
    let waiting = false;
    for (const row of rows) {
      const info = live[row.sessionId];
      const child = children.get(row.sessionId);
      if (info?.waiting || child === "waiting" || row.runningChildren?.some((id) => live[id]?.waiting)) {
        waiting = true;
        break;
      }
      if (info) online = true;
      if (info?.busy || child === "busy" || runningAgentCount(row, info)) busy = true;
    }
    if (online || busy || waiting) result.set(project, { hosted: true, pid: 0, busy: busy || waiting, waiting });
  }
  return result;
}
