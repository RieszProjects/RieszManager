import { AlarmClock, Ellipsis, Pin } from "lucide-react";
import { memo, useState } from "react";
import type { SessionSummary } from "@/api/types";
import { StatusDot } from "@/components/StatusDot";
import { useSchedules } from "@/features/schedules/store";
import { relativeTime } from "@/lib/format";
import { useHarnessLabel, useRouteTag } from "@/lib/harnesses";
import { sessionTitle, useApp } from "@/store/app";
import { useOrganize } from "@/store/organize";
import { useUi } from "@/store/ui";
import { SessionMenu } from "./SessionMenu";
import { SessionSubagents, SubagentToggle, useSessionSubagents } from "./SessionSubagents";

interface Props {
  session: SessionSummary;
  showProject?: boolean;
  active?: boolean;
  /** Keep the subagent button when none is active (the project panel); elsewhere it shows only while some are. */
  allSubagents?: boolean;
}

/** The row's "⋯" button: the session's actions menu. */
function SessionActions({ session }: { session: SessionSummary }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        className={`rz-session-more${anchor ? " open" : ""}`}
        aria-label="会话操作"
        onClick={(e) => {
          e.stopPropagation();
          setAnchor(e.currentTarget);
        }}
      >
        <Ellipsis size={15} />
      </button>
      <SessionMenu session={session} anchor={anchor} onClose={() => setAnchor(null)} />
    </>
  );
}

function SessionRowImpl({ session, showProject, active, allSubagents }: Props) {
  const navigate = useUi((s) => s.navigate);
  const live = useApp((s) => s.live[session.sessionId]);
  const projectName = useApp((s) => (showProject ? s.projects.find((p) => p.id === session.project)?.name : undefined));
  const archived = useOrganize((s) => s.archived.session.has(session.sessionId));
  const scheduled = useSchedules((s) => s.items.some((x) => x.sessionId === session.sessionId && x.enabled));
  const agents = useSessionSubagents(session, live);
  const agentsShown = agents.has && (agents.active > 0 || Boolean(allSubagents) || agents.hasSelected);
  const harnessName = useHarnessLabel(session.harness);
  const apiTag = useRouteTag(session.api, session.harness);
  return (
    <>
    <div className={`rz-session-row${active ? " active" : ""}${archived ? " archived" : ""}${agentsShown ? " has-agents" : ""}`}>
      <button type="button" className="rz-session-row-btn" onClick={() => navigate({ view: "session", sessionId: session.sessionId })}>
        <div className="rz-session-row-main">
          <span className="rz-session-title clamp-1">{sessionTitle(session)}</span>
          {session.keepAlive && <Pin size={11} className="rz-keep-pin" aria-label="保持运行" />}
          {scheduled && <AlarmClock size={11} className="rz-sched-mark" aria-label="定时唤醒" />}
          {session.interrupted && !live?.busy && !live?.waiting
            ? <span className="rz-interrupted-dot" title="被中断" />
            : <StatusDot live={live} size={7} />}
        </div>
        <div className="rz-session-row-sub">
          {session.harness && <span className={`rz-tag harness harness-${session.harness}`}>{harnessName}</span>}
          {apiTag && <span className="rz-tag harness rz-session-api" title={apiTag}>{apiTag}</span>}
          {archived && <span className="rz-tag muted">已归档</span>}
          {showProject && projectName && <span className="rz-session-project clamp-1">{projectName}</span>}
          <span className="dim">{relativeTime(session.mtime)}</span>
        </div>
      </button>
      <SessionActions session={session} />
      {agentsShown && <SubagentToggle sessionId={session.sessionId} active={agents.active} running={agents.running} open={agents.open} />}
    </div>
    {agentsShown && agents.open && <SessionSubagents session={session} live={live} />}
    </>
  );
}

export const SessionRow = memo(SessionRowImpl);
