import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { X, Maximize, Minimize, BookOpen } from 'lucide-react'
import { useAuth } from '@/store/auth'
import { fold } from './overlay'
import { Portrait } from './cards/Portrait'
import type { Identity } from './cards/service'
import './folio.css'

type Page = { params: Record<string, string>; title: string; owner?: Identity }
export function Folio({
  page,
  opened,
  close,
  onBack,
}: {
  page: Page
  opened: boolean
  close: () => void
  onBack?: Ref<() => void>
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const folding = useRef(false)
  const ack = useRef<number | undefined>(undefined)
  const active = useRef(opened)
  active.current = opened
  const [ready, setReady] = useState(false),
    [full, expand] = useState(false),
    [failed, setFailed] = useState('')
  const setup = page.params.setup
  const url = '/desk.html?' + new URLSearchParams({ ...page.params, fold: '1' })
  const closeRef = useRef(close)
  closeRef.current = close
  const complete = useCallback(() => {
    clearTimeout(ack.current)
    if (!active.current) return
    active.current = false
    closeRef.current()
  }, [])
  useEffect(() => () => clearTimeout(ack.current), [])
  const retract = useCallback(
    async (approved = false) => {
      if (!active.current || folding.current) return
      folding.current = true
      const motion = await fold(layer.current)
      if (approved) {
        // Only an approved close may time out. A reloaded frame might never
        // acknowledge a finished animation, but a draft prompt must never expire.
        ack.current = window.setTimeout(complete, 1200)
        ref.current?.contentWindow?.postMessage({ type: 'office:finish' }, location.origin)
      } else {
        complete()
        motion?.cancel()
        folding.current = false
      }
    },
    [complete],
  )
  const exit = () => {
    if (setup || folding.current) return
    if (!ready || page.params.project) void retract()
    else ref.current?.contentWindow?.postMessage({ type: 'office:exit' }, location.origin)
  }
  const back = () => {
    if (!ready || !page.params.project) return exit()
    if (!folding.current) ref.current?.contentWindow?.postMessage({ type: 'office:back' }, location.origin)
  }
  useImperativeHandle(onBack, () => back)
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (e.origin !== location.origin || e.source !== ref.current?.contentWindow) return
      if (e.data?.type === 'office:ready') setReady(true)
      if (e.data?.type === 'office:error') setFailed(e.data.message || '连接失败')
      if (e.data?.type === 'office:auth') {
        void useAuth.getState().refresh()
        complete()
      }
      if (e.data?.type === 'office:approved') void retract(true)
      if (e.data?.type === 'office:close' && active.current) {
        if (folding.current) complete()
        else void retract()
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [retract, complete])
  useEffect(() => {
    if (!opened) {
      expand(false)
      return
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.isComposing && !e.repeat) back()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  })
  useEffect(() => {
    if (ready || failed) return
    const timer = window.setTimeout(() => setFailed('连接超时'), 15000)
    return () => clearTimeout(timer)
  }, [ready, failed])
  const workbench = !setup && !page.params.project
  return (
    <div
      ref={layer}
      className={'veil reading' + (opened ? '' : ' stored')}
      inert={!opened}
      onClick={(e) => {
        if (e.target === e.currentTarget) exit()
      }}
    >
      <section
        role="dialog"
        aria-label={page.title}
        className={'folio' + (full ? ' expanded' : '') + (workbench ? ' workbench' : '')}
      >
        <header>
          {workbench ? (
            <span className="monitor-trim" aria-hidden="true" />
          ) : (
            <>
              <BookOpen size={16} />
              <strong>{page.title}</strong>
            </>
          )}
          <button className="icon" aria-label={full ? '缩小' : '展开'} onClick={() => expand(!full)}>
            {full ? <Minimize size={17} /> : <Maximize size={17} />}
          </button>
          {!setup && (
            <button className="icon" aria-label="收起" onClick={exit}>
              <X size={20} />
            </button>
          )}
        </header>
        <iframe
          ref={ref}
          title={page.title}
          src={url}
          allow="microphone; clipboard-write"
          className={opened && ready ? 'revealed' : ''}
          style={{ visibility: opened && ready ? 'visible' : 'hidden' }}
        />
        {!ready && (
          <div className="opening" role="status">
            {failed ? (
              <button
                onClick={() => {
                  setFailed('')
                  ref.current!.src = url
                }}
              >
                {failed} · 重试
              </button>
            ) : (
              <div className="boot" aria-label={`正在打开${page.title}`}>
                {page.owner ? <Portrait look={page.owner.look} /> : <BookOpen size={40} />}
                {page.owner && <strong>{page.owner.name}</strong>}
                <i aria-hidden="true" />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
