import { useEffect, useRef, useState } from 'react'
import { IdCard, Monitor, Pencil } from 'lucide-react'
import { useSessionSettings } from '../data/settings'
import { excerptFor, useRoster, type Person } from '../data'
import { Badge } from './Badge'
import { Portrait } from './Portrait'
import { ask, type Identity } from './service'

const states = { busy: '工作中', waiting: '等待确认', idle: '空闲' }
const questions = ['你在做什么？', '进展怎么样？', '需要我帮忙吗？']

type Props = {
  person: Person
  identity: Identity
  askEnabled: boolean
  save: (value: Identity) => Promise<void>
  view: () => void
}

function QuickAsk({ person, name }: { person: Person; name: string }) {
  const [pending, setPending] = useState('')
  const [consent, confirm] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function send(question: string) {
    if (request.current) return
    request.current = new AbortController()
    const { signal } = request.current
    setPending(question)
    setReply('')
    setError('')
    try {
      const excerpt = await excerptFor(person)
      if (signal.aborted) return
      const answer = await ask({ question, name, title: person.title, status: states[person.state], excerpt }, signal)
      if (!signal.aborted) setReply(answer)
    } catch (err) {
      if (!signal.aborted) setError(err instanceof Error ? err.message : '提问失败，请重试')
    } finally {
      request.current = null
      if (!signal.aborted) setPending('')
    }
  }

  return (
    <div className="id-ask">
      <div className="id-questions">
        {questions.map((q) => (
          <button
            key={q}
            disabled={!!pending}
            onClick={() => (sessionStorage.getItem('studio-ask') ? void send(q) : confirm(q))}
          >
            {pending === q ? '正在回答…' : q}
          </button>
        ))}
      </div>
      {consent && (
        <div className="id-consent">
          <p>允许本标签页内将姓名、任务标题、状态和最近回复的摘录发给 DeepSeek？</p>
          <div className="id-actions">
            <button onClick={() => confirm('')}>取消</button>
            <button
              className="primary"
              onClick={() => {
                sessionStorage.setItem('studio-ask', '1')
                confirm('')
                void send(consent)
              }}
            >
              允许并提问
            </button>
          </div>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {reply && (
        <div className="id-reply" role="status">
          {reply}
        </div>
      )}
    </div>
  )
}

function Employee({ person, identity, askEnabled, save, view }: Props) {
  const project = useRoster().projects.find((p) => p.id === person.project)
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <Badge
        initial={identity}
        cancel={() => setEditing(false)}
        save={async (value) => {
          await save(value)
          setEditing(false)
        }}
      />
    )

  return (
    <section className="id-card">
      <h2 className="id-heading">
        <IdCard size={22} />
        {person.intern ? '实习生' : '员工'}
      </h2>
      <div className="id-summary">
        <div className="id-photo">
          <Portrait look={identity.look} />
        </div>
        <div>
          <span className="id-state" data-state={person.state}>
            {states[person.state]}
          </span>
          <h3>{identity.name}</h3>
          <button className="icon" onClick={() => setEditing(true)}>
            <Pencil size={15} />
            编辑工牌
          </button>
        </div>
      </div>
      <dl className="id-facts">
        {person.title !== identity.name && (
          <>
            <dt>任务</dt>
            <dd>{person.title}</dd>
          </>
        )}
        <dt>所属项目</dt>
        <dd>{project?.name || person.project}</dd>
        <dt>工具</dt>
        <dd>{person.harness || '未报告'}</dd>
        <dt>模型</dt>
        <dd>{person.model || '未报告'}</dd>
        <dt>推理强度</dt>
        <dd>{person.effort || '未报告'}</dd>
        <dt>工作目录</dt>
        <dd>
          <code>{person.cwd || '未报告'}</code>
        </dd>
        <dt>访问权限</dt>
        <dd>{person.access || '未报告'}</dd>
      </dl>
      <button className="primary" onClick={view}>
        <Monitor size={18} />
        查看屏幕{person.agent && ' · 只读'}
      </button>
      {askEnabled && <QuickAsk person={person} name={identity.name} />}
    </section>
  )
}

function SessionCard(props: Props) {
  const person = useSessionSettings(props.person)
  return <Employee {...props} person={person} />
}

export function Colleague(props: Props) {
  const Card = props.person.agent ? Employee : SessionCard
  return <Card key={props.person.id} {...props} />
}
