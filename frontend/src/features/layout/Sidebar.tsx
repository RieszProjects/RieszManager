/** Left sidebar: brand, new-session entry, search, recent sessions and projects. */
import { IconButton, InputBase, Tooltip } from "@mui/material";
import { Globe, PanelLeftClose, Plus, Search, Settings, Wifi, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import type { SessionSummary } from "@/api/types";
import { Mascot } from "@/components/Mascot";
import { dateBucket, relativeTime, type DateBucket } from "@/lib/format";
import { useOrganizeView } from "@/lib/organize";
import { sessionTitle, useApp } from "@/store/app";
import { useUi } from "@/store/ui";
import { ProjectTree } from "../sessions/ProjectTree";
import { SessionRow } from "../sessions/SessionRow";

const RECENT_LIMIT = 150;

function matches(s: SessionSummary, q: string): boolean {
  if (!q) return true;
  const hay = `${sessionTitle(s)} ${s.firstPrompt ?? ""} ${s.lastPrompt ?? ""} ${s.cwd ?? ""}`.toLowerCase();
  return hay.includes(q);
}

function RecentList({ query }: { query: string }) {
  const sessions = useApp((s) => s.sessions);
  const live = useApp((s) => s.live);
  const route = useUi((s) => s.route);
  const subagent = useUi((s) => s.subagent);
  const [limit, setLimit] = useState(RECENT_LIMIT);
  const activeId = !subagent && route.view === "session" ? route.sessionId : null;
  const q = query.trim().toLowerCase();
  const view = useOrganizeView();

  const { running, groups, total } = useMemo(() => {
    const all = Object.values(sessions).filter((s) => view.sessionVisible(s) && matches(s, q)).sort((a, b) => b.mtime - a.mtime);
    const runningList = all.filter((s) => live[s.sessionId]);
    const rest = all.filter((s) => !live[s.sessionId]).slice(0, limit);
    const grouped = new Map<DateBucket, SessionSummary[]>();
    for (const s of rest) {
      const bucket = dateBucket(s.mtime);
      grouped.set(bucket, [...(grouped.get(bucket) ?? []), s]);
    }
    return { running: runningList, groups: Array.from(grouped.entries()), total: all.length - runningList.length };
  }, [sessions, live, q, limit, view]);

  return (
    <div className="rz-side-list">
      {running.length > 0 && (
        <section className="rz-side-running">
          <div className="rz-side-label">运行中</div>
          {running.map((s) => <SessionRow key={s.sessionId} session={s} showProject active={s.sessionId === activeId} />)}
        </section>
      )}
      {groups.map(([bucket, list]) => (
        <section key={bucket}>
          <div className="rz-side-label">{bucket}</div>
          {list.map((s) => <SessionRow key={s.sessionId} session={s} showProject active={s.sessionId === activeId} />)}
        </section>
      ))}
      {total > limit && (
        <button type="button" className="rz-side-more" onClick={() => setLimit(limit + RECENT_LIMIT)}>显示更多</button>
      )}
      {total === 0 && running.length === 0 && <div className="rz-side-empty">{q ? "没有匹配的会话" : "还没有会话"}</div>}
    </div>
  );
}

/** A runner reload waiting for sessions to finish what they are doing. */
function ReloadWait({ reload }: { reload: { since: number | null; waitingFor: string[] } }) {
  const sessions = useApp((s) => s.sessions);
  const names = reload.waitingFor.map((sid) => (sessions[sid] ? sessionTitle(sessions[sid]) : sid.slice(0, 8)));
  const title = `运行器等${names.length ? `这些会话空闲后重启：${names.join("、")}` : "会话空闲后重启"}${reload.since ? `（${relativeTime(reload.since)}开始等）` : ""}`;
  return (
    <Tooltip title={title}>
      <span className="rz-reload-wait">等待重启</span>
    </Tooltip>
  );
}

export function Sidebar({ onCollapse }: { onCollapse?: () => void }) {
  const [query, setQuery] = useState("");
  const tab = useUi((s) => s.sidebarTab);
  const setTab = useUi((s) => s.setSidebarTab);
  const navigate = useUi((s) => s.navigate);
  const contextProject = useUi((s) => s.contextProject);
  const route = useUi((s) => s.route);
  const setNewSessionOpen = useUi((s) => s.setNewSessionOpen);
  const setSettingsOpen = useUi((s) => s.setSettingsOpen);
  const setBrowserOpen = useUi((s) => s.setBrowserOpen);
  const socketState = useApp((s) => s.socketState);
  const runnerOnline = useApp((s) => s.runnerOnline);
  const reload = useApp((s) => s.reload);
  const sessionsCount = useApp((s) => Object.keys(s.sessions).length);
  const lastActivity = useApp((s) => Math.max(0, ...Object.values(s.sessions).map((x) => x.mtime)));

  const newSession = () => {
    const pid = route.view === "project" ? route.projectId : contextProject;
    if (pid) navigate({ view: "project", projectId: pid });
    else setNewSessionOpen(true);
  };

  const online = socketState === "open" && runnerOnline;

  return (
    <aside className="rz-sidebar">
      <div className="rz-brand">
        <button type="button" className="rz-brand-main" onClick={() => navigate({ view: "home" })}>
          <Mascot pose="icon" size={45} />
          <span className="rz-brand-name">Riesz Manager</span>
        </button>
        {onCollapse && (
          <Tooltip title="收起侧栏">
            <IconButton size="small" onClick={onCollapse}><PanelLeftClose size={17} /></IconButton>
          </Tooltip>
        )}
      </div>
      <button type="button" className="rz-new" onClick={newSession}>
        <Plus size={16} /> 新会话
      </button>
      <div className="rz-search">
        <Search size={14} />
        <InputBase placeholder="搜索会话或项目" value={query} onChange={(e) => setQuery(e.target.value)} fullWidth />
      </div>
      <div className="rz-side-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "projects"} className={tab === "projects" ? "on" : ""} onClick={() => setTab("projects")}>项目</button>
        <button type="button" role="tab" aria-selected={tab === "recent"} className={tab === "recent" ? "on" : ""} onClick={() => setTab("recent")}>最近</button>
      </div>
      {tab === "recent" ? <RecentList query={query} /> : <ProjectTree query={query} />}
      <div className="rz-side-foot">
        <Tooltip title={online ? `已连接 · ${sessionsCount} 个会话 · 最近活动 ${relativeTime(lastActivity)}` : runnerOnline ? "正在重新连接…" : "运行器未连接"}>
          <span className={`rz-conn${online ? " on" : ""}`}>{online ? <Wifi size={14} /> : <WifiOff size={14} />}{online ? "已连接" : "未连接"}</span>
        </Tooltip>
        {online && reload && <ReloadWait reload={reload} />}
        <div className="rz-spacer" />
        <Tooltip title="服务器浏览器">
          <IconButton size="small" onClick={() => setBrowserOpen(true)}><Globe size={17} /></IconButton>
        </Tooltip>
        <Tooltip title="设置">
          <IconButton size="small" onClick={() => setSettingsOpen(true)}><Settings size={17} /></IconButton>
        </Tooltip>
      </div>
    </aside>
  );
}
