/** Right panel: the current project's sessions and files. */
import { IconButton, Tooltip } from "@mui/material";
import { FolderGit2, GitBranch, LoaderCircle, Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api/client";
import type { Project } from "@/api/types";
import { useApp } from "@/store/app";
import { useUi } from "@/store/ui";
import { FileTree } from "../files/FileTree";
import { useOrganizeView } from "@/lib/organize";
import { useOrganize } from "@/store/organize";
import { SortableList } from "../organize/SortableList";
import { SessionRow } from "../sessions/SessionRow";

/** Cache project detail & session-list scroll offset across view switches so the docked panel does not flicker or jump. */
const detailCache = new Map<string, Project>();
const listScrollCache = new Map<string, number>();

interface Props {
  /** "floating": glass card docked below the view header; "drawer": full-height phone drawer. */
  variant?: "floating" | "drawer";
  onClose?: () => void;
}

export function RightPanel({ variant = "drawer", onClose }: Props) {
  const projectId = useUi((s) => s.contextProject);
  const tab = useUi((s) => s.rightTab);
  const setTab = useUi((s) => s.setRightTab);
  const route = useUi((s) => s.route);
  const subagent = useUi((s) => s.subagent);
  const navigate = useUi((s) => s.navigate);
  const project = useApp((s) => s.projects.find((p) => p.id === projectId));
  const projectsLoaded = useApp((s) => s.projectsLoaded);
  const sessions = useApp((s) => s.sessions);
  const [detail, setDetail] = useState<Project | null>(() => (projectId ? detailCache.get(projectId) ?? null : null));
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!projectId) {
      setDetail(null);
      return;
    }
    setDetail(detailCache.get(projectId) ?? null);
    // Switching projects quickly: an answer for the previous project may still arrive; drop it.
    // (The file tree below is keyed by project for the same reason.)
    let current = true;
    api<{ project: Project }>(`projects/${encodeURIComponent(projectId)}`)
      .then((r) => {
        detailCache.set(projectId, r.project);
        if (current) setDetail(r.project);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [projectId, tab]);

  const view = useOrganizeView();
  const setOrder = useOrganize((s) => s.setOrder);
  const list = useMemo(
    () => view.orderSessions(Object.values(sessions).filter((s) => s.project === projectId && view.sessionVisible(s))),
    [sessions, projectId, view],
  );

  const cls = `rz-right${variant === "floating" ? " floating" : ""}`;
  const showFiles = Boolean(project && tab === "files" && project.filesAllowed);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !projectId || showFiles) return;
    const saved = listScrollCache.get(projectId);
    if (saved !== undefined) el.scrollTop = saved;
  }, [projectId, showFiles]);

  if (!projectId || !project) {
    return (
      <aside className={cls}>
        <div className="rz-right-empty dim">
          {!projectId ? "未选择项目" : projectsLoaded ? "项目不存在" : <LoaderCircle size={18} className="spin" />}
        </div>
      </aside>
    );
  }

  const activeSession = !subagent && route.view === "session" ? route.sessionId : null;
  const branch = detail?.git?.branch;
  const changes = detail?.git?.changes ?? {};
  const changeCount = Object.keys(changes).length;

  return (
    <aside className={cls}>
      <div className="rz-right-head">
        <FolderGit2 size={17} className="rz-right-icon" />
        <div className="rz-right-title">
          <div className="clamp-1 rz-right-name">{project.name}</div>
          <div className="clamp-1 dim mono rz-right-path" title={project.path}>{project.path}</div>
        </div>
        <Tooltip title="在此项目中新建会话">
          <IconButton size="small" onClick={() => navigate({ view: "project", projectId })}><Plus size={17} /></IconButton>
        </Tooltip>
        {onClose && <IconButton size="small" onClick={onClose} aria-label="关闭"><X size={17} /></IconButton>}
      </div>
      {branch && (
        <div className="rz-right-git">
          <GitBranch size={13} /> <span className="mono">{branch}</span>
          {changeCount > 0 && <span className="dim">· {changeCount} 处改动</span>}
        </div>
      )}
      <div className="rz-side-tabs rz-right-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={showFiles} className={showFiles ? "on" : ""} onClick={() => setTab("files")} disabled={!project.filesAllowed}>文件</button>
        <button type="button" role="tab" aria-selected={!showFiles} className={showFiles ? "" : "on"} onClick={() => setTab("sessions")}>会话 <span className="dim">{list.length}</span></button>
      </div>
      <div className="rz-right-body">
        {!showFiles ? (
          <div
            ref={listRef}
            className="rz-side-list"
            onScroll={(e) => {
              if (projectId) listScrollCache.set(projectId, e.currentTarget.scrollTop);
            }}
          >
            <SortableList items={list} getId={(s) => s.sessionId} onReorder={(ids) => void setOrder("session", ids)}>
              {(s) => <SessionRow session={s} active={s.sessionId === activeSession} allSubagents />}
            </SortableList>
            {list.length === 0 && <div className="rz-side-empty">这个项目还没有会话</div>}
          </div>
        ) : (
          <FileTree key={projectId} projectId={projectId} changes={changes} />
        )}
      </div>
    </aside>
  );
}
