/**
 * Header button for the session's task status: shown once the agent has declared one, opening the task panel.
 * It pulses when the status or the standards change.
 */
import { IconButton, Popover, Tooltip } from "@mui/material";
import { ListChecks } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSessions } from "@/store/sessions";
import { TaskPanel } from "./TaskPanel";

export function TaskButton({ sessionId }: { sessionId: string }) {
  const task = useSessions((s) => s.data[sessionId]?.state?.taskStatus ?? null);
  const loaded = useSessions((s) => Boolean(s.data[sessionId]?.state));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [pulsing, setPulsing] = useState(false);

  // A change seen while this session is open (not the state arriving when it opens).
  const key = loaded ? (task ? `${task.status}:${task.updatedAt}:${task.checklist?.length ?? 0}` : "") : null;
  const seen = useRef<{ sessionId: string; key: string | null }>({ sessionId, key: null });
  useEffect(() => {
    const prev = seen.current;
    if (prev.sessionId !== sessionId || key === null) {
      seen.current = { sessionId, key: prev.sessionId === sessionId ? prev.key : key };
      return;
    }
    seen.current = { sessionId, key };
    if (prev.key === null || !key || key === prev.key) return;
    setPulsing(true);
    const t = window.setTimeout(() => setPulsing(false), 1800);
    return () => window.clearTimeout(t);
  }, [sessionId, key]);

  if (!task) return null;
  return (
    <>
      <Tooltip title="任务">
        <IconButton
          size="small"
          aria-label="任务"
          className={`rz-head-btn${anchor ? " active" : ""}${pulsing ? " pulsing" : ""}`}
          onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        >
          <ListChecks size={18} />
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { className: "rz-task-pop" } }}
      >
        <TaskPanel task={task} />
      </Popover>
    </>
  );
}
