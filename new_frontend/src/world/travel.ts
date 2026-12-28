import { distance, Floor, type Point } from './geometry'
import type { Life } from './life'
import { wingAt, type Item, type Plan } from './plan'

// A person resting or on their way to rest reserves a place on the sofa.
// Only the player's routes use these footprints. Staff can still reach their own places.
export function walkingFloor(life: Life) {
  const room = life.plan.floor
  const floor = new Floor(room)
  for (const [id, a] of life.staff) {
    const seat = life.plan.seats.get(id)
    if (!seat || a.person.state !== 'idle') continue
    const { x, y } = seat.tea
    floor.add({ x: x - 9, y: y - 3, w: 18, h: 6 })
  }
  return floor
}

// Cross between wings on the same open stretch of carpet, even for a short trip.
export function route(plan: Plan, floor: Floor, from: Point, to: Point) {
  const a = wingAt(plan, from.x).rooms.hall
  const b = wingAt(plan, to.x).rooms.hall
  if (a === b) return floor.route(from, to)
  const before = floor.route(from, a)
  const after = floor.route(b, to)
  if (!before.length || !after.length) return []
  return [...before, b, ...after]
}

// Only the clear, straight run between doors gets the long-distance speed-up.
// Slow down before taking a bend and ease into the final few steps.
export function pace(from: Point, path: Point[]) {
  const remaining = distance(from, path.at(-1)!)
  const next = path[0]
  const hall = next.y === 40 && from.y === next.y
  if (hall && Math.abs(next.x - from.x) > 64) return Math.min(1200, 260 + Math.abs(next.x - from.x) * 0.65)
  return Math.min(175, 75 + remaining * 0.55)
}

export function available(life: Life, spot: Point) {
  for (const a of life.staff.values()) {
    if (distance(a, spot) < 16) return false
    if (a.action === 'break' && distance(a.path.at(-1) ?? a, spot) < 16) return false
  }
  return true
}

export function sitDown(life: Life, floor: Floor, from: Point, item: Item) {
  const side = from.x < item.x ? -1 : 1
  const offsets = item.kind === 'sofa' ? [side * 8, -side * 8] : [0]
  for (const x of offsets) {
    const spot = { x: item.x + x, y: item.y + 3 }
    if (!available(life, spot) || !floor.free(spot)) continue
    const path = floor.route(from, spot)
    const end = path.at(-1)
    if (end && floor.clear(end, spot)) return [...path, spot]
  }
  return []
}

// Slide along a jamb towards the nearby opening when pushing straight into its edge.
export function slide(plan: Plan, point: Point, dy: number) {
  const door = plan.doors.find(
    (d) =>
      (d.y - point.y) * dy >= 0 &&
      Math.abs(d.y - point.y) < 14 &&
      Math.abs(d.x - point.x) < (d.area === 'garden' ? 54 : 34),
  )
  if (!door) return
  const x = point.x + Math.sign(door.x - point.x) * Math.abs(dy)
  if (plan.floor.free({ x, y: point.y })) point.x = x
}
