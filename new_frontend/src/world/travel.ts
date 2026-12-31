import { distance, Floor, type Point } from './geometry'
import type { Life } from './life'
import { areaAt, sceneAt, span, wingAt, wingOn, type Item, type Plan, type Scene, type Spot } from './plan'
import { flight, landing, type Waypoint } from './stairs'

// Only the player must go around a reserved seat. Its owner still needs access.
export type Floors = Pick<Map<Scene, Floor>, 'get'>
export function walkingFloors(life: Life): Floors {
  const cache = new Map<Scene, Floor>()
  // An outing on one storey should not rasterize every other floor's seats.
  function get(scene: Scene) {
    const cached = cache.get(scene)
    if (cached) return cached
    const floor = new Floor(scene.floor)
    for (const [id, a] of life.staff) {
      const seat = life.plan.seats.get(id)
      if (!seat || (a.visit && a.path.length)) continue
      const p = a.visit ? a : a.person.state === 'idle' ? seat.tea : seat.work
      if ((p.level ?? 1) !== scene.level || sceneAt(life.plan, p) !== scene) continue
      floor.add({ x: p.x - 9, y: p.y - 3, w: 18, h: 6 })
    }
    cache.set(scene, floor)
    return floor
  }
  return { get }
}
export function floorOn(scene: Scene, floors?: Floors) {
  return floors?.get(scene) ?? scene.floor
}

function corridor(plan: Plan, p: Point) {
  const wing = wingAt(plan, p.x)
  const area = areaAt(wing, p)
  const door = plan.doors.find((d) => d.project === wing.project.id && d.area === area)
  return { x: door?.x ?? p.x, y: wing.rooms.hall.y }
}

// Only split long journeys. Both shared paths run the entire width of the site.
function groundTrip(plan: Plan, floor: Floor, from: Point, to: Point): Waypoint[] {
  if (Math.abs(to.x - from.x) < span) return floor.route(from, to)
  if (floor.clear(from, to)) return [{ x: to.x, y: to.y, expressLength: distance(from, to) }]
  const bottom = plan.wings[0].bottom
  const outside = Math.max(from.y, to.y) >= bottom
  const connect = (p: Point) =>
    outside ? { x: p.y >= bottom ? p.x : wingAt(plan, p.x).x, y: plan.court.y } : corridor(plan, p)
  const exit = connect(from)
  const entry = connect(to)
  if (!floor.clear(exit, entry)) return floor.route(from, to)
  const before = floor.route(from, exit)
  const after = floor.route(entry, to)
  if (!before.length || !after.length) return []
  if (!distance(from, exit)) before.pop()
  if (!distance(to, entry)) after.pop()
  return [...before, { ...entry, expressLength: distance(exit, entry) }, ...after]
}

export function route(plan: Plan, from: Spot, to: Spot, floors?: Floors): Waypoint[] {
  const start = wingAt(plan, from.x),
    end = wingAt(plan, to.x)
  const first = from.level ?? 1,
    last = to.level ?? 1
  if (!wingOn(plan, start.project.id, first) || !wingOn(plan, end.project.id, last)) return []
  const path: Waypoint[] = []
  let current = from
  function across(dest: Spot) {
    if (!distance(current, dest)) return true
    const scene = sceneAt(plan, current),
      floor = floorOn(scene, floors)
    const steps =
      scene.level === 1
        ? groundTrip(plan, floor, current, dest)
        : floor.route(current, dest).map((p) => ({ ...p, level: scene.level }))
    if (!steps.length) return false
    path.push(...steps)
    current = steps.at(-1)!
    return true
  }
  function stairs(x: number, fromLevel: number, toLevel: number) {
    const sign = Math.sign(toLevel - fromLevel)
    for (let level = fromLevel; level !== toLevel; level += sign) {
      const entry = landing(x, level, sign)
      if (!across(entry) || distance(current, entry) > 0.01) return false
      const steps = flight(x, level, sign)
      path.push(...steps)
      current = steps.at(-1)!
    }
    return true
  }
  // Adjacent upper offices have no shared corridor. Change buildings at ground level.
  const via = start === end ? Math.min(first, last) : 1
  if (!stairs(start.x, first, via) || !stairs(end.x, via, last) || !across(to)) return []
  return path
}

export function pace(from: Point, path: Waypoint[]) {
  const next = path[0]
  if (next.stair) return 108
  if (next.expressLength) {
    // Accelerate only on long, unobstructed stretches. Approach both ends at
    // ordinary running speed so neither a doorway nor a corner is skipped.
    const left = distance(from, next)
    const ramp = Math.max(0, Math.min(left, next.expressLength - left))
    return Math.min(1080, 175 + ramp * 1.5, 320 + next.expressLength * 0.21)
  }
  const remaining = distance(from, path.at(-1)!)
  return Math.min(175, 75 + remaining * 0.55)
}

export function available(life: Life, spot: Spot) {
  for (const a of life.staff.values()) {
    if (a.level !== (spot.level ?? 1)) continue
    if (distance(a, spot) < 16) return false
    if (a.action === 'break' && distance(a.path.at(-1) ?? a, spot) < 16) return false
  }
  return true
}

export function sitDown(life: Life, floor: Floor, from: Point, item: Item) {
  const side = from.x < item.x ? -1 : 1
  const offsets = item.kind === 'sofa' ? [side * 8, -side * 8] : [0]
  for (const x of offsets) {
    const spot = { x: item.x + x, y: item.y + 3, level: item.level }
    if (!available(life, spot) || !floor.free(spot)) continue
    const path = floor.route(from, spot)
    if (path.length) return path
  }
  return []
}

// Slide along a jamb towards the nearby opening when pushing straight into its edge.
export function slide(scene: Scene, floor: Floor, point: Point, dy: number) {
  const door = scene.doors.find(
    (d) =>
      (d.y - point.y) * dy >= 0 &&
      Math.abs(d.y - point.y) < 14 &&
      Math.abs(d.x - point.x) < (d.area === 'garden' ? 54 : 34),
  )
  if (!door) return
  const x = point.x + Math.sign(door.x - point.x) * Math.abs(dy)
  if (floor.free({ x, y: point.y })) point.x = x
}
