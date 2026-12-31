import type { Target } from './targets'
import { sharedRoom } from './commons'
import { duckPond } from './courtyard'
import type { Life } from './life'
import type { Animal } from './pets'

import { areaAt, sceneAt, wingAt, wingOn, type Area, type Plan, type Spot } from './plan'

// Indoor addresses follow their project. Shared facilities follow the centre
// of the garden, which may be on the boundary between two projects.
export type Address = {
  neighbor?: string
  project: string
  level: number
  room: Area | 'court'
  dx: number
  dy: number
}

export function inCourt(plan: Plan, p: Spot) {
  if ((p.level ?? 1) !== 1 || p.y < Math.max(102, plan.court.y - 64)) return false
  const dx = Math.abs(p.x - plan.court.x)
  if (p.y < plan.shop.y - 36) return dx < 166
  // Include both banks and the path behind the shop. They move with the
  // spring when offices expand, even where a bank meets an entrance path.
  const pond = duckPond(plan.shop)
  return dx < plan.shop.x - pond.x + pond.width + 30 && p.y < pond.y + pond.depth + 30
}

export function addressOf(plan: Plan, p: Spot): Address {
  const wing = wingAt(plan, p)
  const local = wingOn(plan, wing.project.id, p.level ?? 1) ?? wing
  let room: Address['room'] = areaAt(local, p)
  if (room === 'garden') {
    // The approach grows at its far end. An explicit map pin belongs to the
    // wing, even when that entrance currently coincides with the fountain path.
    if (inCourt(plan, p) && p !== wing.rooms.garden) room = 'court'
    else if (p.y < wing.y + wing.bottom && Math.abs(p.x - wing.x) < 48 && p.y >= wing.y + 96) room = 'hall'
  }
  const base = room === 'court' ? plan.court : local.rooms[room]
  const address: Address = {
    project: wing.project.id,
    level: local.level,
    room,
    dx: p.x - base.x,
    dy: p.y - base.y,
  }
  // The same pavilion can be approached from either office. Remember its
  // other tenant if the physical host moves out before a visit finishes.
  if (room !== 'court' && room !== 'shop' && sharedRoom(room, local.level))
    address.neighbor = wing.common.projects.find((id) => id !== address.project)
  return address
}

export function tenant(plan: Plan, address: Address) {
  const { project, room, level, neighbor } = address
  if (neighbor && level === 1 && room !== 'court' && sharedRoom(room, level) && !plan.byProject.has(project))
    return neighbor
  return project
}

export function locate(plan: Plan, address: Address): Spot | undefined {
  const { room, level } = address
  const project = tenant(plan, address)
  const base =
    room === 'court'
      ? plan.court
      : room === 'shop'
        ? plan.wings[0].rooms.shop
        : wingOn(plan, project, level)?.rooms[room]
  if (base) return { x: base.x + address.dx, y: base.y + address.dy, level: address.level }
}

// Keep the intent independent of the path. People can change floors and the
// garden can move; a newly occupied desk must not inherit an earlier click.
export type Subject =
  { person: string } | { animal: Animal['kind'] } | { fixture: string; address: Address; owner?: string }

export function subject(plan: Plan, target: Target): Subject {
  if ('person' in target) return { person: target.person.id }
  if ('moving' in target) return { animal: target.kind }
  const anchor = addressOf(plan, target)
  return { fixture: target.kind, address: anchor, owner: 'owner' in target ? target.owner : undefined }
}

export function findTarget(life: Life, s: Subject, animals: Animal[]): Target | undefined {
  if ('person' in s) {
    const who = life.staff.get(s.person)
    return who?.action === 'leave' ? undefined : who
  }
  if ('animal' in s) return animals.find((a) => a.kind === s.animal)
  const p = locate(life.plan, s.address)
  if (!p) return
  const scene = sceneAt(life.plan, p)
  if (s.fixture === 'stairs') return scene.stairs.find((a) => a.x === p.x && a.y === p.y)
  return scene.items.find((a) => a.kind === s.fixture && a.x === p.x && a.y === p.y && a.owner === s.owner)
}
