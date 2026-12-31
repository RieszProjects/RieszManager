import { useLayoutEffect, useRef } from 'react'
import type { Plan, Spot, Wing } from '../world/plan'
import type { Address } from '../world/address'
import { location } from '../world/navigation'
import { sharedRoom } from '../world/commons'
import type { Play } from '../world/play'
import { Hills } from './Hills'
import { Crest } from '../journal/Crest'
import { MapIcon } from './MapIcon'
import type { useView } from './useView'
import { cityBounds, drawChart } from './chart'

type Props = {
  view: ReturnType<typeof useView>
  plan: Plan
  player: Spot
  game: Play
  visit: (address: Address) => void
  floors: (wing: Wing) => void
  matches: Set<Wing>
  selected?: Wing
  marked?: Wing
  highlight: (w?: Wing) => void
}

function Drawing({ plan }: { plan: Plan }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const bounds = cityBounds(plan)
    const scale = Math.min(0.24, 4096 / bounds.w, 4096 / bounds.h)
    el.width = Math.ceil(bounds.w * scale)
    el.height = Math.ceil(bounds.h * scale)
    drawChart(el, plan, bounds, scale, true)
  }, [plan])
  return <canvas ref={ref} className="atlas-paper" aria-hidden />
}

export function Survey({ view, plan, player, game, visit, floors, matches, selected, marked, highlight }: Props) {
  const { ref, gestures, scale, bounds, zoom, limit, change } = view
  const pos = ({ x, y }: Spot) => ({ left: (x - bounds.x) * scale, top: (y - bounds.y) * scale })
  const pinWidth = Math.min(222, scale * 532)
  const compact = pinWidth < 110
  const size = compact ? Math.min(30, Math.floor(pinWidth * 0.78)) : 36
  const badgeSize = compact ? Math.max(Math.min(size, 17), Math.floor(size * 0.79)) : size
  // At low magnification the pin and its own roof can coincide. Put the
  // pin just below the seal until the true location is distinguishable.
  const at = location(plan, player)
  // The atlas shows ground-floor outlines. An upstairs annex may extend
  // beyond them; locate it by its own building rather than an empty lawn.
  const pin = at.wing.level > 1 ? { x: at.wing.x, y: at.wing.y - 150 } : player
  const playerPin = pos(pin)
  const current = at.garden || sharedRoom(at.area, at.wing.level) ? undefined : at.wing.project.id
  const covered = plan.wings.find((w) => {
    const dx = Math.abs(pin.x - w.x) * scale
    const dy = Math.abs(pin.y - (w.y - 150)) * scale
    return dx < (compact ? size : pinWidth) / 2 + 6 && dy < size / 2 + 7
  })
  if (covered) playerPin.top = pos({ x: covered.x, y: covered.y - 150 }).top + size / 2 + 6
  const shared = (room: 'court' | 'shop') => visit({ project: '', level: 1, room, dx: 0, dy: 0 })
  const staff = Array.from(game.life.staff.values())
  const pending = new Set(staff.filter((a) => a.person.state === 'waiting').map((a) => a.person.project))
  const working = new Set(staff.filter((a) => a.person.state === 'busy').map((a) => a.person.project))
  return (
    <>
      <div className="atlas-map">
        <div className="atlas-land">
          <Hills />
          <div className="atlas-view" ref={ref} {...gestures} data-zoomed={zoom > 1}>
            <div
              className="atlas-ground"
              style={{
                width: scale * bounds.w,
                height: scale * bounds.h,
                visibility: scale ? 'visible' : 'hidden',
              }}
            >
              <Drawing plan={plan} />
              {plan.wings.map((wing) => {
                const { project, x, y, total } = wing
                const land = () => visit({ project: project.id, level: 1, room: 'work', dx: 0, dy: 0 })
                const high = selected ?? marked
                const loud = high === wing || (matches.size === 1 && matches.has(wing) && plan.wings.length > 1)
                const here = current === project.id

                return (
                  <div
                    key={project.id}
                    style={{
                      ...pos({ x, y: y - 150 }),
                      width: pinWidth,
                      height: Math.max(size, Math.min(54, scale * 245)),
                    }}
                    className={compact ? 'atlas-wing compact' : 'atlas-wing'}
                    data-match={selected ? wing === selected : matches.has(wing)}
                    data-mark={loud}
                    data-here={here}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') highlight(wing)
                    }}
                    onPointerLeave={() => highlight()}
                    onFocus={() => highlight(wing)}
                    onBlur={() => highlight()}
                  >
                    <div className="atlas-pin">
                      <button
                        className="atlas-office"
                        style={compact ? { width: size, height: size } : undefined}
                        aria-label={'直达 ' + project.name + ' 办公室'}
                        onClick={land}
                      >
                        <span style={{ width: badgeSize, height: badgeSize }}>
                          <Crest badge={wing.badge} />
                        </span>
                        {!compact && <b>{project.name}</b>}
                      </button>
                      {total > 1 && !compact && (
                        <button
                          className="atlas-levels"
                          aria-label={'选择 ' + project.name + ' 楼层'}
                          onClick={() => floors(wing)}
                        >
                          {total} 层
                        </button>
                      )}
                      {pinWidth >= 48 &&
                        (pending.has(project.id) ? (
                          <i className="atlas-lantern" />
                        ) : working.has(project.id) ? (
                          <i className="atlas-smoke" />
                        ) : null)}
                    </div>
                  </div>
                )
              })}
              <span className="atlas-here" style={playerPin} aria-label="我的位置" role="img" />
            </div>
          </div>
        </div>
        <div className="atlas-places">
          <button aria-label="直达中央庭院" onClick={() => shared('court')}>
            <MapIcon kind="court" />
            中央庭院
          </button>
          <button aria-label="直达小卖部" onClick={() => shared('shop')}>
            <MapIcon kind="shop" />
            小卖部
          </button>
        </div>
      </div>
      <div className="atlas-tools">
        <button
          aria-label="定位我"
          title="定位我"
          onClick={() => change(Math.max(zoom, (0.24 / scale) * zoom), pin)}
        >
          <MapIcon kind="centre" />
        </button>
        <button aria-label="缩小" disabled={zoom <= 1} onClick={() => change(zoom / 1.5)}>
          <MapIcon kind="down" />
        </button>
        <button aria-label="放大" disabled={zoom >= limit} onClick={() => change(zoom * 1.5)}>
          <MapIcon kind="up" />
        </button>
        <button aria-label="全览" onClick={() => change(1)}>
          <MapIcon kind="fit" />
        </button>
      </div>
    </>
  )
}
