import type { Bay } from '../world/commons'
import { areas, type Plan, type Wing } from '../world/plan'
import { Crest } from '../journal/Crest'
import { Segments } from '../Segments'
import { MapIcon } from './MapIcon'
import './pavilions.css'

export type Pavilion = Bay['kind']
export type Room = Pavilion | 'meeting'
const rooms = { lobby: ['lobby', 'meeting'], tea: ['tea'] } as const
const name = (kind: Pavilion) => rooms[kind].map((room) => areas[room]).join(' · ')

export function PavilionKey() {
  return (
    <div className="atlas-key" role="group" aria-label="图例">
      {(['lobby', 'tea'] as const).map((kind) => (
        <span key={kind}>
          <MapIcon kind={kind} />
          {name(kind)}
        </span>
      ))}
    </div>
  )
}

type Props = {
  plan: Plan
  scale: number
  bounds: { x: number; y: number }
  active?: Wing
  selected?: Bay
  mark: (w?: Wing, bay?: Pavilion) => void
  inspect: (w: Wing, kind: Pavilion) => void
}

// Each bay is drawn by exactly one wing, even when it serves both neighbours.
export function Pavilions({ plan, scale, bounds, active, selected, mark, inspect }: Props) {
  const width = 240 * scale
  const tiny = width < 18
  const iconSize = tiny ? 9 : Math.min(26, Math.max(13, Math.round(width * 0.6)))
  return plan.wings.flatMap((w) =>
    w.bays.map((bay) => {
      const kind = bay.kind
      const projects = w.common.projects.map((id) => plan.byProject.get(id)!.project.name)
      return (
        <button
          key={JSON.stringify([bay.host, kind])}
          className={'atlas-pavilion pavilion-' + kind}
          aria-label={name(kind) + '，' + projects.join('、')}
          aria-expanded={selected === bay}
          data-linked={active?.common === w.common}
          style={{
            left: (bay.x - bounds.x) * scale,
            top: (w.y + 104 - bounds.y) * scale,
            width,
            height: (bay.bottom - 104) * scale,
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') mark(w, kind)
          }}
          onPointerLeave={() => mark()}
          onFocus={() => mark(w, kind)}
          onBlur={() => mark()}
          onClick={() => inspect(w, kind)}
        >
          <span style={{ width: iconSize }}>
            <MapIcon kind={tiny ? (kind === 'lobby' ? 'hallMini' : 'cupMini') : kind} />
          </span>
        </button>
      )
    }),
  )
}

export function PavilionPage({
  plan,
  wing,
  kind,
  go,
  showPath,
}: {
  plan: Plan
  wing: Wing
  kind: Pavilion
  go: (wing: Wing, room: Room) => void
  showPath: (wing: Wing) => boolean
}) {
  const occupants = wing.common.projects.map((id) => plan.byProject.get(id)!)
  return (
    <div className="atlas-common">
      <h3>
        <MapIcon kind={kind} />
        {name(kind)}
      </h3>
      {occupants.map((w) => {
        const project = w.project
        const details = showPath(w)
        const label = '直达 ' + project.name + (details ? ' ' + project.path : '')
        const office = (
          <>
            <Crest badge={w.badge} />
            <span>
              <strong>{project.name}</strong>
              {details && (
                <small>
                  <Segments text={project.path} />
                </small>
              )}
            </span>
          </>
        )
        if (kind === 'tea')
          return (
            <button
              className="atlas-tenant"
              key={project.id}
              aria-label={label + ' 茶水间'}
              onClick={() => go(w, kind)}
            >
              {office}
              <MapIcon kind="arrow" />
            </button>
          )
        return (
          <div className="atlas-tenant" key={project.id}>
            {office}
            <div>
              {rooms[kind].map((room) => (
                <button key={room} aria-label={label + ' ' + areas[room]} onClick={() => go(w, room)}>
                  {areas[room]}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
