import { Fragment, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { excerptFor, type Person } from '../data'
import { ask } from './service'
import './chat-aside.css'

const states = { busy: '工作中', waiting: '等待确认', idle: '空闲' }
const questions = ['你在做什么？', '进展怎么样？', '需要我帮忙吗？']
const limit = 400
type Props = { person: Person; name: string; replied: () => void; onBack?: Ref<() => void> }
type Turn = { question: string; reply: string }
type Prompt = { question: string; typed: boolean }
type Active = Prompt & ({ phase: 'consent' | 'pending' } | { phase: 'failed'; error: string })

// Put the current question before any quoted code fences. Preserve each 400-character
// question until redaction, so truncation cannot split an address or credential.
function followUp(question: string, turns: Turn[]) {
  if (!turns.length) return question
  const excerpt = (text: string) => Array.from(text).slice(0, 240).join('')
  const recent = turns.slice(-2).map(({ question, reply }) => `我问：${question}\n你答：${excerpt(reply)}`)
  return `本次问题：${question}\n\n此前的侧聊摘录，仅供参考：\n${recent.join('\n')}`
}

// The legacy flag covered only fixed prompts, without conversation history.
function hasConsent() {
  try {
    return sessionStorage.getItem('studio-ask') === 'sidechat-v1'
  } catch {
    return false
  }
}

function Consent({ allow, cancel }: { allow: () => void; cancel: () => void }) {
  const notice = useRef<HTMLDivElement>(null)
  // Repeated Enter after sending must not activate either choice.
  useLayoutEffect(() => notice.current?.focus({ preventScroll: true }), [])
  return (
    <div className="sc-notice" role="group" aria-label="侧聊授权" tabIndex={-1} ref={notice}>
      <strong>
        <svg aria-hidden="true" width="16" height="18" viewBox="0 0 8 9" shapeRendering="crispEdges">
          <path fill="currentColor" d="M1 4V1h1V0h4v1h1v3h1v5H0V4zm1 0h4V1H2z" fillRule="evenodd" />
          <path fill="#efbc68" d="M1 5h6v3H1z" />
          <path fill="currentColor" d="M3 6h2v2H3z" />
        </svg>
        允许发送给 DeepSeek 吗？
      </strong>
      本标签页会发送问题、员工姓名、任务标题、状态和最近回复摘录。追问附上与该员工最近两轮的侧聊摘录。侧聊不会写入工作会话。
      <div>
        <button onClick={cancel}>取消</button>
        <button className="primary" onClick={allow}>
          允许并提问
        </button>
      </div>
    </div>
  )
}

function QuickNotes({ open, toggle }: { open: boolean; toggle: () => void }) {
  const label = open ? '收起快捷提问' : '展开快捷提问'
  return (
    <button className="sc-toggle" aria-label={label} title={label} aria-expanded={open} onClick={toggle}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" shapeRendering="crispEdges">
        <path fill="#9d682e" d="M1 3h2V1h8v8H9v2H1z" />
        <path fill="#f1bf70" d="M4 2h6v6H4z" />
        <path fill="currentColor" d="M1 3h8v6H8v1H7v1H1z" />
        <path fill="#ffefc1" d="M2 4h6v4H6v2H2z" />
        <path fill="currentColor" d="M3 5h4v1H3zm0 2h2v1H3z" />
      </svg>
    </button>
  )
}

function Plane() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" shapeRendering="crispEdges">
      <path fill="#fff5cc" d="M1 5h2V4h2V3h2V2h2V1h2v3h-1v3H9v3H7V9H6V8H5v2H4V7H3V6H1z" />
      <path fill="#dea952" d="M4 7h1V6h1V5h1V4h1V3h1v2H8v1H7v1H6v1H5v2H4z" />
    </svg>
  )
}

export function ChatAside(props: Props) {
  return <Conversation key={props.person.id} {...props} />
}

function Conversation({ person, name, replied, onBack }: Props) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [notesOpen, setNotesOpen] = useState(true)
  const [active, setActive] = useState<Active>()
  const request = useRef<AbortController | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const length = Array.from(draft).length
  const locked = active?.phase === 'pending' || active?.phase === 'consent'

  useImperativeHandle(locked ? onBack : undefined, () => cancel)
  useLayoutEffect(() => () => request.current?.abort(), [])
  useLayoutEffect(() => {
    const node = log.current
    if (!node) return
    // Start long replies and privacy notices at the top. Keep short actions in view.
    const last = node.lastElementChild
    const readFromStart = !active || active.phase === 'consent'
    node.scrollTop = readFromStart && last instanceof HTMLElement ? last.offsetTop - 6 : node.scrollHeight
  }, [active, turns])

  function cancel() {
    request.current?.abort()
    request.current = null
    setActive(undefined)
  }

  async function send({ question, typed }: Prompt) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setActive({ phase: 'pending', question, typed })
    try {
      const excerpt = await excerptFor(person, signal)
      if (signal.aborted) return
      const reply = await ask(
        {
          question: followUp(question, turns),
          name,
          title: person.title,
          status: states[person.state],
          excerpt,
        },
        signal,
      )
      if (signal.aborted) return
      replied()
      setTurns([...turns, { question, reply }])
      setNotesOpen(false)
      if (typed) setDraft('')
      setActive(undefined)
    } catch (err) {
      if (!signal.aborted) {
        const error = err instanceof Error ? err.message : '提问失败，请重试'
        setActive({ phase: 'failed', question, typed, error })
      }
    } finally {
      // A cancelled excerpt lookup can finish after a new request has started.
      if (request.current === controller) request.current = null
    }
  }

  function submit(question = draft.trim(), typed = true) {
    if (!question || locked || (typed && length > limit)) return
    if (hasConsent()) void send({ question, typed })
    else setActive({ phase: 'consent', question, typed })
  }

  return (
    <aside className="sidechat" aria-label={`与${name}侧聊`}>
      <div className="sc-log" role="log" aria-label="侧聊记录" ref={log}>
        {turns.map(({ question, reply }, i) => (
          <Fragment key={i}>
            <div className="sc-bubble sc-mine">{question}</div>
            <div className="sc-bubble sc-theirs">{reply}</div>
          </Fragment>
        ))}
        {active && <div className="sc-bubble sc-mine">{active.question}</div>}
        {active?.phase === 'consent' && (
          <Consent
            cancel={cancel}
            allow={() => {
              try {
                sessionStorage.setItem('studio-ask', 'sidechat-v1')
              } catch {
                // With storage disabled this approval applies to one request only.
              }
              void send(active)
            }}
          />
        )}
        {active?.phase === 'pending' && (
          <div className="sc-bubble sc-theirs sc-progress">
            <span role="status" aria-label="正在回答">
              <i />
              <i />
              <i />
            </span>
            <button onClick={cancel}>取消</button>
          </div>
        )}
        {active?.phase === 'failed' && (
          <div className="sc-bubble sc-theirs sc-progress" role="alert">
            {active.error}
            <button onClick={() => submit(active.question, active.typed)}>重试</button>
          </div>
        )}
      </div>
      {notesOpen && !locked && (
        <div className="sc-choices">
          {questions.map((q) => (
            <button key={q} onClick={() => submit(q, false)}>
              {q}
            </button>
          ))}
        </div>
      )}
      <div className="sc-entry" hidden={active?.phase === 'consent'}>
        {turns.length > 0 && !locked && <QuickNotes open={notesOpen} toggle={() => setNotesOpen(!notesOpen)} />}
        <textarea
          rows={1}
          aria-label="侧聊问题"
          placeholder={locked ? '正在回答…' : '聊点什么？'}
          readOnly={locked}
          value={locked && active?.typed ? '' : draft}
          autoComplete="off"
          aria-invalid={length > limit}
          onChange={(e) => {
            setDraft(e.target.value)
            if (active) setActive(undefined)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
            e.preventDefault()
            if (!e.repeat) submit()
          }}
        />
        {!locked && length >= limit - 20 && (
          <small>
            {length}/{limit}
          </small>
        )}
        <button
          className="sc-send"
          aria-label="发送"
          disabled={locked || !draft.trim() || length > limit}
          onClick={() => submit()}
        >
          <Plane />
        </button>
      </div>
    </aside>
  )
}
