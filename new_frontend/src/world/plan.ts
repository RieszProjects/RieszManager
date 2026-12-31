import { internRow, projectSeeds } from './studios'
import type { Project, Person } from '../data'
import type { Kind } from '../art/furniture'
import type { GardenKind } from '../art/garden'
import type { SocialKind } from '../art/social'
import { Floor, type Point, type Rect } from './geometry'
import { allocate, type Team } from './levels'
import { buildRooms, buildShop, fit } from './rooms'
import { furnishCourt } from './courtyard'
import type { Stair } from './stairs'

export const span = 576
export const wallHeight = 34
export const loungeStride = 72
export const areas = {
  work: '办公室',
  study: '实习室',
  archive: '仓库',
  hall: '长廊',
  lobby: '接待室',
  tea: '茶水间',
  garden: '花园',
  meeting: '会议室',
  shop: '小卖部',
}
export type Area = keyof typeof areas
export type Spot = Point & { level?: number }
export type Item = Spot & {
  kind: Kind | GardenKind | SocialKind | 'curio'
  owner?: string
  project: string
  variant: number
  width: number
  compact?: boolean
  tableStyle?: number
  touchedUntil?: number
}
export type Seat = {
  project: string
  level: number
  slot?: number
  internSlot?: number
  work: Spot
  tea: Spot
  visitor: Spot
  loungeDir: 'left' | 'right'
}
export type Door = Point & { area: Area; project: string }
export type Wing = {
  x: number
  project: Project
  level: number
  total: number
  internCapacity: number
  members: string[]
  seed: number
  top: number
  west: number
  east: number
  bottom: number
  rooms: Record<Area, Spot>
}
export type Scene = {
  level: number
  floor: Floor
  wings: Wing[]
  items: Item[]
  walls: Rect[]
  doors: Door[]
  stairs: Stair[]
  court: Spot
  shop: Spot
}
export type Plan = Scene & {
  byProject: Map<string, Wing>
  upstairs: Map<string, Scene[]>
  seats: Map<string, Seat>
}

export function wingAt(plan: Scene, x: number) {
  const index = Math.floor((x + span / 2) / span)
  return plan.wings[Math.max(0, Math.min(plan.wings.length - 1, index))]
}
export function wingOn(plan: Plan, project: string, level: number) {
  return level === 1 ? plan.byProject.get(project) : plan.upstairs.get(project)?.[level - 2]?.wings[0]
}
export function sceneAt(plan: Plan, p: Spot): Scene {
  if (!p.level || p.level === 1) return plan
  return plan.upstairs.get(wingAt(plan, p.x).project.id)?.[p.level - 2] ?? plan
}
export function areaAt(wing: Wing, p: Point): Area {
  const u = p.x - wing.x
  if (p.y < 0) return u < -152 ? (wing.level > 1 ? 'tea' : 'archive') : u > 152 ? 'study' : 'work'
  if (p.y < 96) return 'hall'
  if (p.y >= wing.bottom + 248) return 'shop'
  if (Math.abs(u) < 48 || p.y >= wing.bottom) return 'garden'
  if (u < 0 && p.y >= 216) return 'meeting'
  return u < 0 ? 'lobby' : 'tea'
}

function scene(wings: Wing[], court: Spot): Scene {
  const level = wings[0].level
  const shop = { x: court.x, y: court.y + 184 }
  const floor = new Floor((p) => {
    const wing = level === 1 ? wings[Math.floor((p.x + span / 2) / span)] : wings[0]
    if (!wing || Math.abs(p.x - wing.x) > span / 2) return false
    if (level === 1 && p.y >= wing.bottom + 228)
      return Math.abs(p.x - shop.x) < (p.y < shop.y ? 24 : 144) && p.y < shop.y + 176
    const top = p.x < wing.x - 152 ? wing.west : p.x > wing.x + 152 ? wing.east : wing.top
    return p.y >= top && p.y < (level === 1 ? wing.bottom + 228 : 0)
  })
  return { level, floor, wings, items: [], walls: [], doors: [], stairs: [], court, shop }
}

function makeWing(
  project: Project,
  x: number,
  bottom: number,
  teams: Team[],
  index: number,
  court: Spot,
  seed: number,
): Wing {
  const level = index + 1
  const interns = teams[index].interns.length
  const members = teams[index].staff.concat(teams[index].interns).flatMap((p) => (p ? [p.id] : []))
  const top = -280
  const east = Math.min(top, internRow(Math.max(0, interns - 1)) - 70)
  const west = index === 0 ? top : Math.min(top, -72 - Math.ceil((10 + interns) / 4) * 80)
  return {
    x,
    project,
    level,
    seed,
    total: teams.length,
    internCapacity: interns,
    members,
    top,
    bottom,
    west,
    east,
    rooms: {
      work: { x, y: -88, level },
      archive: { x: x - 248, y: -48 },
      study: { x: x + 224, y: -40, level },
      lobby: { x: x - 168, y: 136 },
      hall: { x, y: 40 },
      tea: index ? { x: x - 208, y: -80, level } : { x: x + 168, y: 136 },
      garden: { x, y: bottom + 64 },
      meeting: { x: x - 168, y: 248 },
      shop: { x: court.x, y: court.y + 218 },
    },
  }
}

// Ground floors share the hall and garden. Every upper floor is a separate
// scene with its own walls, furniture and collision grid.
export function layout(projects: Project[], people: Person[], previous?: Plan): Plan {
  const byId = new Map(projects.map((p) => [p.id, p]))
  const order: Project[] = []
  for (const w of previous?.wings ?? []) {
    const p = byId.get(w.project.id)
    if (p) {
      order.push(p)
      byId.delete(p.id)
    }
  }
  order.push(...byId.values())
  if (!order.length) order.push({ id: '', name: '常青事务所', path: '' })
  const groups = new Map<string, Person[]>()
  for (const p of people) {
    if (!groups.has(p.project)) groups.set(p.project, [])
    groups.get(p.project)!.push(p)
  }
  const teams = order.map(({ id }) => allocate(id, groups.get(id) ?? [], previous))
  const rows = Math.max(3, ...teams.map(([t]) => Math.ceil((t.staff.length + t.interns.length + 4) / 6)))
  const bottom = Math.max(280 + loungeStride * (rows - 1), previous?.wings[0].bottom ?? 0)
  const court = { x: ((order.length - 1) * span) / 2, y: bottom + 64 }
  const seeds = projectSeeds(order, previous)
  const wings = order.map((project, i) =>
    makeWing(project, i * span, bottom, teams[i], 0, court, seeds.get(project.id)!),
  )
  const ground = scene(wings, court)
  const seats = new Map<string, Seat>()
  const upstairs = new Map<string, Scene[]>()
  for (const [i, wing] of wings.entries()) {
    const others: Scene[] = []
    for (const [n, team] of teams[i].entries()) {
      const w = n ? makeWing(wing.project, wing.x, bottom, teams[i], n, court, wing.seed) : wing
      const floor = n ? scene([w], court) : ground
      buildRooms(floor, w, team, seats)
      if (n) others.push(floor)
    }
    upstairs.set(wing.project.id, others)
  }
  let variant = 0
  furnishCourt(wings, court, (kind, x, y) => fit(ground, '', kind, x, y, variant++ % 12))
  buildShop(ground)
  return { ...ground, byProject: new Map(wings.map((w) => [w.project.id, w])), upstairs, seats }
}
