/**
 * A session's task status and its acceptance standards, kept by the agent with the riesz task tools
 * (runner/riesz_runner/task_status.py). Read-only here.
 *
 * The standards are general: the agent answers every one of them each time it marks a task done. So they are
 * shown open while it works, and with the answers of its latest "done" once it has finished.
 */
import { Circle, CircleCheck, ListChecks } from "lucide-react";
import type { TaskStatusInfo } from "@/api/types";
import { Markdown } from "@/components/Markdown";
import { relativeTime } from "@/lib/format";

interface Row {
  id: string;
  title: string;
  detail: string;
  done: boolean;
}

export function TaskPanel({ task }: { task: TaskStatusInfo }) {
  const rows: Row[] =
    task.status === "completed"
      ? (task.checklistCompletions ?? []).map((c) => ({ id: c.id, title: c.title, detail: c.how, done: true }))
      : (task.checklist ?? []).map((it) => ({ id: it.id, title: it.title, detail: it.description, done: false }));
  return (
    <section className={`rz-task-panel status-${task.status}`} aria-label="任务">
      <div className="rz-task-head">
        <ListChecks size={15} className="rz-task-icon" />
        <span className="rz-task-label">{task.label}</span>
        <span className="rz-spacer" />
        <span className="rz-task-time">{relativeTime(task.updatedAt)}</span>
      </div>
      <div className="rz-task-reason">{task.reason}</div>
      {rows.length > 0 && (
        <>
          <div className="rz-task-section">验收标准</div>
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
        </>
      )}
    </section>
  );
}
