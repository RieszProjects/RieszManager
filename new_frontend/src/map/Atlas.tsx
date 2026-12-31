import { useEffect, useRef, useState, type Ref } from 'react'
import { ArrowLeft, ChevronRight, Layers, MapPin, Search, X } from 'lucide-react'
import { Crest } from '../journal/Crest'
import { Segments } from '../Segments'
import type { Address } from '../world/address'
import type { Play } from '../world/play'
import { wingOn, type Wing } from '../world/plan'
import { Survey } from './Survey'
import { useView } from './useView'
import './atlas.css'
import './survey.css'

type Props = {
  game: Play
  layer: Ref<HTMLDivElement>
  back: { current: (() => void) | null }
  close: () => Promise<boolean>
}

export function Atlas({ game, layer, back, close }: Props) {
  const [query, search] = useState('')
  const [chosen, choose] = useState<string>()
  const { plan } = game
  const view = useView(plan)
  const selected = chosen === undefined ? undefined : plan.byProject.get(chosen)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const value = query.trim().toLowerCase()
  const names = new Set<string>(),
    sameNames = new Set<string>()
  const matches = new Set<Wing>()
  for (const wing of plan.wings) {
    const { project } = wing
    if (names.has(project.name)) sameNames.add(project.name)
    names.add(project.name)
    if (!value || [project.name, project.path].some((s) => s.toLowerCase().includes(value))) matches.add(wing)
  }
  function dismiss() {
    if (selected) choose(undefined)
    else search('')
    input.current?.blur()
    trigger.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!query && !selected) return
    back.current = dismiss
    return () => {
      back.current = null
    }
  }, [query, selected, back])
  function floors(wing: Wing) {
    choose(wing.project.id)
    input.current?.blur()
  }
  async function visit(address: Address) {
    if (!(await close())) return
    if (!game.arrive(address, !matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      game.emit({ type: 'notice', label: '地点已变更' })
      return
    }
    game.emit({ type: 'sound', kind: 'door' })
  }
  function office(wing: Wing) {
    void visit({ project: wing.project.id, level: wing.level, room: 'work', dx: 0, dy: 0 })
  }
  const backToMap = !!query || !!selected
  return (
    <div
      ref={layer}
      className="veil atlas-sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) void close()
      }}
    >
      <section className="atlas" data-search={!!query} role="dialog" aria-modal="true" aria-label="园区总图">
        <header>
          <button
            className="icon atlas-heading"
            autoFocus
            ref={trigger}
            aria-label={backToMap ? '返回总图' : '查找办公室'}
            onClick={() => (backToMap ? dismiss() : input.current?.focus())}
          >
            {backToMap ? (
              <ArrowLeft size={19} />
            ) : (
              <span aria-hidden className="windrose">
                ✥
              </span>
            )}
            <span>{backToMap ? '总图' : '园区总图'}</span>
          </button>
          <label className="atlas-query">
            <Search size={16} />
            <input
              ref={input}
              placeholder="找办公室"
              aria-label="搜索项目或路径"
              value={query}
              onChange={(e) => search(e.target.value)}
              onFocus={() => choose(undefined)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && matches.size === 1) office([...matches][0])
              }}
            />
            {query && (
              <button
                className="icon"
                aria-label="清空"
                onClick={() => {
                  search('')
                  input.current?.focus()
                }}
              >
                <X size={15} />
              </button>
            )}
          </label>
          <button className="icon" aria-label="关闭园区总图" onClick={() => void close()}>
            <X size={21} />
          </button>
        </header>
        <Survey
          view={view}
          plan={plan}
          player={game.hero}
          visit={visit}
          floors={floors}
          matches={matches}
          selected={selected}
        />
        <div className="atlas-location">
          <MapPin size={16} />
          <span>{game.location}</span>
        </div>
        <div className="atlas-index" key={selected?.project.id ?? value}>
          {selected ? (
            <>
              <h3>
                <Crest seed={selected.seed} />
                {selected.project.name}
              </h3>
              <small>
                <Segments text={selected.project.path} />
              </small>
              {Array.from({ length: selected.total }, (_, i) => {
                const wing = wingOn(plan, selected.project.id, i + 1)!
                return (
                  <button className="atlas-row" key={i} onClick={() => office(wing)}>
                    <Layers size={17} />
                    <b>{wing.level} 楼</b>
                    <small>{wing.members.length} 人</small>
                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </>
          ) : (
            <>
              {plan.wings.map(
                (w, i) =>
                  matches.has(w) && (
                    <div key={w.project.id} className="atlas-row">
                      <button onClick={() => office(w)}>
                        {view.numbered && <b className="atlas-number">{i + 1}</b>}
                        <Crest seed={w.seed} />
                        <span>
                          {w.project.name}
                          {(value || sameNames.has(w.project.name)) && (
                            <small>
                              <Segments text={w.project.path} />
                            </small>
                          )}
                        </span>
                      </button>
                      {w.total > 1 && (
                        <button
                          className="atlas-count"
                          aria-label={'楼层 · ' + w.project.name}
                          onClick={() => floors(w)}
                        >
                          {w.total} 层<ChevronRight size={15} />
                        </button>
                      )}
                    </div>
                  ),
              )}
              {!matches.size && <p>没有匹配的办公室</p>}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
