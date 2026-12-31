import type { Target } from './targets'
import type { Life } from './life'
import type { Animal } from './pets'

import { areaAt, sceneAt, wingAt, wingOn, type Area, type Plan, type Spot } from './plan'

// Indoor addresses follow their project. Shared facilities follow the centre
// of the garden, which may be on the boundary between two projects.
export type Address = { project: string; level: number; room: Area | 'court'; dx: number; dy: number }

export function inCourt(plan: Plan, p: Spot) {
  return (
    (p.level ?? 1) === 1 && p.y >= plan.wings[0].bottom && p.y < plan.shop.y && Math.abs(p.x - plan.court.x) < 166
  )
}

export function addressOf(plan: Plan, p: Spot, sharedGarden = false): Address {
  const wing = wingAt(plan, p.x)
  const local = wingOn(plan, wing.project.id, p.level ?? 1) ?? wing
  let room: Address['room'] = areaAt(local, p)
  if (room === 'garden') {
    // The approach grows at its far end. An explicit map pin belongs to the
    // wing, even when that entrance currently coincides with the fountain path.
    if (p.y < wing.bottom) room = 'hall'
    else if (sharedGarden || (inCourt(plan, p) && p !== wing.rooms.garden)) room = 'court'
  }
  const base = room === 'court' ? plan.court : local.rooms[room]
  return { project: wing.project.id, level: local.level, room, dx: p.x - base.x, dy: p.y - base.y }
}

export function locate(plan: Plan, address: Address): Spot | undefined {
  const { room, project, level } = address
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
  const anchor = addressOf(plan, target, !target.project)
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
