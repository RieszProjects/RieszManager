import type { Person } from "../data"
import { MapIcon } from "../map/MapIcon"
import { areas, wingOn, type Area, type Plan, type Spot, type Wing } from "../world/plan"
import { RoomSketch } from "./MapSymbols"
import "./map.css"

export type Landmark = Area | "court"
type Destination = [id: Landmark, column: number, y: number]
function routeDiagram(wing: Wing): Destination[] {
  if (wing.level > 1)
    return [
      ["tea", 0, 59],
      ["work", 1, 59],
      ["study", 2, 59],
    ]
  const tea = wing.common.tea.x < wing.common.lobby.x ? 0 : 2
  return [
    ["archive", 0, 59],
    ["work", 1, 59],
    ["study", 2, 59],
    ["hall", 1, 89],
    ["lobby", 2 - tea, 144],
    ["meeting", 2 - tea, 211],
    ["court", 1, 144],
    ["shop", 1, 211],
    ["tea", tea, 144],
    ["garden", tea, 211],
  ]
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
  roomsById: Map<string, Landmark>
  current?: Landmark
  go: (point: Spot) => void
}) {
  const upper = wing.level > 1
  const below = upper && wingOn(plan, wing.project.id, wing.level - 1)
  const above = wing.level < wing.total && wingOn(plan, wing.project.id, wing.level + 1)
  return (
    <div className="jn-map" aria-label="园区地图" role="group">
      {(above || below) && (
        <div className="jn-stairs">
          {[below, above].map(
            (floor, i) =>
              floor && (
                <button
                  key={i}
                  onClick={() => go(floor.rooms.work)}
                  aria-label={(i ? "上楼" : "下楼") + "到 " + floor.level + " 楼办公室"}
                >
                  <MapIcon kind="stairs" />
                  {i ? "上楼" : "下楼"}
                </button>
              ),
          )}
        </div>
      )}
      <div className="jn-plan-box">
        <RoomSketch wing={wing} />
        {routeDiagram(wing).map(([id, col, y]) => {
          const people = team.filter((p) => roomsById.get(p.id) === id)
          const label = id === "court" ? "中央庭院" : areas[id]
          return (
            <button
              key={id}
              className={"jn-room jn-" + id}
              aria-label={label}
              data-waiting={people.some((p) => p.state === "waiting")}
              aria-current={id === current ? "location" : undefined}
              onClick={() => go(id === "court" ? plan.court : wing.rooms[id])}
              style={{ left: (42 + 78 * col) / 2.4 + "%", top: (100 * y) / (upper ? 116 : 238) + "%" }}
            >
              <span>
                {label}
                {people.length > 0 && <small>{people.length}</small>}
              </span>
              {id === current && <MapIcon kind="pin" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}
