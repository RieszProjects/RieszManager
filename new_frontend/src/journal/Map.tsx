import { Archive, Armchair, Coffee, LampDesk, MapPin, NotebookPen, type LucideIcon } from "lucide-react"
import type { Person } from "../data"
import { areas, type Area, type Wing } from "../world/plan"
import "./map.css"

// Room outlines leave gaps for the doors along the central corridor.
type Room = { id: Area; x: number; y: number; outline: string; icon?: LucideIcon; door?: number }
const rooms: Room[] = [
  { id: "hall", x: 180, y: 132, outline: "M5 106H355V158H5Z" },
  { id: "archive", x: 52, y: 54, icon: Archive, door: 106, outline: "M38 106H5V7H98V106H66" },
  { id: "work", x: 180, y: 54, icon: LampDesk, door: 106, outline: "M166 106H98V7H262V106H194" },
  { id: "study", x: 308, y: 54, icon: NotebookPen, door: 106, outline: "M294 106H262V7H355V106H322" },
  { id: "lobby", x: 78, y: 204, icon: Armchair, door: 158, outline: "M64 158H5V248H151V158H92" },
  { id: "tea", x: 282, y: 204, icon: Coffee, door: 158, outline: "M268 158H209V248H355V158H296" },
  { id: "garden", x: 180, y: 282, outline: "M151 158H209V248H355V320H5V248H151Z" },
]

function Tree({ x, y }: { x: number; y: number }) {
  return <g transform={`translate(${x} ${y})`} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    <path fill="var(--foliage)" d="M-4 -3 Q-16 -4 -11 -15 Q-14 -22 -7 -23 C-7 -34 7 -36 8 -23 Q15 -21 11 -13 C16 -7 7 0 -4 -3Z"/>
    <path fill="none" d="M0 4V-21M0 -10l-6 -6M0 -15l5 -5M-5 4h11"/>
  </g>
}

function Garden() {
  return <g className="jn-garden" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    <path d="M173 170h15m-17 9h16m-13 10h15m-17 11h15m-13 10h15m-18 11h17m-16 12h15m-13 11h14" opacity=".5"/>
    <Tree x={26} y={300}/><Tree x={48} y={287}/><Tree x={314} y={302}/><Tree x={336} y={286}/>
    <path d="M250 292v-18h34v18m-34 -4h34m-34 -9h34m-34 5h34m-28 4v6m22 -6v6M64 299l3 4 3 -6m162 -28 3 4 3 -5m-153 4 2 4 4 -5m-36 31 3 5 3 -5m240 -37 3 4 3 -5"/>
    <g className="jn-fountain">
      <ellipse cx="107" cy="292" rx="24" ry="7" fill="var(--water)"/>
      <path d="M83 292c0 15 48 15 48 0m-27 0 2-9h2l2 9zM95 278q12 13 24 0ZM107 278v-14m-3 11q-5 -15 -11 -3m17 3q4 -16 11 -4m-17 15q-10 -7 -13 3m19 -3q10 -7 13 3"/>
    </g>
  </g>
}

// Mark the assigned destination. A walking colleague is located by id when selected.
export function place(person: Person) {
  return person.state === "idle" ? "tea" : person.intern ? "study" : "work"
}

export function CampusMap({ wing, team, current, go }: {
  wing: Wing; team: Person[]; current?: Area; go: (point: Wing["rooms"][Area]) => void
}) {
  return <svg className="jn-map" viewBox="0 0 360 322" aria-label="园区地图">
    <path className="jn-dashes" d="M6 132h114m120 0h114"/>
    {rooms.map(({ id, outline, x, y, icon: Icon, door }) => {
      const staff = team.filter(p => place(p) === id)
      const waiting = staff.some(p => p.state === "waiting")
      const visit = () => go(wing.rooms[id])
      return <g key={id} role="button" tabIndex={0} aria-label={areas[id]} aria-current={id === current ? "location" : undefined}
        className={`jn-room jn-${id}`} onClick={visit}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault()
            visit()
          }
        }}>
        <path d={outline} className="jn-walls"/>
        {id === "garden" && <Garden />}
        {Icon && <Icon x={x-13} y={y-26} size={26} strokeWidth={1.55}/>}
        <text x={x} y={y+(Icon ? 22 : 6)}>{areas[id]}{staff.length > 0 && <tspan className="jn-count" dx={5}>{staff.length}</tspan>}</text>
        {door && <g transform={`translate(${x} ${door})`}>
          <path className="jn-dashes" d="M-13 0h26"/>
          <circle r={5} className={waiting ? "jn-amber" : staff.length ? "jn-lit" : "jn-off"}/>
        </g>}
        {id === current && <MapPin x={x+(Icon ? 14 : 24)} y={y-(Icon ? 27 : 17)} size={21} className="jn-pin"/>}
      </g>
    })}
  </svg>
}
