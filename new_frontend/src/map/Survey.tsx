import { useLayoutEffect, useRef } from 'react'
import type { Plan, Spot, Wing } from '../world/plan'
import type { Address } from '../world/address'
import { location } from '../world/navigation'
import { sharedRoom } from '../world/commons'
import type { Play } from '../world/play'
import { Hills } from './Hills'
import { Crest } from '../journal/Crest'
import { Pavilions, type Pavilion } from './Pavilions'
import { MapIcon } from './MapIcon'
import type { useView } from './useView'
import { cityBounds, drawChart } from './chart'
import { distantCourts, gallery, courtSpan } from './courts'
import { pixels } from '../art/gardenPixels'

type Props = {
  view: ReturnType<typeof useView>
  plan: Plan
  player: Spot
  game: Play
  visit: (address: Address) => void
  inspect: (wing: Wing, bay?: Pavilion) => void
  bay?: Pavilion
  matches: Set<Wing>
  selected?: Wing
  marked?: Wing
  sharedMark: boolean
  highlight: (w?: Wing, bay?: Pavilion) => void
}

function Drawing({ plan, small }: { plan: Plan; small: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const bounds = cityBounds(plan)
    const scale = Math.min(small || 0.24, 4096 / bounds.w, 4096 / bounds.h)
    el.width = Math.ceil(bounds.w * scale)
    el.height = Math.ceil(bounds.h * scale)
    if (small) distantCourts(el, plan, bounds, scale)
    else {
      drawChart(el, plan, bounds, scale, true)
      gallery(pixels(el.getContext('2d')!, false), plan, bounds, scale)
    }
  }, [plan, small])
  return <canvas ref={ref} className="atlas-paper" aria-hidden />
}

export function Survey({
  view,
  plan,
  player,
  game,
  visit,
  inspect,
  matches,
  selected,
  bay,
  marked,
  sharedMark,
  highlight,
}: Props) {
  const { ref, gestures, scale, bounds, zoom, limit, change } = view
  const pos = ({ x, y }: Spot) => ({ left: (x - bounds.x) * scale, top: (y - bounds.y) * scale })
  const pinWidth = Math.min(222, scale * 532)
  const compact = pinWidth < 110
  const size = compact ? Math.min(30, Math.floor(pinWidth * 0.78)) : Math.min(36, Math.floor(pinWidth / 4))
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
  // The dot marks the visitor's room, but must leave its symbol legible.
  if (at.wing.level === 1 && (at.area === 'lobby' || at.area === 'meeting' || at.area === 'tea')) {
    const room = at.wing.common[at.area === 'tea' ? 'tea' : 'lobby']
    const centre = pos({ x: room.x, y: at.wing.y + (room.bottom + 104) / 2 })
    const width = 240 * scale
    const label = Math.max(4, Math.min(13, width * 0.32))
    if (Math.abs(centre.left - playerPin.left) < label + 6 && Math.abs(centre.top - playerPin.top) < label + 6) {
      playerPin.top = centre.top + label + 6
    }
  }
  const selectedBay = bay && selected?.common[bay]
  const sharedMarkActive = selected ? !!selectedBay : sharedMark
  const active = selected ?? marked ?? (matches.size === 1 && plan.wings.length > 1 ? [...matches][0] : undefined)
  const span = active && courtSpan(plan, active)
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
              {scale > 0 && <Drawing plan={plan} small={scale < 0.115 ? scale : 0} />}
              {span && (
                <span
                  aria-hidden
                  className="atlas-pair"
                  style={{
                    ...pos({ x: span.left, y: span.top }),
                    width: (span.right - span.left) * scale,
                    height: (span.bottom - span.top) * scale,
                  }}
                />
              )}
              {(['court', 'shop'] as const).map((room) => (
                <button
                  key={room}
                  className="atlas-landmark"
                  aria-label={room === 'shop' ? '小卖部' : '中央庭院'}
                  onClick={() => shared(room)}
                  style={{
                    ...pos({ x: plan.shop.x, y: room === 'shop' ? plan.shop.y + 88 : plan.court.y + 56 }),
                    width: (room === 'shop' ? 288 : 158) * scale,
                    height: (room === 'shop' ? 176 : 138) * scale,
                  }}
                >
                  {scale >= 0.115 && <MapIcon kind={room} />}
                </button>
              ))}
              {plan.wings.map((wing) => {
                const { project, x, y, total } = wing
                const land = () => visit({ project: project.id, level: 1, room: 'work', dx: 0, dy: 0 })
                const loud = sharedMarkActive ? active?.common === wing.common : active === wing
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
                    data-match={selected ? loud : matches.has(wing)}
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
                          onClick={() => inspect(wing)}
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
              <Pavilions
                plan={plan}
                scale={scale}
                bounds={bounds}
                active={active}
                selected={selectedBay}
                mark={highlight}
                inspect={inspect}
              />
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
