import {
  Archive,
  Armchair,
  Coffee,
  LampDesk,
  Presentation,
  Store,
  MapPin,
  NotebookPen,
  type LucideIcon,
} from "lucide-react"
import type { Person } from "../data"
import { areas, wingOn, type Area, type Plan, type Spot, type Wing } from "../world/plan"
import { Destination, Stairs, Garden, Court } from "./MapSymbols"
import "./map.css"

// Room outlines leave gaps for the doors along the central corridor.
type Room = { id: Area; x: number; y: number; outline: string; icon?: LucideIcon; door?: number; gaps?: string }
const groundRooms: Room[] = [
  { id: "hall", x: 180, y: 132, outline: "M5 106H355V158H5Z" },
  { id: "archive", x: 52, y: 54, icon: Archive, door: 106, outline: "M38 106H5V7H98V106H66" },
  { id: "work", x: 180, y: 54, icon: LampDesk, door: 106, outline: "M166 106H98V7H262V106H194" },
  { id: "study", x: 308, y: 54, icon: NotebookPen, door: 106, outline: "M294 106H262V7H355V106H322" },
  { id: "lobby", x: 78, y: 188, icon: Armchair, door: 158, outline: "M64 158H5V220H64M92 220H151V158H92" },
  { id: "meeting", x: 78, y: 252, icon: Presentation, door: 220, outline: "M64 220H5V286H151V220H92" },
  { id: "shop", x: 78, y: 318, icon: Store, outline: "M110 286H46V348H110V332M110 303V286" },
  { id: "tea", x: 282, y: 221, icon: Coffee, door: 158, outline: "M268 158H209V286H355V158H296" },
  { id: "garden", x: 154, y: 318, outline: "M151 158H209V286H355V360H111V286H151Z" },
]

// Upper floors connect directly through the office, with no public corridor.
const upperRooms: Room[] = [
  { id: "tea", x: 55, y: 87, icon: Coffee, outline: "M105 70V21H5V153H105V104" },
  // Break only the stroke at the two side doors (y=70…104). The whole office stays clickable.
  { id: "work", x: 180, y: 87, icon: LampDesk, outline: "M105 7H255V167H105Z", gaps: "213 34 276 34 63 0" },
  { id: "study", x: 305, y: 87, icon: NotebookPen, outline: "M255 70V21H355V153H255V104" },
]

// Mark the assigned destination. A walking colleague is located by id when selected.
function place(person: Person) {
  return person.state === "idle" ? "tea" : person.intern ? "study" : "work"
}

export function CampusMap({
  plan,
  wing,
  team,
  current,
  go,
  roomsById,
}: {
  plan: Plan
  wing: Wing
  team: Person[]
  roomsById: Map<string, Area>
  current?: Area
  go: (point: Spot) => void
}) {
  const upper = wing.level > 1
  const rooms = upper ? upperRooms : groundRooms
  const viewBox = upper ? "0 -48 360 222" : wing.total > 1 ? "0 -48 360 412" : "0 0 360 364"
  const below = upper && wingOn(plan, wing.project.id, wing.level - 1)
  const above = wing.level < wing.total && wingOn(plan, wing.project.id, wing.level + 1)
  return (
    <svg className="jn-map" viewBox={viewBox} aria-label="园区地图">
      {below && <Stairs x={above ? 130 : 180} target={below} up={false} go={go} />}
      {above && <Stairs x={below ? 230 : 180} target={above} up go={go} />}
      {!upper && <path className="jn-dashes" d="M6 132h114m120 0h114" />}
      {rooms.map(({ id, outline, x, y, icon: Icon, door, gaps }) => {
        const staff = team.filter((p) => (roomsById.get(p.id) ?? place(p)) === id)
        const waiting = staff.some((p) => p.state === "waiting")
        return (
          <Destination key={id} label={areas[id]} kind={id} current={id === current} visit={() => go(wing.rooms[id])}>
            <path d={outline} className="jn-walls" strokeDasharray={gaps} />
            {id === "garden" && <Garden />}
            {Icon && <Icon x={x - 13} y={y - 26} size={26} strokeWidth={1.55} />}
            <text x={x} y={y + (Icon ? 22 : 6)}>
              {areas[id]}
              {staff.length > 0 && (
                <tspan className="jn-count" dx={5}>
                  {staff.length}
                </tspan>
              )}
            </text>
            {door && (
              <g transform={`translate(${x} ${door})`}>
                <path className="jn-dashes" d="M-13 0h26" />
                <circle r={5} className={waiting ? "jn-amber" : staff.length ? "jn-lit" : "jn-off"} />
              </g>
            )}
            {id === current && <MapPin x={x + (Icon ? 14 : 24)} y={y - (Icon ? 27 : 17)} size={21} className="jn-pin" />}
          </Destination>
        )
      })}
      {!upper && (
        <g transform="translate(0 38)">
          <Court visit={() => go(plan.court)} />
        </g>
      )}
    </svg>
  )
}
