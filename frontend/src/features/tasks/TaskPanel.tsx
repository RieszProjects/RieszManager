/**
 * A session's task status and its acceptance standards, kept by the agent with the riesz task tools
 * (runner/riesz_runner/task_status.py). Read-only here.
 *
 * The standards are general: the agent answers every one of them each time it marks a task done. The panel always
 * lists the current standards (they may change after a task is done), each with what it requires; when the task is
 * done, a standard answered at that time also shows the answer in its own block. One added since has none yet.
 * Before the agent declares a status, the panel holds just the standards.
 */
import { Circle, CircleCheck, ListChecks } from "lucide-react";
import type { TaskChecklistItem, TaskStatusInfo } from "@/api/types";
import { Markdown } from "@/components/Markdown";
import { relativeTime } from "@/lib/format";

interface Row {
  id: string;
  title: string;
  /** What the standard requires (its own description). */
  requirement: string;
  /** How the agent said the work met it when it last marked the task done; null: not answered then. */
  answer: string | null;
}

export function TaskPanel({ task, checklist }: { task: TaskStatusInfo | null; checklist: TaskChecklistItem[] }) {
  const answers = new Map(task?.status === "completed" ? (task.checklistCompletions ?? []).map((c) => [c.id, c.how]) : []);
  const rows: Row[] = checklist.map((it) => ({
    id: it.id, title: it.title, requirement: it.description, answer: answers.get(it.id) ?? null,
  }));
  return (
    <section className={`rz-task-panel${task ? ` status-${task.status}` : ""}`} aria-label="任务">
      {task && (
        <>
          <div className="rz-task-head">
            <ListChecks size={15} className="rz-task-icon" />
            <span className="rz-task-label">{task.label}</span>
            <span className="rz-spacer" />
            <span className="rz-task-time">{relativeTime(task.updatedAt)}</span>
          </div>
          <div className="rz-task-reason">{task.reason}</div>
        </>
      )}
      {rows.length > 0 && (
        <>
          <div className="rz-task-section">验收标准</div>
          <ul className="rz-task-checks">
            {rows.map((r) => (
              <li key={r.id} className={r.answer !== null ? "done" : undefined}>
                {r.answer !== null ? <CircleCheck size={14} className="rz-task-mark" /> : <Circle size={14} className="rz-task-mark" />}
                <div className="rz-task-check">
                  <div className="rz-task-check-title">{r.title}</div>
                  {r.requirement && <div className="rz-task-check-req">{r.requirement}</div>}
                  {r.answer !== null && (
                    <div className="rz-task-answer">
                      <div className="rz-task-answer-label">本次说明</div>
                      <Markdown text={r.answer} sans className="rz-task-answer-text" />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
