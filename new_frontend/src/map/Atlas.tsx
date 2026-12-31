import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Crest } from '../journal/Crest'
import { Segments } from '../Segments'
import type { Address } from '../world/address'
import type { Play } from '../world/play'
import { wingOn, type Wing } from '../world/plan'
import { PavilionKey, PavilionPage, type Pavilion, type Room } from './Pavilions'
import { Survey } from './Survey'
import { findOffices, OfficeIndex, SearchPage } from './Index'
import { MapIcon } from './MapIcon'
import { courtSpan } from './courts'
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
  const [chosen, choose] = useState<{ id: string; bay?: Pavilion }>()
  const [hover, setHover] = useState<{ id: string; bay?: Pavilion }>()
  const mark = (w?: Wing, bay?: Pavilion) => setHover(w && { id: w.project.id, bay })
  const { plan } = game
  const marked = hover ? plan.byProject.get(hover.id) : undefined
  const view = useView(plan)
  const magnified = useRef(false)
  const selected = chosen === undefined ? undefined : plan.byProject.get(chosen.id)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const matches = findOffices(plan.wings, query)
  const showPath = (target: Wing) =>
    !!query.trim() || plan.wings.some((w) => w !== target && w.project.name === target.project.name)

  function restoreView() {
    if (magnified.current) view.change(1)
    magnified.current = false
  }
  function dismiss() {
    if (selected) {
      restoreView()
      choose(undefined)
      mark()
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

  function inspect(wing: Wing, bay?: Pavilion) {
    if (!selected && document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    // A tap on a tiny shared roof opens its entire courtyard. Do not
    // replace a zoom level the visitor has already chosen by hand.
    const el = view.ref.current
    if (bay && el && view.scale > 0 && view.scale < 0.115 && view.zoom === 1) {
      const { left, right, top, bottom } = courtSpan(plan, wing)
      const k = Math.min(0.32, (el.clientWidth - 16) / (right - left), (el.clientHeight - 12) / (bottom - top))
      if (k > view.scale) {
        magnified.current = true
        view.change(k / view.scale, { x: (left + right) / 2, y: (top + bottom) / 2 })
      }
    }
    input.current?.blur()
    choose({ id: wing.project.id, bay })
    mark()
  }
  async function visit(address: Address) {
    if (!(await close())) return
    if (!game.arrive(address, !matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      game.emit({ type: 'notice', label: '地点已变更' })
      return
    }
    game.emit({ type: 'sound', kind: 'door' })
  }
  function office(wing: Wing, room: Room | 'work' = 'work') {
    void visit({ project: wing.project.id, level: wing.level, room, dx: 0, dy: 0 })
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
          <PavilionKey />
          <SearchPage
            field={input}
            value={query}
            change={search}
            onFocus={() => {
              restoreView()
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
          inspect={inspect}
          matches={matches}
          selected={selected}
          bay={chosen?.bay}
          marked={marked}
          sharedMark={!!hover?.bay}
          highlight={mark}
        />
        <div className="atlas-location">
          {marked && !selected ? (
            hover?.bay ? (
              <>
                <MapIcon kind={hover.bay} />
                <span>{marked.common.projects.map((id) => plan.byProject.get(id)?.project.name).join('、')}</span>
              </>
            ) : (
              <>
                <Crest badge={marked.badge} />
                <span>{marked.project.name}</span>
              </>
            )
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
              sharedMark={!!hover?.bay}
              visit={office}
              floors={inspect}
              highlight={mark}
            />
          </div>
          {selected && (
            <div className="atlas-index atlas-floor" key={JSON.stringify(chosen)}>
              <div className="atlas-steps">
                {chosen?.bay ? (
                  <PavilionPage plan={plan} wing={selected} kind={chosen.bay} go={office} showPath={showPath} />
                ) : (
                  <>
                    <h3>
                      <Crest badge={selected.badge} />
                      {selected.project.name}
                    </h3>
                    {showPath(selected) && (
                      <small>
                        <Segments text={selected.project.path} />
                      </small>
                    )}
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
                  </>
                )}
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
