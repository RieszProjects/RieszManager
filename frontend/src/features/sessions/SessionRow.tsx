import { ListItemIcon, Menu, MenuItem } from "@mui/material";
import { AlarmClock, Archive, ArchiveRestore, Check, Copy, Ellipsis, Pencil, Pin } from "lucide-react";
import { memo, useState } from "react";
import type { SessionSummary } from "@/api/types";
import { StatusDot } from "@/components/StatusDot";
import { useSchedules } from "@/features/schedules/store";
import { copyText } from "@/lib/clipboard";
import { setKeepAlive } from "@/lib/keepAlive";
import { relativeTime } from "@/lib/format";
import { useHarnessLabel, useRouteTag } from "@/lib/harnesses";
import { sessionTitle, useApp } from "@/store/app";
import { useOrganize } from "@/store/organize";
import { toast, useUi } from "@/store/ui";
import { SessionSubagents, SubagentToggle, useSessionSubagents } from "./SessionSubagents";

interface Props {
  session: SessionSummary;
  showProject?: boolean;
  active?: boolean;
  /** Keep the subagent button when none is active (the project panel); elsewhere it shows only while some are. */
  allSubagents?: boolean;
}

/** "⋯" menu with per-session actions. */
function SessionActions({ session, archived }: { session: SessionSummary; archived: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const setRenameTarget = useUi((s) => s.setRenameTarget);
  const setArchived = useOrganize((s) => s.setArchived);
  const close = () => setAnchor(null);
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
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={close} onClick={(e) => e.stopPropagation()}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <MenuItem onClick={() => { close(); setRenameTarget({ sessionId: session.sessionId, title: sessionTitle(session) }); }}>
          <ListItemIcon><Pencil size={15} /></ListItemIcon>重命名
        </MenuItem>
        <MenuItem onClick={() => { close(); void setArchived("session", session.sessionId, !archived); }}>
          <ListItemIcon>{archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}</ListItemIcon>
          {archived ? "取消归档" : "归档"}
        </MenuItem>
        <MenuItem onClick={async () => {
          close();
          try {
            await setKeepAlive(session.sessionId, !session.keepAlive);
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}>
          <ListItemIcon><Pin size={15} /></ListItemIcon>
          <span className="rz-menu-grow">保持运行</span>
          {session.keepAlive && <Check size={14} className="rz-menu-check" />}
        </MenuItem>
        <MenuItem onClick={async () => { close(); if (await copyText(session.sessionId)) toast("已复制会话 ID", "success"); }}>
          <ListItemIcon><Copy size={15} /></ListItemIcon>复制会话 ID
        </MenuItem>
      </Menu>
    </>
  );
}

const TASK_STATUS_SHORT: Record<string, string> = {
  working: "工作中",
  completed: "已完成",
  interrupted: "已中断",
};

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
          {apiTag && <span className="rz-tag harness">{apiTag}</span>}
          {session.taskStatus && (
            <span
              className={`rz-tag task-${session.taskStatus.status}`}
              title={`${session.taskStatus.label}：${session.taskStatus.reason}`}
            >
              {TASK_STATUS_SHORT[session.taskStatus.status] ?? session.taskStatus.label}
            </span>
          )}
          {archived && <span className="rz-tag muted">已归档</span>}
          {showProject && projectName && <span className="rz-session-project clamp-1">{projectName}</span>}
          <span className="dim">{relativeTime(session.mtime)}</span>
        </div>
      </button>
      <SessionActions session={session} archived={archived} />
      {agentsShown && <SubagentToggle sessionId={session.sessionId} active={agents.active} running={agents.running} open={agents.open} />}
    </div>
    {agentsShown && agents.open && <SessionSubagents session={session} live={live} />}
    </>
  );
}

export const SessionRow = memo(SessionRowImpl);
