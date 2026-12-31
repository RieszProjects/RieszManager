import { laneWidth, rowAt } from './campus'
import { distance, type Floor, type Point } from './geometry'
import { areaAt, span, wingAt, type Plan } from './plan'
import type { Waypoint } from './stairs'

type Access = Point & { vertical?: boolean }

// Rooms open onto a gallery. In open ground, join the nearest roads directly.
// A passer-by on a north-south lane has no reason to visit a nearby building.
function access(plan: Plan, floor: Floor, p: Point, alongGarden: boolean): Access[] {
  const wing = wingAt(plan, p)
  const room = areaAt(wing, p)
  const row = rowAt(plan.campus, p.y)
  if (room === 'shop') {
    const central = rowAt(plan.campus, plan.court.y)
    if (central.path === plan.court.y) return [plan.court]
    return [plan.court.x - span / 2, plan.court.x + span / 2].flatMap((x) => [
      { x, y: central.y + 40 },
      { x, y: central.path },
    ])
  }
  const inEntry =
    room === 'garden' && Math.abs(p.x - wing.x) < 48 && p.y >= wing.y + 96 && p.y < wing.y + wing.bottom
  if (room !== 'garden') {
    if (alongGarden && (room === 'work' || room === 'hall')) return [{ x: wing.x, y: row.path }]
    const door = room === 'meeting' ? 'lobby' : room
    return [{ x: room === 'hall' ? p.x : wing.rooms[door].x, y: row.y + 40 }]
  }
  if (inEntry)
    return [
      { x: wing.x, y: row.y + 40 },
      { x: wing.x, y: row.path },
    ]
  const options: Access[] = []
  for (const x of plan.campus.lanes) {
    if (Math.abs(x - p.x) <= span + laneWidth) options.push({ x, y: p.y, vertical: true })
  }
  for (const band of plan.campus.rows) {
    // A lawn can border the back of an office. Only use its indoor
    // gallery if the access line is clear, never via a side door detour.
    const hall = { x: p.x, y: band.y + 40 }
    if (Math.abs(hall.y - p.y) <= span && floor.clear(p, hall)) options.push(hall)
    if (Math.abs(band.path - p.y) <= span) options.push({ x: p.x, y: band.path })
  }
  const here = options.filter((q) => q.x === p.x && q.y === p.y)
  return here.length ? here : options
}

function between(values: number[], a: number, b: number) {
  const cost = (v: number) => Math.abs(v - a) + Math.abs(v - b)
  return values.reduce((best, v) => (cost(v) < cost(best) ? v : best))
}

// Every gallery and garden walk crosses every north-south lane, so at most
// two junctions connect any two access points on the grid.
function junctions(plan: Plan, a: Access, b: Access): Point[] {
  if (!!a.vertical !== !!b.vertical) return [a.vertical ? { x: a.x, y: b.y } : { x: b.x, y: a.y }]
  if (a.vertical) {
    if (a.x === b.x) return []
    const y = between(
      plan.campus.rows.flatMap((r) => [r.y + 40, r.path]),
      a.y,
      b.y,
    )
    return [
      { x: a.x, y },
      { x: b.x, y },
    ]
  }
  if (a.y === b.y) return []
  // Short garden paths link a gallery to the walk in its own row.
  const row = plan.campus.rows.find((r) => Math.min(a.y, b.y) === r.y + 40 && Math.max(a.y, b.y) === r.path)
  const lanes = row ? plan.campus.lanes.concat(row.wings.map((w) => w.x)) : plan.campus.lanes
  const x = between(lanes, a.x, b.x)
  return [
    { x, y: a.y },
    { x, y: b.y },
  ]
}

function leg(plan: Plan, a: Point, b: Point): Waypoint {
  const road =
    (a.x === b.x && plan.campus.lanes.includes(a.x)) ||
    (a.y === b.y && plan.campus.rows.some((row) => row.path === a.y || row.y + 40 === a.y))
  const d = distance(a, b)
  return { x: b.x, y: b.y, expressLength: road && d >= 240 ? d : undefined }
}

export function groundTrip(plan: Plan, floor: Floor, from: Point, to: Point): Waypoint[] {
  if (distance(from, to) < span) return floor.route(from, to)
  if (floor.clear(from, to)) return [leg(plan, from, to)]
  const first = rowAt(plan.campus, from.y),
    last = rowAt(plan.campus, to.y)
  // Neighbours share open courtyards. A local route here can use the
  // bridges and garden doors instead of going out to the perimeter road.
  if (
    first === last &&
    distance(from, to) < span * 1.5 &&
    (areaAt(wingAt(plan, from), from) === 'garden' || areaAt(wingAt(plan, to), to) === 'garden')
  )
    return floor.route(from, to)
  const garden = first === last && Math.max(from.y, to.y) >= first.y + first.bottom
  const starts = access(plan, floor, from, garden),
    ends = access(plan, floor, to, garden)
  const candidates = starts.flatMap((a) =>
    ends.map((b) => {
      const stops = [a, ...junctions(plan, a, b), b, to]
      const estimate = stops.reduce((sum, p, i) => sum + distance(stops[i - 1] ?? from, p), 0)
      return { stops, estimate }
    }),
  )
  candidates.sort((a, b) => a.estimate - b.estimate)
  // A bush can hide the nearest route; measure the local walk before
  // accepting a longer road. Never run a grid search over the entire park.
  let best: Waypoint[] = []
  let shortest = Infinity
  const local = new Map<Point, Point[]>()
  for (const { stops, estimate } of candidates) {
    if (estimate >= shortest) break
    const walk: Waypoint[] = []
    let here = from,
      cost = 0
    for (const point of stops) {
      if (!distance(here, point)) continue
      if (floor.clear(here, point)) {
        cost += distance(here, point)
        walk.push(leg(plan, here, point))
      } else {
        const key = point === to ? here : point
        const part = local.get(key) ?? floor.route(here, point)
        local.set(key, part)
        if (!part.length) {
          cost = Infinity
          break
        }
        for (const step of part) {
          cost += distance(here, step)
          here = step
        }
        walk.push(...part)
      }
      here = walk.at(-1)!
      if (cost >= shortest) break
    }
    if (cost < shortest) {
      best = walk
      shortest = cost
    }
  }
  return best
}
