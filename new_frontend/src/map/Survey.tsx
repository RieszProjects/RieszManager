import { useLayoutEffect, useRef } from 'react'
import { Crosshair, Maximize, Minus, Plus, Store, Trees } from 'lucide-react'
import { wingAt, type Plan, type Spot, type Wing } from '../world/plan'
import type { Address } from '../world/address'
import { Crest } from '../journal/Crest'
import type { useView } from './useView'
import { cityBounds, drawChart } from './chart'

type Props = {
  view: ReturnType<typeof useView>
  plan: Plan
  player: Spot
  visit: (address: Address) => void
  floors: (wing: Wing) => void
  matches: Set<Wing>
  selected?: Wing
}

function Drawing({ plan }: { plan: Plan }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const bounds = cityBounds(plan)
    const scale = Math.min(0.24, 4096 / bounds.w, 4096 / bounds.h)
    el.width = Math.ceil(bounds.w * scale)
    el.height = Math.ceil(bounds.h * scale)
    drawChart(el, plan, bounds, scale)
  }, [plan])
  return <canvas ref={ref} className="atlas-paper" aria-hidden />
}

export function Survey({ view, plan, player, visit, floors, matches, selected }: Props) {
  const { ref, gestures, scale, bounds, zoom, limit, change, numbered } = view
  const pos = ({ x, y }: Spot) => ({ left: (x - bounds.x) * scale, top: (y - bounds.y) * scale })
  const here = wingAt(plan, player)
  const pinWidth = Math.min(196, scale * 532)
  const small = pinWidth < 129
  const shared = (room: 'court' | 'shop') => visit({ project: here.project.id, room, level: 1, dx: 0, dy: 0 })
  const places = (
    <>
      <button
        style={numbered ? undefined : pos({ x: plan.court.x, y: plan.court.y + 76 })}
        className="atlas-place atlas-court"
        aria-label="直达中央庭院"
        onClick={() => shared('court')}
      >
        {numbered && <Trees size={16} />}中央庭院
      </button>
      <button
        style={numbered ? undefined : pos({ x: plan.shop.x, y: plan.shop.y + 94 })}
        className="atlas-place"
        aria-label="直达小卖部"
        onClick={() => shared('shop')}
      >
        {numbered && <Store size={16} />}小卖部
      </button>
    </>
  )
  return (
    <>
      <div className="atlas-map">
        <div className="atlas-view" ref={ref} {...gestures} data-zoomed={zoom > 1}>
          <div
            className="atlas-ground"
            data-dense={numbered}
            style={{ width: scale * bounds.w, height: scale * bounds.h, visibility: scale ? 'visible' : 'hidden' }}
          >
            <Drawing plan={plan} />
            {plan.wings.map((wing, i) => {
              const { project, seed, x, y, total } = wing
              const land = () => visit({ project: project.id, level: 1, room: 'work', dx: 0, dy: 0 })
              const marked = selected ? wing === selected : matches.has(wing)
              const hereNow =
                wing === here &&
                Math.abs(player.x - x) < 288 &&
                player.y < wing.y + wing.bottom &&
                player.y >= wing.y + Math.min(wing.west, wing.east)
              return (
                <div
                  key={project.id}
                  style={{
                    ...pos({ x, y: y + wing.top }),
                    width: pinWidth,
                    height: Math.max(12, -wing.top * scale),
                  }}
                  className={small ? 'atlas-wing compact' : 'atlas-wing'}
                  data-match={marked}
                  data-here={hereNow}
                >
                  <div className="atlas-pin">
                    <button
                      className="atlas-office"
                      title={project.name + ' · ' + project.path}
                      aria-label={'直达 ' + project.name + ' 办公室'}
                      onClick={land}
                    >
                      {!small && (total === 1 || pinWidth > 161) && <Crest seed={seed} />}
                      <b>{numbered ? i + 1 : project.name}</b>
                    </button>
                    {total > 1 && !small && (
                      <button
                        className="atlas-levels"
                        aria-label={'选择 ' + project.name + ' 楼层'}
                        onClick={() => floors(wing)}
                      >
                        {total} 层
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {!numbered && places}
            <span className="atlas-here" style={pos(player)} aria-label="我的位置" role="img" />
          </div>
        </div>
        {numbered && <div className="atlas-places">{places}</div>}
      </div>
      <div className="atlas-tools">
        <button
          aria-label="定位我"
          title="定位我"
          onClick={() => change(Math.max(zoom, (0.24 / scale) * zoom), player)}
        >
          <Crosshair size={19} />
        </button>
        <button aria-label="缩小" disabled={zoom <= 1} onClick={() => change(zoom / 1.5)}>
          <Minus size={19} />
        </button>
        <button aria-label="放大" disabled={zoom >= limit} onClick={() => change(zoom * 1.5)}>
          <Plus size={19} />
        </button>
        <button aria-label="全览" onClick={() => change(1)}>
          <Maximize size={18} />
        </button>
      </div>
    </>
  )
}
