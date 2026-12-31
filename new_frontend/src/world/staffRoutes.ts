import type { Worker, Actor } from './life'
import { distance, inside, crosses, Floor } from './geometry'
import { areaAt, wingAt, wingOn, sceneAt, type Plan, type Spot, type Scene } from './plan'
import { finishFlight } from './stairs'
import { route } from './travel'

// A visitor who stops in the aisle should not send passing staff around the
// building. Replace only the obstructed part, with two clear corners at most.
export function passVisitor(plan: Plan, a: Worker, guest: Actor) {
  if (a.level !== guest.level || a.path[0]?.stair || distance(a, guest) > 33) return
  const zone = { x: guest.x - 12, y: guest.y - 9, w: 24, h: 18 }
  if (inside(a, zone) || !crosses(a, a.path[0], zone)) return
  const i = a.path.findIndex((step) => !inside(step, zone))
  if (i < 0 || a.path[i].stair) return
  const end = a.path[i],
    dx = guest.x - a.x,
    dy = guest.y - a.y
  const vertical = Math.abs(dy) > Math.abs(dx)
  const dir = Math.sign(vertical ? dy : dx)
  const near = Math.sign(vertical ? end.x - guest.x : end.y - guest.y) || Math.sign(vertical ? -dx : -dy) || 1
  const floor = sceneAt(plan, a).floor
  for (const side of [near, -near]) {
    const corners = [-1, 1].map((sign) => ({
      x: guest.x + (vertical ? side : dir * sign) * 14,
      y: guest.y + (vertical ? dir * sign : side) * 11,
      level: a.level,
    }))
    const points = [...corners, end]
    if (
      points.every((p, j) => {
        const start = points[j - 1] ?? a
        return !crosses(start, p, zone) && floor.clear(start, p)
      })
    ) {
      a.path.splice(0, i, ...corners)
      return
    }
  }
}

export function commute(plan: Plan, a: Worker, target: Spot) {
  const points: Spot[] = []
  // Cross thresholds straight on. Turn in the hall, clear of the foreground wall.
  const source = wingAt(plan, a)
  const dest = wingAt(plan, target)
  const ground = a.level === 1 && (target.level ?? 1) === 1
  const seat = plan.seats.get(a.person.id)
  const seated = seat && distance(a, seat.tea) < 0.01 && a.level === seat.level
  // Leave and return on the open side of a sofa, never across a neighbour.
  if (seat && seated && a.action !== 'break') points.push(seat.visitor)
  if (ground) {
    const from = areaAt(source, a),
      to = areaAt(dest, target)
    const v = a.y - source.y
    const outside =
      from === 'shop' || (from === 'garden' && (v >= source.bottom || Math.abs(a.x - source.x) > 288 || v < 0))
    const outdoors = to === 'shop' || (to === 'garden' && target.y >= dest.y + dest.bottom)
    const enter = (x: number, y: number) => points.push({ x, y: dest.y + y })
    const exit = (x: number, y: number) => points.push({ x, y: source.y + y })
    if (from === 'garden' && !outside && !outdoors && a.action !== 'leave') exit(source.x + 14, 56)
    if ((from === 'work' || from === 'study') && (target.y > dest.y + 96 || outdoors)) {
      const x = source.rooms[from].x
      if (v < -96) exit(x, v + 8)
      if (v < -40) exit(x, -40)
      exit(x, 40)
    }
    if (from === 'tea' && (target.y < dest.y + 96 || outdoors)) {
      exit(source.rooms.tea.x, 128)
      exit(source.rooms.tea.x, 48)
    }
    if (outdoors && !outside && source.y === dest.y) {
      exit(source.x - 14, 52)
      exit(source.x - 14, 132)
    }
    if (outside && !outdoors && source.y === dest.y && a.action !== 'leave') {
      enter(dest.x + 14, 132)
      enter(dest.x + 14, 52)
    }
    if (a.action === 'leave' && !outside && v < 96) exit(source.x - 14, 52)
    if (a.action === 'break' && from !== 'tea') {
      enter(dest.rooms.tea.x, 48)
      enter(dest.rooms.tea.x, 128)
    }
    if ((outside || v > 96) && (to === 'work' || to === 'study')) {
      enter(dest.rooms[to].x, 40)
      enter(dest.rooms[to].x, -40)
    }
  }
  if (a.action === 'work' && (distance(a, target) > 10 || a.level !== target.level))
    points.push({ ...target, y: target.y + 8 })
  if (seat && !seated && a.action === 'break') points.push(seat.visitor)
  points.push(target)
  a.path = finishFlight(a.path)
  const from = a.path.at(-1) ?? a
  if (points.length === 1 && !distance(from, target) && (from.level ?? 1) === (target.level ?? 1)) return
  // Leave enough space beside assigned seats for the person already
  // sitting there, including when two colleagues swap activities together.
  const overlays = new Map<Scene, Floor>()
  if (seat) {
    const room = wingOn(plan, seat.project, seat.level)!
    const scene = sceneAt(plan, seat.work)
    const floor = new Floor(scene.floor)
    for (const id of (seat.level === 1 ? room.common.guests.keys() : room.members)) {
      if (id === a.person.id) continue
      const other = plan.seats.get(id)!
      floor.add({ x: other.work.x - 7, y: other.work.y - 6, w: 14, h: 12 })
      floor.add({ x: other.tea.x - 7, y: other.tea.y - 2, w: 14, h: 4 })
    }
    overlays.set(scene, floor)
  }
  for (const point of points) {
    const from = a.path.at(-1) ?? a
    const steps = route(plan, from, point, overlays)
    if (steps.length || !distance(from, point)) a.path.push(...steps)
    else a.path.push(...route(plan, from, point))
  }
}
