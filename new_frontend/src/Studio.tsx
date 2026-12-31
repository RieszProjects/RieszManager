import { Register } from './world/register'
import { Atlas } from './map/Atlas'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useAuth } from '@/store/auth'
import { Badge, Colleague, type Profile } from './cards'
import { useProfile } from './cards/useProfile'
import { useRoster } from './data'
import { Folio } from './Folio'
import { Indicators, useCaption } from './Indicators'
import { Journal } from './journal'
import { affiliation, displayName, identity } from './world/identity'
import { addressOf } from './world/address'
import type { Plan } from './world/plan'
import { Play, type Event } from './world/play'
import { Stage } from './Stage'
import { usePanels } from './overlay'
import { ChatAside } from './cards/ChatAside'
import { Sound } from './sound'
import { useVisit } from './useVisit'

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
  const { info, error, refresh, save } = useProfile()
  const { panel, stack, show, pop, close, layer, inner } = usePanels()
  const [selected, select] = useState('')
  const [speaking, speak] = useState(false)
  useEffect(() => {
    if (!speaking) return
    const end = setTimeout(() => speak(false), 600)
    return () => clearTimeout(end)
  }, [speaking])
  const [page, setPage] = useState<Record<string, string>>(),
    [project, zone] = useState('')
  const [title, setTitle] = useCaption(2300)
  const [finding, found] = useCaption(2600)
  const [sound] = useState(() => new Sound()),
    [enabled, enable] = useState(sound.enabled)
  const send = useRef<(e: Event) => void>(() => {})
  const [register] = useState(() => (auth.username ? new Register(auth.username) : undefined))
  const [game] = useState(() => new Play((e) => send.current(e)))
  const [plan, setPlan] = useState<Plan>()
  const person = roster.people.find((p) => p.id === selected)
  const first = !info?.player
  const loading = !info || !plan
  const open = (next: Record<string, string>) => {
    setPage(next)
    show('desk')
  }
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
    game.sync(roster.projects, roster.people, register)
    setPlan(game.plan)
  }, [game, register, roster.projects, roster.people, roster.loading, roster.error])
  useVisit(game, auth.username, !loading && !first && roster.projects.length > 0)
  useEffect(() => {
    if ((panel === 'person' || panel === 'edit') && !person) {
      pop()
      return
    }
  }, [panel, person, pop])
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (e.data?.type !== 'rz-open' || typeof e.data.url !== 'string') return
      const next = pushed(e.data.url)
      if (next && !panel) open(next)
    }
    navigator.serviceWorker?.addEventListener('message', receive)
    return () => navigator.serviceWorker?.removeEventListener('message', receive)
  }, [panel])
  const saveBadge = async (patch: Partial<Profile>) => {
    const editor = layer.current
    await save(patch)
    if (!first && editor && layer.current === editor) await close()
  }
  const create = (id: string) => open({ new: id })
  const home = () => open({ home: '1' })
  send.current = (e) => {
    switch (e.type) {
      case 'area':
        zone(e.project)
        setTitle(e.passing ? '' : e.label)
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
        if (!info?.stamps?.includes(e.kind)) void save({ stamps: [e.kind] }).catch((err) => found(err.message))
        break
      default:
        show(e.type)
    }
    sound.tap('paper')
  }
  const overlay = loading ? 'loading' : first ? 'badge' : panel
  const active = info ?? blank
  const name = (p: (typeof roster.people)[number]) => displayName(p, active, game.life.staff)
  // Indexing the hidden file tree also runs the workspace bundle on the
  // main thread. Wait for a pause in travel. Opening a cabinet is immediate.
  const [archive, preload] = useState('')
  useEffect(() => {
    if (!project || archive === project || panel || loading || first) return
    let timer: number
    let travel = game.hero.travel
    function whenStill() {
      const hero = game.hero
      if (!hero.path.length && hero.travel === travel && !document.hidden) preload(project)
      else {
        travel = hero.travel
        timer = window.setTimeout(whenStill, 600)
      }
    }
    timer = window.setTimeout(whenStill, 750)
    return () => clearTimeout(timer)
  }, [game, project, archive, panel, loading, first])
  const currentProject = roster.projects.find((p) => p.id === (panel === 'files' ? project : archive))
  useEffect(() => {
    if (panel === 'files' && !currentProject) pop()
  }, [panel, currentProject, pop])
  const who = person ? identity(person, active) : undefined
  const seat = person && plan?.seats.get(person.id)
  const multilevel = person && (plan?.byProject.get(person.project)?.total ?? 1) > 1
  const badge = overlay === 'badge' || overlay === 'edit'
  const cardVisible = overlay === 'person'
  return (
    <>
      <Stage game={game} profile={active} overlay={overlay} />
      {!overlay && (
        <Indicators
          title={title}
          finding={finding}
          pending={roster.people.filter((p) => p.state === 'waiting').length}
          online={roster.online}
          open={() => game.emit({ type: 'journal' })}
        />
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
          {overlay === 'atlas' && <Atlas game={game} layer={layer} back={inner} close={close} />}
          {stack.includes('journal') && (
            <div
              className={'veil book-sheet' + (overlay === 'journal' ? '' : ' covered')}
              ref={overlay === 'journal' ? layer : null}
              inert={overlay !== 'journal'}
              onClick={(e) => {
                if (e.target === e.currentTarget) close()
              }}
            >
              <Journal
                plan={plan}
                position={game.hero}
                staff={game.life.staff}
                people={roster.people}
                name={name}
                look={(p) => identity(p, active).look}
                stamps={active.stamps ?? []}
                sound={enabled}
                toggle={() => {
                  sound.toggle()
                  enable(sound.enabled)
                }}
                contact={(id) => game.emit({ type: 'person', id })}
                go={(dest) => {
                  // The roster may change before the journal finishes closing.
                  const target = typeof dest === 'string' ? dest : addressOf(game.plan, dest)
                  void close().then((closed) => {
                    if (closed) game.point(target)
                  })
                }}
                badge={() => show('badge')}
                home={home}
                create={create}
                logout={() => void auth.logout()}
                close={close}
              />
            </div>
          )}
          {stack.includes('person') && person && who && (
            <div
              className={'veil person' + (cardVisible ? '' : ' covered')}
              ref={cardVisible ? layer : null}
              inert={!cardVisible}
              onClick={(e) => {
                if (e.target === e.currentTarget) void close()
              }}
            >
              {info.askEnabled && (
                <ChatAside
                  onBack={cardVisible ? inner : undefined}
                  person={person}
                  name={who.name}
                  replied={() => speak(true)}
                />
              )}
              <section role="dialog" aria-label={who.name} className="card">
                <button className="icon dismiss" aria-label="关闭" onClick={close}>
                  <X size={19} />
                </button>
                <Colleague
                  person={person}
                  identity={who}
                  affiliation={affiliation(person, game.life.staff)}
                  floor={multilevel ? seat?.level : undefined}
                  speaking={speaking}
                  edit={() => show('edit')}
                  view={() =>
                    open({
                      session: person.session,
                      ...(person.agent
                        ? { agent: person.agent, title: person.title, tool: person.tool ?? '' }
                        : {}),
                    })
                  }
                />
              </section>
            </div>
          )}
          {badge && (
            <div
              className="veil badge"
              ref={layer}
              onClick={(e) => {
                if (!first && e.target === e.currentTarget) void close()
              }}
            >
              <section role="dialog" className="card">
                {!first && (
                  <button className="icon dismiss" aria-label="关闭" onClick={close}>
                    <X size={19} />
                  </button>
                )}
                {overlay === 'edit' && person && who ? (
                  <Badge
                    colleague
                    initial={who}
                    cancel={close}
                    save={(value) => saveBadge({ people: { [person.id]: value } })}
                  />
                ) : (
                  <Badge
                    initial={info.player ?? { name: auth.username ?? '', look: '14310111' }}
                    save={(player) => saveBadge({ player })}
                  />
                )}
              </section>
            </div>
          )}
          {currentProject && (
            <Folio
              key={currentProject.id}
              page={{ title: '档案卷宗', params: { project: currentProject.id } }}
              opened={panel === 'files'}
              close={pop}
              onBack={panel === 'files' ? inner : undefined}
            />
          )}
          {panel === 'desk' && page && (
            <Folio
              page={{ title: '工作台', params: page, owner: stack.includes('person') ? who : undefined }}
              opened
              close={pop}
              onBack={inner}
            />
          )}
        </>
      )}
    </>
  )
}
