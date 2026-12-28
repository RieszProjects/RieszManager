import { useEffect, useRef, useState } from "react";
import { AlarmClock, History, ListChecks, Monitor, Pencil, StickyNote } from "lucide-react";
import { api } from "@/api/client";
import type { SessionSummary, SessionState } from "@/api/types";
import { useHarnesses, useRouteTag } from "@/lib/harnesses";
import { effortLabel, PERMISSION_MODES } from "@/lib/format";
import { activity, ask, questions } from "./network";
import { Portrait, Panel } from "./Widgets";
import type { Avatar } from "./avatar";
import type { Person } from "./feed";

export type SessionPanel = "notes" | "tasks" | "schedule";
type Detail = { session: SessionSummary; state: SessionState };

function Details({ p }: { p: Person }) {
  const [detail, set] = useState<Detail>();
  const [error, fail] = useState(false);
  const all = useHarnesses();
  const tool = all.find((h) => h.id === p.harness);
  useEffect(() => {
    const ctrl = new AbortController();
    const load = () =>
      void api<Detail>("sessions/" + p.sessionId, { signal: ctrl.signal })
        .then((value) => {
          set(value);
          fail(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) fail(true);
        });
    load();
    const timer = setInterval(load, 15000);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, [p.sessionId, p.busy, p.waiting]);
  const state = detail?.state,
    s = detail?.session;
  const native = !!p.agentId;
  const model = native ? p.model : state?.model || s?.model || p.model;
  const effort = native ? p.effort : state?.effort || s?.effort || p.effort;
  const mode = native ? p.permissionMode : state?.permissionMode || s?.permissionMode || p.permissionMode;
  const permission =
    (state?.modes ?? tool?.modes)?.find((m) => m.id === mode)?.name ||
    PERMISSION_MODES.find((m) => m.value === mode)?.label;
  const route = useRouteTag(native ? p.api : state?.api || s?.api || p.api, p.harness);
  const before = s?.handoffFrom || p.handoffFrom;
  return (
    <>
      <dl className="facts">
        <dt>工具</dt>
        <dd>
          {tool?.name || p.harness}
          {route && " · " + route}
        </dd>
        <dt>模型</dt>
        <dd>{model || "未报告"}</dd>
        <dt>推理强度</dt>
        <dd>{effort ? effortLabel(effort) + " · " + effort : "未报告"}</dd>
        <dt>工作目录</dt>
        <dd>{p.cwd || (!native && s?.cwd) || (native && s?.cwd ? "主会话 · " + s.cwd : "未报告")}</dd>
        <dt>访问权限</dt>
        <dd>{mode ? (permission && mode !== permission ? permission + " · " + mode : mode) : "未报告"}</dd>
        {state?.taskStatus && (
          <>
            <dt>{native ? "主任务" : "任务"}</dt>
            <dd>{state.taskStatus.label}</dd>
          </>
        )}
      </dl>
      {error && <small role="alert">会话详情暂不可用</small>}
      {before && !native && <Handoffs first={before} />}
    </>
  );
}

export function Talk({
  data,
  avatar,
  close,
  watch,
  edit,
}: {
  data: Person;
  avatar: Avatar;
  close: () => void;
  watch: (panel?: SessionPanel) => void;
  edit: () => void;
}) {
  const [reply, set] = useState("");
  const [waiting, wait] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  return (
    <Panel title={data.intern ? "实习生" : "员工"} close={close} wide>
      <div className="line profile">
        <div className="photo">
          <Portrait avatar={avatar} size={98} />
        </div>
        <div className="bio">
          <button className="link" onClick={edit} aria-label="编辑工牌">
            <strong>{avatar.name}</strong>
            <Pencil size={15} />
          </button>
          {avatar.name !== data.title && <div className="topic">{data.title}</div>}
          <small>{activity(data)}</small>
        </div>
      </div>
      <Details p={data} />
      <div className="line session-actions">
        <button onClick={() => watch("notes")}>
          <StickyNote />
          {data.agentId ? "主会话便签" : "便签"}
        </button>
        <button onClick={() => watch("tasks")}>
          <ListChecks />
          验收清单
        </button>
        {!data.agentId && (
          <button onClick={() => watch("schedule")}>
            <AlarmClock />
            定时
          </button>
        )}
      </div>
      <button className="primary full" onClick={() => watch()}>
        <Monitor />
        {data.agentId ? "查看屏幕 · 只读" : "偷看屏幕"}
      </button>
      {(waiting || reply) && (
        <div className="reply" aria-live="polite">
          {waiting ? "…" : reply}
        </div>
      )}
      <div className="questions">
        {(Object.keys(questions) as (keyof typeof questions)[]).map((k) => (
          <button
            key={k}
            disabled={waiting}
            onClick={async () => {
              const ctrl = (controller.current = new AbortController());
              wait(true);
              try {
                set((await ask(data, avatar.name, k, ctrl.signal)).reply);
              } catch (e) {
                if (!ctrl.signal.aborted) set((e as Error).message);
              } finally {
                wait(false);
              }
            }}
          >
            {questions[k]}
          </button>
        ))}
      </div>
    </Panel>
  );
}

function Handoffs({ first }: { first: string }) {
  const [id, choose] = useState(first);
  const [history, set] = useState<SessionSummary[]>([]);
  const [error, fail] = useState("");
  const [loading, start] = useState(false);
  async function more() {
    start(true);
    fail("");
    try {
      const { session } = await api<Detail>("sessions/" + encodeURIComponent(id));
      set((prev) => [...prev, session]);
      const previous = session.handoffFrom;
      choose(previous && previous !== id && !history.some((row) => row.sessionId === previous) ? previous : "");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      start(false);
    }
  }
  return (
    <>
      {history.map((s) => (
        <div key={s.sessionId} className="topic">
          {s.title} · {s.harness || "Claude Code"} · {s.model}
        </div>
      ))}
      {id && (
        <button className="link" disabled={loading} onClick={more}>
          <History />
          {history.length ? "更早的交接" : "交接记录"}
        </button>
      )}
      {error && <small role="alert">{error}</small>}
    </>
  );
}
