import { useEffect, useRef, useState } from 'react'
import { X, Maximize, Minimize, BookOpen } from 'lucide-react'
import { useAuth } from '@/store/auth'
type Page = { params: Record<string, string>; title: string }
export function Folio({ page, opened, close }: { page: Page; opened: boolean; close: () => void }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false),
    [full, expand] = useState(false),
    [failed, setFailed] = useState('')
  const setup = page.params.setup
  const url = '/desk.html?' + new URLSearchParams(page.params)
  const closeRef = useRef(close)
  closeRef.current = close
  const exit = () => {
    if (setup) return
    if (!ready || page.params.project) closeRef.current()
    else ref.current?.contentWindow?.postMessage({ type: 'office:exit' }, location.origin)
  }
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (e.origin !== location.origin || e.source !== ref.current?.contentWindow) return
      if (e.data?.type === 'office:ready') setReady(true)
      if (e.data?.type === 'office:error') setFailed(e.data.message || '连接失败')
      if (e.data?.type === 'office:auth') {
        void useAuth.getState().refresh()
        closeRef.current()
      }
      if (e.data?.type === 'office:close') closeRef.current()
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  useEffect(() => {
    if (!opened) {
      expand(false)
      return
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.isComposing) exit()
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
          {!workbench && (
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
          style={{ visibility: opened && ready ? 'visible' : 'hidden' }}
        />
        {!ready && (
          <div className="opening">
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
              <BookOpen size={32} />
            )}
          </div>
        )}
      </section>
    </div>
  )
}
