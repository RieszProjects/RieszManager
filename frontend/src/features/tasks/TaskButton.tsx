/**
 * Header button for the session's task: every session has one, since every session has its acceptance standards
 * (at least the default one). Once the agent declares a status, a small square in its corner shows it in the
 * panel's colours. It is square, fixed to the button and
 * still, unlike the round, pulsing process dot next to session titles, which is about the process, not the task.
 * The whole button pulses when the status or the standards change.
 *
 * The panel is a plain floating card, not a modal: the page behind keeps scrolling and working. A click elsewhere
 * closes it (and still does what it was for); so do Esc outside text fields and the phone's Back key.
 */
import { ClickAwayListener, IconButton, Paper, Popper, Tooltip } from "@mui/material";
import { ListChecks } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TaskChecklistItem } from "@/api/types";
import { CLOSE_TASK_PANEL } from "@/lib/backStack";
import { useSessions } from "@/store/sessions";
import { TaskPanel } from "./TaskPanel";

function typingIn(el: Element | null): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

const NONE: TaskChecklistItem[] = [];

export function TaskButton({ sessionId }: { sessionId: string }) {
  const task = useSessions((s) => s.data[sessionId]?.state?.taskStatus ?? null);
  // Older runners send the standards only inside a declared status.
  const checklist = useSessions((s) => s.data[sessionId]?.state?.taskChecklist ?? s.data[sessionId]?.state?.taskStatus?.checklist ?? NONE);
  const loaded = useSessions((s) => Boolean(s.data[sessionId]?.state));
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const [pulsing, setPulsing] = useState(false);

  // A change seen while this session is open (not the state arriving when it opens).
  const key = loaded ? `${task?.status ?? ""}:${task?.updatedAt ?? ""}:${checklist.length}` : null;
  const seen = useRef<{ sessionId: string; key: string | null }>({ sessionId, key: null });
  useEffect(() => {
    const prev = seen.current;
    if (prev.sessionId !== sessionId || key === null) {
      seen.current = { sessionId, key: prev.sessionId === sessionId ? prev.key : key };
      return;
    }
    seen.current = { sessionId, key };
    if (prev.key === null || key === prev.key) return;
    setPulsing(true);
    const t = window.setTimeout(() => setPulsing(false), 1800);
    return () => window.clearTimeout(t);
  }, [sessionId, key]);

  useEffect(() => setOpen(false), [sessionId]);

  useEffect(() => {
    if (!open) return;
    // Esc in the composer belongs to the composer (it stops the agent): only elsewhere does it close the panel.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !typingIn(document.activeElement)) setOpen(false);
    };
    const onClose = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    window.addEventListener(CLOSE_TASK_PANEL, onClose);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(CLOSE_TASK_PANEL, onClose);
    };
  }, [open]);

  if (!task && checklist.length === 0) return null;
  const name = task ? `任务（${task.label}）` : "任务";
  return (
    <>
      {/* No hover label while the panel is open: it would sit on the panel's corner. Kept under control rather than
          by turning its listeners off, which would miss the pointer leaving and leave the label stuck open. */}
      <Tooltip title={task ? `任务 · ${task.label}` : "任务"} open={hint && !open} onOpen={() => setHint(true)} onClose={() => setHint(false)}>
        <IconButton
          ref={buttonRef}
          size="small"
          aria-label={name}
          aria-expanded={open}
          className={`rz-head-btn${open ? " active" : ""}${pulsing ? " pulsing" : ""}`}
          onClick={() => setOpen((o) => !o)}
        >
          <ListChecks size={18} />
          {task && <span className={`rz-task-pip status-${task.status}`} />}
        </IconButton>
      </Tooltip>
      <Popper
        open={open}
        anchorEl={buttonRef.current}
        placement="bottom-end"
        className="rz-task-popper"
        modifiers={[
          { name: "offset", options: { offset: [0, 6] } },
          { name: "preventOverflow", options: { padding: 12 } },
        ]}
      >
        <ClickAwayListener
          onClickAway={(e) => {
            if (!buttonRef.current?.contains(e.target as Node)) setOpen(false);
          }}
        >
          <Paper className="rz-task-pop">
            <TaskPanel task={task} checklist={checklist} />
          </Paper>
        </ClickAwayListener>
      </Popper>
    </>
  );
}
