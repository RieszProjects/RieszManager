import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Crest } from '../journal/Crest'
import { Segments } from '../Segments'
import type { Address } from '../world/address'
import type { Play } from '../world/play'
import { wingOn, type Wing } from '../world/plan'
import { Survey } from './Survey'
import { findOffices, OfficeIndex, SearchPage } from './Index'
import { MapIcon } from './MapIcon'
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
  const [markedId, setMarked] = useState<string>()
  const mark = (w?: Wing) => setMarked(w?.project.id)
  const { plan } = game
  const marked = markedId ? plan.byProject.get(markedId) : undefined
  const view = useView(plan)
  const selected = chosen === undefined ? undefined : plan.byProject.get(chosen)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const matches = findOffices(plan.wings, query)

  function dismiss() {
    if (selected) {
      choose(undefined)
      mark(undefined)
    } else {
      search('')
      input.current?.blur()
    }
  }
  useLayoutEffect(() => {
    if (!query && !selected) return
    back.current = dismiss
    return () => {
      back.current = null
    }
  }, [query, selected, back])
  useLayoutEffect(() => {
    if (selected || !trigger.current) return
    if (document.activeElement !== input.current) trigger.current.focus({ preventScroll: true })
    trigger.current = null
  }, [selected])

  function floors(wing: Wing) {
    if (!selected && document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    input.current?.blur()
    choose(wing.project.id)
    mark(undefined)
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
            className="atlas-heading"
            aria-label="查找办公室"
            autoFocus
            onClick={() => input.current?.focus()}
          >
            <MapIcon kind="compass" />
            园区总图
          </button>
          <SearchPage
            field={input}
            value={query}
            change={search}
            onFocus={() => {
              choose(undefined)
              mark()
            }}
            enter={() => {
              if (matches.size === 1) office([...matches][0])
            }}
          />
          <button className="atlas-close" aria-label="关闭园区总图" onClick={() => void close()}>
            <MapIcon kind="cross" />
          </button>
        </header>
        <Survey
          game={game}
          view={view}
          plan={plan}
          player={game.hero}
          visit={visit}
          floors={floors}
          matches={matches}
          selected={selected}
          marked={marked}
          highlight={mark}
        />
        <div className="atlas-location">
          {marked && !selected ? (
            <>
              <Crest badge={marked.badge} />
              <span>{marked.project.name}</span>
            </>
          ) : (
            <>
              <MapIcon kind="pin" />
              <span>{game.location}</span>
            </>
          )}
        </div>
        <aside className="atlas-leaf">
          {/* Keep the same index and its scroll position under the folded floor page. */}
          <div className="atlas-index" hidden={!!selected} key={'list:' + query}>
            <OfficeIndex
              wings={plan.wings}
              matches={matches}
              query={query}
              marked={marked}
              visit={office}
              floors={floors}
              highlight={mark}
            />
          </div>
          {selected && (
            <div className="atlas-index atlas-floor" key={selected.project.id}>
              <div className="atlas-steps">
                <h3>
                  <Crest badge={selected.badge} />
                  {selected.project.name}
                </h3>
                <small>
                  <Segments text={selected.project.path} />
                </small>
                <div className="atlas-level-list">
                  {Array.from({ length: selected.total }, (_, i) => {
                    const w = wingOn(plan, selected.project.id, i + 1)!
                    return (
                      <button className="atlas-row" key={i} onClick={() => office(w)}>
                        <MapIcon kind="stairs" />
                        <b>{w.level} 楼</b>
                        <small>{w.members.length} 人</small>
                        <MapIcon kind="arrow" />
                      </button>
                    )
                  })}
                </div>
              </div>
              <button autoFocus className="guide-back" onClick={dismiss}>
                <MapIcon kind="back" />
                返回列表
              </button>
            </div>
          )}
        </aside>
      </section>
    </div>
  )
}
