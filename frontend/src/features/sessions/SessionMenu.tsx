/**
 * A session's actions menu: the same items wherever it is opened (a session row's "⋯", the conversation
 * header's "⋮"). Actions about the session's process follow its live process info.
 */
import { ListItemIcon, Menu, MenuItem } from "@mui/material";
import {
  AlarmClock, Archive, ArchiveRestore, ArrowLeftRight, Check, Copy, GitFork, Hand, LoaderCircle, MonitorUp, Pencil, Pin, Power,
  SquareTerminal,
} from "lucide-react";
import { useState } from "react";
import { api } from "@/api/client";
import { socket } from "@/api/socket";
import type { SessionSummary } from "@/api/types";
import { useSchedules } from "@/features/schedules/store";
import { copyText } from "@/lib/clipboard";
import { handOff } from "@/lib/handoff";
import { resumeCommand, useHarnesses } from "@/lib/harnesses";
import { setKeepAlive } from "@/lib/keepAlive";
import { sessionTitle, useApp } from "@/store/app";
import { useOrganize } from "@/store/organize";
import { toast, useUi } from "@/store/ui";

/** "Continue in another tool": the conversation, without thinking, rewritten in that tool's own history. */
function HandoffMenu({ sessionId, harness, anchor, onClose }: { sessionId: string; harness: string; anchor: HTMLElement | null; onClose: () => void }) {
  const harnesses = useHarnesses();
  const [busy, setBusy] = useState<string | null>(null);
  const targets = harnesses.filter((h) => h.id !== harness);
  const go = async (target: string) => {
    setBusy(target);
    try {
      await handOff(sessionId, target);
      onClose();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} onClick={(e) => e.stopPropagation()}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
      {targets.map((h) => (
        <MenuItem key={h.id} disabled={!h.available || Boolean(busy)} onClick={() => void go(h.id)}>
          <ListItemIcon>{busy === h.id ? <LoaderCircle size={16} className="spin" /> : <ArrowLeftRight size={16} />}</ListItemIcon>
          <span className="rz-menu-grow">转到 {h.name} 继续</span>
        </MenuItem>
      ))}
    </Menu>
  );
}

interface Props {
  session: SessionSummary;
  anchor: HTMLElement | null;
  onClose: () => void;
}

export function SessionMenu({ session, anchor, onClose }: Props) {
  const sessionId = session.sessionId;
  const live = useApp((s) => s.live[sessionId]);
  const navigate = useUi((s) => s.navigate);
  const setRenameTarget = useUi((s) => s.setRenameTarget);
  const setScheduleSession = useUi((s) => s.setScheduleSession);
  const scheduleCount = useSchedules((s) => s.items.filter((x) => x.sessionId === sessionId && x.enabled).length);
  const archived = useOrganize((s) => s.archived.session.has(sessionId));
  const setArchived = useOrganize((s) => s.setArchived);
  const [handoffAnchor, setHandoffAnchor] = useState<HTMLElement | null>(null);
  const harness = session.harness ?? "claude";
  const resume = resumeCommand(harness, sessionId);

  const run = async (fn: () => Promise<void>) => {
    onClose();
    try {
      await fn();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <>
      {/* Clicks inside must not reach a session row behind the menu (it would open the session). */}
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} onClick={(e) => e.stopPropagation()}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}>
        <MenuItem onClick={() => { onClose(); setRenameTarget({ sessionId, title: sessionTitle(session) }); }}>
          <ListItemIcon><Pencil size={16} /></ListItemIcon>重命名
        </MenuItem>
        <MenuItem onClick={() => run(() => setArchived("session", sessionId, !archived))}>
          <ListItemIcon>{archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}</ListItemIcon>
          {archived ? "取消归档" : "归档"}
        </MenuItem>
        <MenuItem onClick={() => run(async () => {
          const res = await api<{ sessionId: string }>(`sessions/${sessionId}/fork`, { body: {} });
          navigate({ view: "session", sessionId: res.sessionId });
        })}>
          <ListItemIcon><GitFork size={16} /></ListItemIcon>分叉为新会话
        </MenuItem>
        <MenuItem onClick={() => { onClose(); setScheduleSession(sessionId); }}>
          <ListItemIcon><AlarmClock size={16} /></ListItemIcon>
          <span className="rz-menu-grow">定时唤醒</span>
          {scheduleCount > 0 && <span className="dim">{scheduleCount}</span>}
        </MenuItem>
        <MenuItem onClick={() => run(() => setKeepAlive(sessionId, !session.keepAlive))}>
          <ListItemIcon><Pin size={16} /></ListItemIcon>
          <span className="rz-menu-grow">保持运行</span>
          {session.keepAlive && <Check size={15} className="rz-menu-check" />}
        </MenuItem>
        {live?.hosted && (
          <MenuItem onClick={() => run(async () => {
            const res = await api<{ keepAliveCleared?: boolean }>(`sessions/${sessionId}/stop`, { body: {} });
            toast(res.keepAliveCleared ? "已结束后台进程，并关闭了保持运行" : "已结束后台进程，下次发送消息时会自动恢复", "success");
          })}>
            <ListItemIcon><Power size={16} /></ListItemIcon>结束后台进程
          </MenuItem>
        )}
        {!live && (
          <MenuItem onClick={() => run(async () => {
            await api(`sessions/${sessionId}/start`, { body: {} });
          })}>
            <ListItemIcon><MonitorUp size={16} /></ListItemIcon>预先启动进程
          </MenuItem>
        )}
        {live && !live.hosted && !live.busy && (
          <MenuItem onClick={() => run(async () => {
            await api(`sessions/${sessionId}/takeover`, { body: {} });
            socket.resubscribe(sessionId);
          })}>
            <ListItemIcon><Hand size={16} /></ListItemIcon>从终端转到这里
          </MenuItem>
        )}
        <MenuItem onClick={() => { setHandoffAnchor(anchor); onClose(); }}>
          <ListItemIcon><ArrowLeftRight size={16} /></ListItemIcon>转到其他工具继续
        </MenuItem>
        <MenuItem onClick={() => run(async () => {
          if (await copyText(sessionId)) toast("已复制会话 ID", "success");
        })}>
          <ListItemIcon><Copy size={16} /></ListItemIcon>复制会话 ID
        </MenuItem>
        {resume && (
          <MenuItem onClick={() => run(async () => {
            const cmd = `${session.cwd ? `cd ${JSON.stringify(session.cwd)} && ` : ""}${resume}`;
            if (await copyText(cmd)) toast("已复制终端恢复命令", "success");
          })}>
            <ListItemIcon><SquareTerminal size={16} /></ListItemIcon>复制终端恢复命令
          </MenuItem>
        )}
      </Menu>
      <HandoffMenu sessionId={sessionId} harness={harness} anchor={handoffAnchor} onClose={() => setHandoffAnchor(null)} />
    </>
  );
}
