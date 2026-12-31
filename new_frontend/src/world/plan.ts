import { allot, columnX, depth, rowAt, streets, type Campus, type Lot, type Row } from './campus'
import { projectSeeds } from './studios'
import type { Project, Person } from '../data'
import type { Kind } from '../art/furniture'
import type { GardenKind } from '../art/garden'
import type { SocialKind } from '../art/social'
import { Floor, type Point, type Rect } from './geometry'
import { allocate, type Team } from './levels'
import { buildRooms, buildShop, fit } from './rooms'
import { furnishCourt } from './courtyard'
import type { Stair } from './stairs'

export { span } from './campus'
export const wallHeight = 34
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
export type Portal = Point & { side: number }
export type Door = Point & { area: Area; project: string }
// x,y are the office doorway in world space. Room anchors are absolute;
// the four building extents describe the floor plan relative to that door.
export type Wing = Point & {
  lot: Lot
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
export type Wall = Rect & { wing?: Wing; outer?: boolean }
export type Scene = {
  campus: Campus
  level: number
  floor: Floor
  wings: Wing[]
  items: Item[]
  walls: Wall[]
  portals: Portal[]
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

export function wingAt(scene: Scene, p: Point) {
  if (scene.level > 1) return scene.wings[0]
  const row = rowAt(scene.campus, p.y)
  const wings = row.wings.length ? row.wings : scene.wings
  const cost = (w: Wing) => Math.abs(w.x - p.x) + (row.wings.length ? 0 : Math.abs(w.y - p.y))
  return wings.reduce((best, wing) => (cost(wing) < cost(best) ? wing : best))
}
export function wingOn(plan: Plan, project: string, level: number) {
  return level === 1 ? plan.byProject.get(project) : plan.upstairs.get(project)?.[level - 2]?.wings[0]
}
export function sceneAt(plan: Plan, p: Spot): Scene {
  if (!p.level || p.level === 1) return plan
  return plan.upstairs.get(wingAt(plan, p).project.id)?.[p.level - 2] ?? plan
}
export function areaAt(wing: Wing, p: Point): Area {
  const u = p.x - wing.x,
    v = p.y - wing.y
  if (wing.level === 1) {
    const shop = wing.rooms.shop
    if (Math.abs(p.x - shop.x) <= 144 && p.y >= shop.y && p.y <= shop.y + 176) return 'shop'
    const roof = u < -152 ? wing.west : u > 152 ? wing.east : wing.top
    if (Math.abs(u) > 288 || v < roof || v >= wing.bottom) return 'garden'
  }
  if (v < 0) return u < -152 ? (wing.level > 1 ? 'tea' : 'archive') : u > 152 ? 'study' : 'work'
  if (v < 96) return 'hall'
  if (Math.abs(u) < 48) return 'garden'
  if (u < 0 && v >= 216) return 'meeting'
  return u < 0 ? 'lobby' : 'tea'
}

function scene(wings: Wing[], campus: Campus): Scene {
  const wing = wings[0],
    level = wing.level
  const { court, shop, north, south, left, right } = campus
  const floor = new Floor((p) => {
    if (level === 1) return p.x > left + 6 && p.x < right - 6 && p.y > north + 4 && p.y < south - 4
    const u = p.x - wing.x,
      v = p.y - wing.y
    const top = u < -152 ? wing.west : u > 152 ? wing.east : wing.top
    return Math.abs(u) <= 288 && v >= top && v < 0
  })
  return { campus, level, floor, wings, items: [], walls: [], portals: [], doors: [], stairs: [], court, shop }
}

function makeWing(
  project: Project,
  lot: Lot,
  row: Row,
  teams: Team[],
  index: number,
  court: Spot,
  seed: number,
): Wing {
  const level = index + 1
  const interns = teams[index].interns.length
  const members = teams[index].staff.concat(teams[index].interns).flatMap((p) => (p ? [p.id] : []))
  const x = columnX(lot.column),
    { y, bottom } = row
  return {
    x,
    y,
    lot,
    project,
    level,
    seed,
    total: teams.length,
    internCapacity: interns,
    members,
    bottom,
    ...depth(interns, index > 0, seed),
    rooms: {
      work: { x, y: y - 88, level },
      archive: { x: x - 248, y: y - 48 },
      study: { x: x + 224, y: y - 40, level },
      lobby: { x: x - 168, y: y + 136 },
      hall: { x, y: y + 40 },
      tea: index ? { x: x - 208, y: y - 80, level } : { x: x + 168, y: y + 136 },
      garden: { x, y: row.path },
      meeting: { x: x - 168, y: y + 248 },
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
  const lots = allot(order, previous)
  const seeds = projectSeeds(order, previous)
  const campus = streets(
    lots,
    teams,
    order.map((p) => seeds.get(p.id)!),
    previous,
  )
  const rows = lots.map((lot) => campus.rows[lot.row - campus.rows[0].index])
  const build = (i: number, level: number) =>
    makeWing(order[i], lots[i], rows[i], teams[i], level, campus.court, seeds.get(order[i].id)!)
  const wings = order.map((_, i) => build(i, 0))
  wings.forEach((w, i) => rows[i].wings.push(w))
  for (const row of campus.rows) row.wings.sort((a, b) => a.x - b.x)
  const ground = scene(wings, campus)
  const seats = new Map<string, Seat>()
  const upstairs = new Map<string, Scene[]>()
  for (const [i, wing] of wings.entries()) {
    const others: Scene[] = []
    for (const [n, team] of teams[i].entries()) {
      const w = n ? build(i, n) : wing
      const floor = n ? scene([w], campus) : ground
      buildRooms(floor, w, team, seats)
      if (n) others.push(floor)
    }
    upstairs.set(wing.project.id, others)
  }
  let variant = 0
  furnishCourt(campus, (kind, x, y) => fit(ground, '', kind, x, y, variant++ % 12))
  buildShop(ground)
  return { ...ground, byProject: new Map(wings.map((w) => [w.project.id, w])), upstairs, seats }
}
