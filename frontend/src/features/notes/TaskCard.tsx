/**
 * The session's task status and acceptance checklist, kept by the agent with the riesz task tools
 * (runner/riesz_runner/task_status.py). Read-only here; shown at the top of the notes window.
 */
import { Circle, CircleCheck, ListChecks } from "lucide-react";
import type { TaskStatusInfo } from "@/api/types";
import { Markdown } from "@/components/Markdown";
import { relativeTime } from "@/lib/format";

/** Same colour language as the notes: amber in progress, sage done, rose needs attention. */
const COLOR: Record<TaskStatusInfo["status"], string> = {
  working: "amber",
  completed: "sage",
  interrupted: "rose",
};

interface Row {
  id: string;
  title: string;
  detail: string;
  done: boolean;
}

export function TaskCard({ task }: { task: TaskStatusInfo }) {
  // Done: the answers given when it was marked done (the checklist may have changed since). Otherwise: the open items.
  const rows: Row[] =
    task.status === "completed"
      ? (task.checklistCompletions ?? []).map((c) => ({ id: c.id, title: c.title, detail: c.how, done: true }))
      : (task.checklist ?? []).map((it) => ({ id: it.id, title: it.title, detail: it.description, done: false }));
  return (
    <section className={`rz-note-card rz-task-card color-${COLOR[task.status]}`} aria-label="任务">
      <div className="rz-note-card-head">
        <ListChecks size={14} className="rz-task-icon" />
        <div className="rz-note-card-meta">
          <div className="rz-note-card-title">{task.label}</div>
          <div className="rz-note-card-sub">{relativeTime(task.updatedAt)}</div>
        </div>
      </div>
      <div className="rz-note-card-body">
        <div className="rz-task-reason">{task.reason}</div>
        {rows.length > 0 && (
          <ul className="rz-task-checks">
            {rows.map((r) => (
              <li key={r.id} className={r.done ? "done" : undefined}>
                {r.done ? <CircleCheck size={14} className="rz-task-mark" /> : <Circle size={14} className="rz-task-mark" />}
                <div className="rz-task-check">
                  <div className="rz-task-check-title">{r.title}</div>
                  {r.detail &&
                    (r.done ? (
                      <Markdown text={r.detail} sans className="rz-task-check-detail" />
                    ) : (
                      <div className="rz-task-check-detail">{r.detail}</div>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
