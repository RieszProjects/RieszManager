import { Fragment, type ReactNode } from 'react'
import { useSessionSettings } from '../data/settings'
import { useRoster, type Person } from '../data'
import { Portrait } from './Portrait'
import { BrassClip, Monitor, Pencil, WindowPane } from './EmployeeArt'
import type { Identity } from './service'
import './employee.css'

const states = { busy: '工作中', waiting: '等待确认', idle: '空闲' }

type Props = {
  person: Person
  identity: Identity
  floor?: number
  affiliation?: string
  speaking?: boolean
  edit: () => void
  view: () => void
}

// Keep separators as text so copying a wrapped path or model ID preserves every character.
function Segments({ text }: { text: string }) {
  return text.split(/(?<=[/\\])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

// Keep the complete text in the disclosure, including when closed. Only the preview is clamped.
function Fold({ text, children }: { text: string; children: ReactNode }) {
  if (text.length <= 48) return children
  return (
    <details className="id-fold">
      <summary>{children}</summary>
    </details>
  )
}

function WorkFacts({ person, identity, floor }: Pick<Props, 'person' | 'identity' | 'floor'>) {
  const project = useRoster().projects.find((p) => p.id === person.project)
  return (
    <dl className="id-facts">
      {/* The unedited name of a session is already its full task title. */}
      {person.title !== identity.name && (
        <div className="id-task">
          <dt>任务</dt>
          <dd>
            <Fold text={person.title}>
              <span>{person.title}</span>
            </Fold>
          </dd>
        </div>
      )}
      <div className="id-project">
        <dt>所属项目</dt>
        <dd>
          <span>{project?.name || person.project}</span>
          {floor !== undefined && <strong>{floor} 楼</strong>}
        </dd>
      </div>
      <div className="id-left">
        <dt>工具</dt>
        <dd>{person.harness || '未报告'}</dd>
      </div>
      <div>
        <dt>模型</dt>
        <dd>
          <Segments text={person.model || '未报告'} />
        </dd>
      </div>
      <div className="id-left">
        <dt>推理强度</dt>
        <dd>{person.effort || '未报告'}</dd>
      </div>
      <div>
        <dt>访问权限</dt>
        <dd>{person.access || '未报告'}</dd>
      </div>
      <div className="id-path">
        <dt>工作目录</dt>
        <dd>
          <code>
            <Segments text={person.cwd || '未报告'} />
          </code>
        </dd>
      </div>
    </dl>
  )
}

function Employee({ person, identity, affiliation = '', floor, speaking, edit, view }: Props) {
  return (
    <section className="id-card id-employee">
      <BrassClip />
      <div className="id-details">
        <header className="id-summary" data-state={person.state}>
          <div className="id-window" data-speaking={speaking}>
            <WindowPane />
            <Portrait look={identity.look} />
            <i aria-hidden="true" />
          </div>
          <div>
            <div className="id-rank">
              <h2 data-intern={person.intern}>{person.intern ? '实习生' : '员工'}</h2>
              <span className="id-state">{states[person.state]}</span>
            </div>
            <Fold text={identity.name + affiliation}>
              <h3>
                {identity.name}
                {affiliation && <small>{affiliation}</small>}
              </h3>
            </Fold>
            <button onClick={edit}>
              <Pencil />
              编辑工牌
            </button>
          </div>
        </header>
        <WorkFacts person={person} identity={identity} floor={floor} />
      </div>
      <button className="primary" onClick={view}>
        <Monitor />
        查看屏幕{person.agent && ' · 只读'}
      </button>
    </section>
  )
}

// Native agents have read-only transcripts. Managed interns still have their own session settings.
function SessionCard(props: Props) {
  const person = useSessionSettings(props.person)
  return <Employee {...props} person={person} />
}

export function Colleague(props: Props) {
  const Card = props.person.agent ? Employee : SessionCard
  return <Card key={props.person.id} {...props} />
}
