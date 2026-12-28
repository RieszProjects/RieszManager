import type { Route, SubagentTarget } from "@/store/ui";

export type Target =
  | { view: "setup" | "invalid" }
  | { view: "project"; projectId: string }
  | { view: "app"; route: Route; subagent?: SubagentTarget; panel?: string | null };

function validProject(id: string | null): id is string {
  return Boolean(id && id !== "." && id !== "..");
}

export function readTarget(query: URLSearchParams, pathRoute?: Route): Target {
  if (query.get("setup") === "1") return { view: "setup" };
  const projectId = query.get("project");
  if (validProject(projectId)) return { view: "project", projectId };
  if (query.get("home") === "1") return { view: "app", route: { view: "home" } };
  const fresh = query.get("new");
  if (validProject(fresh)) return { view: "app", route: { view: "project", projectId: fresh } };
  if (pathRoute?.view === "project" && validProject(pathRoute.projectId)) return { view: "app", route: pathRoute };
  const sessionId = pathRoute?.view === "session" ? pathRoute.sessionId : query.get("session");
  if (!sessionId || !/^[\w-]+$/.test(sessionId)) return { view: "invalid" };
  const agentId = query.get("agent") || undefined;
  const toolUseId = query.get("tool") || null;
  const subagent =
    agentId || toolUseId
      ? { sessionId, agentId, toolUseId, title: query.get("title") || "", cwd: null, projectId: null }
      : undefined;
  return { view: "app", route: { view: "session", sessionId }, subagent, panel: query.get("panel") };
}
