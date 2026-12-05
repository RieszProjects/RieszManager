/** AppBar button showing how many sticky notes belong to this session and toggling the floating notes window. */
import { IconButton, Tooltip } from "@mui/material";
import { StickyNote } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/store/app";
import { useSessions } from "@/store/sessions";
import { notesForSession, useNotes } from "./store";

export function NotesButton({ sessionId }: { sessionId: string }) {
  const items = useNotes((s) => s.items);
  const open = useNotes((s) => s.open);
  const minimized = useNotes((s) => s.minimized);
  const pulse = useNotes((s) => s.pulse);
  const toggleOpen = useNotes((s) => s.toggleOpen);
  const sessions = useApp((s) => s.sessions);
  const [pulsing, setPulsing] = useState(false);
  const [taskPulse, setTaskPulse] = useState(0);
  // `pulse` lives in a global store: only changes after this button appeared count.
  const mountedAt = useRef(Date.now());

  // The agent changed its task status or checklist (shown in the notes window): pulse like a new note does.
  // null until the session's state has arrived, so opening a session does not count as a change.
  const taskKey = useSessions((s) => {
    const state = s.data[sessionId]?.state;
    if (!state) return null;
    const t = state.taskStatus;
    return t ? `${t.status}:${t.updatedAt}:${t.checklist?.length ?? 0}` : "";
  });
  const seen = useRef<{ sessionId: string; key: string | null }>({ sessionId, key: null });
  useEffect(() => {
    const prev = seen.current;
    if (prev.sessionId !== sessionId) {
      seen.current = { sessionId, key: taskKey };
      return;
    }
    if (taskKey === null) return;
    seen.current = { sessionId, key: taskKey };
    if (prev.key !== null && taskKey && taskKey !== prev.key) setTaskPulse(Date.now());
  }, [sessionId, taskKey]);

  useEffect(() => {
    if (Math.max(pulse, taskPulse) <= mountedAt.current) return;
    setPulsing(true);
    const t = window.setTimeout(() => setPulsing(false), 1800);
    return () => window.clearTimeout(t);
  }, [pulse, taskPulse]);

  const count = useMemo(
    () => notesForSession(items, sessions, sessionId).length,
    [items, sessions, sessionId],
  );
  const active = open && !minimized;
  const title = count > 0 ? `本会话便签（${count} 条）` : "便签";

  return (
    <Tooltip title={title}>
      <IconButton
        size="small"
        onClick={() => toggleOpen()}
        aria-label={title}
        className={`rz-notes-btn${active ? " active" : ""}${pulsing ? " pulsing" : ""}`}
      >
        <StickyNote size={18} />
        {count > 0 && (
          <span className="rz-notes-badge">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </IconButton>
    </Tooltip>
  );
}
