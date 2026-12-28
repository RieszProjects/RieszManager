import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X, WifiOff } from 'lucide-react'
import { useAuth } from '@/store/auth'
import { Badge, Colleague, profile, type Profile } from './cards'
import { useRoster } from './data'
import { Folio } from './Folio'
import { Bag, Journal } from './journal'
import { identity } from './world/life'
import { Play, type Event } from './world/play'
import { Stage } from './Stage'
import { useOverlayBack } from './overlay'
import { Sound } from './sound'

type Panel = 'journal' | 'person' | 'badge' | 'desk' | 'files' | ''
const blank: Profile = { askEnabled: false }
function pushed(url: string) {
  const link = new URL(url, location.origin)
  if (link.origin !== location.origin) return
  const session = link.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)$/)?.[1]
  if (session) return { session }
}
export function Studio() {
  const auth = useAuth(),
    roster = useRoster()
  const [info, setInfo] = useState<Profile>(),
    [error, setError] = useState('')
  const [panel, show] = useState<Panel>(''),
    [selected, select] = useState('')
  const [page, setPage] = useState<Record<string, string>>(),
    [project, zone] = useState('')
  const [title, setTitle] = useState(''),
    [finding, found] = useState('')
  const [sound] = useState(() => new Sound()),
    [enabled, enable] = useState(sound.enabled)
  const send = useRef<(e: Event) => void>(() => {})
  const [game] = useState(() => new Play((e) => send.current(e)))
  const [started, begin] = useState(false)
  const person = roster.people.find((p) => p.id === selected)
  const first = !info?.player
  const loading = !info || !started
  const close = useCallback(() => show(''), [])
  useOverlayBack(!!panel && panel !== 'desk', close)
  const open = (next: Record<string, string>) => {
    setPage(next)
    show('desk')
  }
  const refresh = useCallback(async () => {
    setError('')
    try {
      setInfo(await profile())
    } catch (e) {
      setError((e as Error).message)
      void useAuth.getState().refresh()
    }
  }, [])
  useEffect(() => {
    void refresh()
    return () => {
      sessionStorage.removeItem('studio-ask')
    }
  }, [refresh])
  useEffect(() => {
    window.addEventListener('pointerdown', sound.start)
    window.addEventListener('keydown', sound.start)
    document.addEventListener('visibilitychange', sound.visibility)
    return () => {
      window.removeEventListener('pointerdown', sound.start)
      window.removeEventListener('keydown', sound.start)
      document.removeEventListener('visibilitychange', sound.visibility)
      sound.destroy()
    }
  }, [sound])
  useLayoutEffect(() => {
    if (roster.loading || (roster.error && !roster.projects.length)) return
    game.sync(roster.projects, roster.people)
    begin(true)
  }, [game, roster.projects, roster.people, roster.loading, roster.error])
  useEffect(() => {
    if (panel === 'person' && !person) close()
    if (!panel || panel === 'desk' || panel === 'files') return
    const escape = (e: KeyboardEvent) => {
      if (e.isComposing || e.target instanceof HTMLInputElement) return
      if (e.key === 'Escape' || (panel === 'journal' && e.key.toLowerCase() === 'm')) close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [panel, person, close])
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (e.data?.type !== 'rz-open' || typeof e.data.url !== 'string') return
      const next = pushed(e.data.url)
      if (next && !panel) open(next)
    }
    navigator.serviceWorker?.addEventListener('message', receive)
    return () => navigator.serviceWorker?.removeEventListener('message', receive)
  }, [panel])
  useEffect(() => {
    const t = setTimeout(() => setTitle(''), 2300)
    return () => clearTimeout(t)
  }, [title])
  useEffect(() => {
    const t = setTimeout(() => found(''), 2600)
    return () => clearTimeout(t)
  }, [finding])
  const save = async (patch: Partial<Profile>) => {
    const merged = await profile(patch)
    setInfo((prev) => ({
      ...prev,
      ...merged,
      people: { ...prev?.people, ...merged.people },
      stamps: [...new Set([...(prev?.stamps ?? []), ...(merged.stamps ?? [])])],
    }))
  }
  const create = (id: string) => open({ new: id })
  const home = () => open({ home: '1' })
  send.current = (e) => {
    switch (e.type) {
      case 'area':
        zone(e.project)
        if (!game.hero.path.length || Math.abs(game.hero.path.at(-1)!.x - game.hero.x) < 288) setTitle(e.label)
        return
      case 'person':
        select(e.id)
        show('person')
        break
      case 'sound':
        sound.tap(e.kind)
        return
      case 'home':
        home()
        break
      case 'new':
        create(e.project)
        break
      case 'files':
        zone(e.project)
        preload(e.project)
        show('files')
        break
      case 'notice':
        found(e.label)
        return
      case 'discover':
        found(e.label)
        if (!info?.stamps?.includes(e.kind)) void save({ stamps: [e.kind] }).catch((err) => found(err.message))
        break
      default:
        show(e.type)
    }
    sound.tap('paper')
  }
  const overlay = loading ? 'loading' : first ? 'badge' : panel
  const active = info ?? blank
  const name = (p: (typeof roster.people)[number]) => identity(p, active).name
  // Let a quick pass through the corridor finish before loading another file tree.
  const [archive, preload] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => preload(project), 380)
    return () => clearTimeout(timer)
  }, [project])
  const currentProject = roster.projects.find((p) => p.id === (panel === 'files' ? project : archive))
  const desk = panel === 'desk'
  return (
    <>
      <Stage game={game} profile={active} overlay={overlay} />
      {!overlay && (
        <>
          <Bag
            count={roster.people.filter((p) => p.state === 'waiting').length}
            open={() => game.emit({ type: 'journal' })}
          />
          {!roster.online && (
            <span className="offline" title="正在重连">
              <WifiOff />
            </span>
          )}
          {title && (
            <div className="title" key={title}>
              {title}
            </div>
          )}
          {finding && (
            <div className="finding" role="status">
              {finding}
            </div>
          )}
        </>
      )}
      {loading ? (
        <div className="veil">
          {error || roster.error ? (
            <button onClick={refresh}>{error || roster.error} · 重试</button>
          ) : (
            <div className="title">常青事务所</div>
          )}
        </div>
      ) : (
        <>
          {overlay === 'journal' && (
            <div
              className="veil"
              onClick={(e) => {
                if (e.target === e.currentTarget) close()
              }}
            >
              <Journal
                plan={game.plan}
                position={game.hero}
                people={roster.people}
                name={name}
                stamps={active.stamps ?? []}
                sound={enabled}
                toggle={() => {
                  sound.toggle()
                  enable(sound.enabled)
                }}
                contact={(id) => game.emit({ type: 'person', id })}
                go={(dest) => {
                  close()
                  game.go(dest)
                }}
                badge={() => show('badge')}
                home={home}
                create={create}
                logout={() => void auth.logout()}
                close={close}
              />
            </div>
          )}
          {(overlay === 'badge' || overlay === 'person') && (
            <div
              className={'veil ' + overlay}
              onClick={(e) => {
                if (!first && e.target === e.currentTarget) close()
              }}
            >
              <section role="dialog" className="card">
                {!first && (
                  <button className="icon dismiss" aria-label="关闭" onClick={close}>
                    <X size={19} />
                  </button>
                )}
                {overlay === 'badge' ? (
                  <Badge
                    initial={info.player ?? { name: auth.username ?? '', look: '14310111' }}
                    save={async (player) => {
                      await save({ player })
                      close()
                    }}
                  />
                ) : (
                  person && (
                    <Colleague
                      person={person}
                      identity={identity(person, info)}
                      askEnabled={info.askEnabled}
                      save={(value) => save({ people: { [person.id]: value } })}
                      view={() =>
                        open({
                          session: person.session,
                          ...(person.agent
                            ? { agent: person.agent, title: person.title, tool: person.tool ?? '' }
                            : {}),
                        })
                      }
                    />
                  )
                )}
              </section>
            </div>
          )}
          {currentProject && (
            <Folio
              key={currentProject.id}
              page={{ title: '档案卷宗', params: { project: currentProject.id } }}
              opened={panel === 'files'}
              close={close}
            />
          )}
          {desk && page && <Folio page={{ title: '工作台', params: page }} opened close={close} />}
        </>
      )}
    </>
  )
}
