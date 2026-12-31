import { addressOf, locate, inCourt, tenant, type Address } from './address'
import { distance, Floor, type Point } from './geometry'
import type { Life } from './life'
import { sharedRoom } from './commons'
import { areas, areaAt, sceneAt, wingAt, type Plan, type Spot } from './plan'
import { finishFlight, type Waypoint } from './stairs'
import { isCounter, reach, type Target } from './targets'
import { floorOn, route, type Floors } from './travel'

export function sameFloor(a: Spot, b: Spot) {
  return (a.level ?? 1) === (b.level ?? 1)
}

// A new piece of furniture can cover a saved spot. Keep the search on the
// requested side of walls, even if the nearest free tile is in another room.
export function arrival(life: Life, floors: Floors, address: Address): Spot | undefined {
  const { plan } = life
  const requested = locate(plan, address)
  if (!requested) return
  const scene = sceneAt(plan, requested)
  if (scene.level !== address.level) return
  const floor = floorOn(scene, floors)
  const project = tenant(plan, address)
  const safe = new Floor((point) => {
    if (!floor.free(point)) return false
    const at = addressOf(plan, { ...point, level: scene.level })
    if (address.room === 'garden' && at.room === 'court') return at.project === address.project
    if (at.room !== address.room) return false
    return at.room === 'shop' || at.room === 'court' || at.project === project || at.neighbor === project
  })
  for (const person of life.staff.values()) {
    if (person.entering > life.time || distance(person, requested) > 132 || sceneAt(plan, person) !== scene)
      continue
    safe.add({ x: person.x - 10, y: person.y - 12, w: 20, h: 24 })
  }
  if (safe.free(requested)) return requested
  const point = safe.nearest(requested)
  if (point) return { ...point, level: scene.level }
}

// A disappearing wing can remove the ground under a traveller without
// removing their destination. Rebuild only the unusable part of the walk.
export function rebase(old: Plan, plan: Plan, actor: Spot & { path: Waypoint[] }, camera?: Point) {
  const address = addressOf(old, actor)
  // The empty studio is playable while waiting for the first real tenant.
  // Its grounds and courtyard can move when a pair of offices arrives.
  if (!address.project) address.project = (plan.wings.find((w) => w.lot.index === 0) ?? plan.wings[0]).project.id
  let point = locate(plan, address)
  // Preserve the lawn under a walker when a new room grows into the
  // previous garden. A valid indoor tile is still the wrong place.
  const source = wingAt(sceneAt(old, actor), actor)
  const area = areaAt(source, actor)
  if (area === 'garden') {
    const garden = new Floor((p) => plan.floor.free(p) && areaAt(wingAt(plan, p), p) === 'garden')
    const shift = (plan.byProject.get(source.project.id)?.y ?? source.y) - source.y
    const anchor = { x: actor.x, y: actor.y + shift }
    if (!point || (address.room !== 'court' && actor.y < source.y + source.bottom)) point = anchor
    if (!garden.free(point)) {
      actor.path = []
      point = garden.nearest(point, false, 320) ?? plan.court
    }
  } else if (point && !actor.path[0]?.stair) {
    // The host can change while a visitor is still in the lounge. Its
    // replacement has the same room anchor but may use another arrangement.
    const next = sceneAt(plan, point)
    if (!next.floor.free(point) || (!source.project.id && areaAt(wingAt(next, point), point) !== area)) {
      const room = new Floor((p) => next.floor.free(p) && areaAt(wingAt(next, p), p) === area)
      const safe = room.nearest(point, false, 128) ?? next.floor.nearest(point)
      actor.path = []
      point = safe && { ...safe, level: next.level }
    }
  }
  if (!point || !sceneAt(plan, point).floor.contains(point)) {
    actor.path = []
    const wing = wingAt(plan, actor)
    if (actor.level === 1 && plan.floor.free(actor)) point = actor
    else point = wing.rooms.hall
  }
  const dx = point.x - actor.x
  const dy = point.y - actor.y
  if (camera) {
    camera.x += dx
    camera.y += dy
  }
  for (const step of finishFlight(actor.path)) {
    step.x += dx
    step.y += dy
  }
  actor.x = point.x
  actor.y = point.y
  actor.level = point.level ?? 1
}

export function unobstructed(plan: Plan, floors: Floors, from: Spot, path: Waypoint[]) {
  if (!path[0]?.stair && !floorOn(sceneAt(plan, from), floors).free(from)) return false
  return path.every((p, i) => p.stair || floorOn(sceneAt(plan, p), floors).clear(path[i - 1] ?? from, p))
}

// Approach the landing while someone is climbing. The stairwell itself is
// solid and a visitor cannot stop halfway through the flight to talk.
export function rendezvous(a: Target): Spot {
  if ('person' in a && a.path[0]?.stair) return finishFlight(a.path).at(-1)!
  return a
}

export function canUse(life: Life, from: Spot, a: Target) {
  if ('person' in a && (a.entering > life.time || a.action === 'leave' || a.path[0]?.stair)) return false
  if (isCounter(a) && from.y < a.y) return false
  if (!sameFloor(from, a) || distance(from, a) > reach(a)) return false
  const scene = sceneAt(life.plan, from)
  return scene === sceneAt(life.plan, a) && scene.floor.clear(a, from, true)
}

// Keep visitors outside the silhouette of a seated person, on their own floor.
export function approach(life: Life, floors: Floors, from: Spot, target: Target) {
  const to = rendezvous(target)
  const scene = sceneAt(life.plan, to),
    f = floorOn(scene, floors)
  const choices: Spot[] = []
  const range = reach(target)
  const counter = isCounter(target)
  // The line between the chair and a table is often narrower than the
  // routing grid. Include aligned stops before considering grid nodes.
  if ('person' in target && !target.path.length) {
    for (const offset of [-20, 20])
      for (const p of [
        { x: to.x + offset, y: to.y },
        { x: to.x, y: to.y + offset },
      ])
        if (f.free(p) && scene.floor.clear(to, p, true)) choices.push({ ...p, level: scene.level })
  }
  const band = Math.floor(range / 8) * 8
  for (let x = -band; x <= band; x += 8)
    for (let y = -band; y <= band; y += 8) {
      const p = { x: Math.round(to.x / 8) * 8 + x, y: Math.round(to.y / 8) * 8 + y, level: scene.level }
      if (counter && p.y < to.y) continue
      const d = distance(p, to)
      if (d >= 15 && d <= range && f.free(p) && scene.floor.clear(to, p, true)) choices.push(p)
    }
  // A display is viewed from the side or from one full character-length
  // in front. Avoid stopping with the visitor's head over the exhibit.
  const cost = (p: Spot) => {
    const masksDisplay =
      'kind' in target && target.kind === 'curio' && Math.abs(p.x - to.x) < 29 && p.y - to.y < 34
    const behindPrinter =
      'kind' in target && target.kind === 'printer' && (p.y < to.y + 4 || Math.abs(p.x - to.x) < 16)
    const masksCounter =
      counter && p.y - to.y < Math.min(28, range - 7) && Math.abs(p.x - to.x) < target.width / 2 + 6
    return distance(p, from) + (masksDisplay || masksCounter || behindPrinter ? 96 : 0)
  }
  choices.sort((a, b) => cost(a) - cost(b))
  if ('person' in target && target.action === 'break' && !target.path.length) {
    const seat = life.plan.seats.get(target.person.id)
    if (seat && f.free(seat.visitor)) choices.unshift(seat.visitor)
  }
  for (const spot of choices) {
    const path = route(life.plan, from, spot, floors)
    if (path.length && distance(path.at(-1)!, to) <= range) return path
  }
  return []
}

export function location(plan: Plan, p: Spot, visiting?: string) {
  const wing = wingAt(sceneAt(plan, p), p)
  const area = areaAt(wing, p)
  const garden = area === 'garden'
  const central = inCourt(plan, p)
  const zone = garden
    ? central
      ? 'court'
      : 'garden'
    : area === 'shop'
      ? 'shop'
      : JSON.stringify([wing.project.id, wing.level, area])
  const shared = sharedRoom(area, wing.level)
  const project =
    shared && area !== 'shop' && visiting && wing.common.projects.includes(visiting) ? visiting : wing.project.id
  const floor = wing.total > 1 ? wing.level + ' 楼 · ' : ''
  const label = garden
    ? central
      ? '中央庭院'
      : '花园'
    : shared
      ? areas[area]
      : wing.project.name + ' · ' + floor + areas[area]
  return { wing, area, garden, zone, label, project }
}
