import type { Project, Person } from '../data'
import type { Kind } from '../art/furniture'
import type { GardenKind } from '../art/garden'
import { Floor, type Point, type Rect } from './geometry'

export const span = 576
export const wallHeight = 34
const receptionSeat = 205
const tableOffset = 33
const loungeStride = 72
// The south wall stands in front of the room. Leave room for its full face and the table shadow.
const loungeDepth = receptionSeat + tableOffset + wallHeight + 8
export const areas = {
  work: '办公室',
  study: '实习室',
  archive: '仓库',
  hall: '长廊',
  lobby: '接待室',
  tea: '茶水间',
  garden: '花园',
}
export type Area = keyof typeof areas
export type Item = Point & {
  kind: Kind | GardenKind
  owner?: string
  project: string
  variant: number
  width: number
}
export type Seat = { work: Point; tea: Point; visitor: Point }
export type Door = Point & { area: Area; project: string }
export type Wing = { x: number; project: Project; top: number; bottom: number; rooms: Record<Area, Point> }
export type Plan = {
  floor: Floor
  wings: Wing[]
  items: Item[]
  walls: Rect[]
  doors: Door[]
  seats: Map<string, Seat>
}
export const dimensions = {
  desk: 48,
  bench: 36,
  chair: 18,
  plant: 22,
  bookcase: 48,
  sofa: 54,
  coffee: 34,
  water: 14,
  printer: 24,
  table: 40,
  board: 42,
  lamp: 16,
  clock: 22,
  flower: 16,
  cat: 20,
  rabbit: 14,
  bird: 10,
  tree: 72,
  bush: 32,
  fountain: 64,
  seat: 44,
  tuft: 12,
  fence: 16,
}

export function wingAt(plan: Plan, x: number) {
  return plan.wings[Math.max(0, Math.min(plan.wings.length - 1, Math.floor((x + 288) / span)))]
}
export function areaAt(wing: Wing, p: Point): Area {
  const u = p.x - wing.x
  if (p.y < 0) return u < -152 ? 'archive' : u > 152 ? 'study' : 'work'
  if (p.y < 96) return 'hall'
  if (Math.abs(u) < 48 || p.y >= wing.bottom) return 'garden'
  return u < 0 ? 'lobby' : 'tea'
}

// Keep the wing and seat order stable while activity changes the server's sort order.
export function layout(projects: Project[], people: Person[], previous?: Plan): Plan {
  const floor = new Floor((p) => {
    const wing = wings[Math.floor((p.x + 288) / span)]
    return !!wing && p.y >= wing.top && p.y < wing.bottom + 182
  })
  const walls: Rect[] = [],
    doors: Door[] = [],
    items: Item[] = [],
    seats = new Map<string, Seat>()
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
  const wings: Wing[] = order.map((project, index) => {
    const x = index * span,
      id = project.id,
      team = groups.get(id) ?? []
    const regular = team.filter((p) => !p.intern),
      interns = team.filter((p) => p.intern)
    const rows = Math.max(2, Math.ceil(regular.length / 4), Math.ceil(interns.length / 2))
    const lounges = Math.max(1, Math.ceil(team.length / 6))
    const old = previous?.wings.find((w) => w.project.id === id)
    const top = Math.min(-64 - rows * 72, old?.top ?? 0),
      bottom = Math.max(loungeDepth + loungeStride * (lounges - 1), old?.bottom ?? 0)
    const rooms: Record<Area, Point> = {
      work: { x, y: -88 },
      archive: { x: x - 248, y: -48 },
      study: { x: x + 224, y: -40 },
      lobby: { x: x - 168, y: 144 },
      hall: { x, y: 40 },
      tea: { x: x + 168, y: 136 },
      garden: { x, y: bottom + 64 },
    }
    function wall(u: number, y: number, w: number, h: number) {
      const b = { x: x + u, y, w, h }
      walls.push(b)
      floor.add(b)
    }
    const variants = new Map<string, number>()
    function object(kind: Item['kind'], u: number, y: number, owner?: string) {
      const width = dimensions[kind]
      const variant = variants.get(kind) ?? index
      variants.set(kind, variant + 1)
      items.push({ x: x + u, y, kind, project: id, width, owner, variant })
      if (kind === 'tuft') return
      const w = kind === 'tree' ? 18 : kind === 'table' || kind === 'sofa' ? width : width - 2
      const h =
        kind === 'fountain'
          ? 28
          : kind === 'desk' || kind === 'bench'
            ? 18
            : kind === 'sofa'
              ? 10
              : kind === 'table'
                ? 22
                : kind === 'chair'
                  ? 6
                  : 10
      floor.add({ x: x + u - w / 2, y: y - h, w, h })
    }
    const door = (u: number, y: number, area: Area) => {
      doors.push({ x: x + u, y, project: id, area })
      const half = area === 'garden' ? 44 : 24
      for (const side of [-1, 1]) floor.add({ x: x + u + side * (half + 2) - 6, y: y - 8, w: 12, h: 16 })
    }
    wall(-288, top - 8, 576, 8)
    for (const u of [-288, 280]) {
      wall(u, top, 8, -top)
      wall(u, 96, 8, bottom - 96)
    }
    for (const u of [-152, 152]) {
      wall(u - 4, top, 8, -112 - top)
      wall(u - 4, -72, 8, 72)
    }
    for (const u of [-48, 48]) wall(u - 4, 96, 8, bottom - 96)
    let start = -288
    for (const [u, area] of [
      [-224, 'archive'],
      [0, 'work'],
      [224, 'study'],
    ] as const) {
      wall(start, -6, u - 24 - start, 12)
      door(u, 0, area)
      start = u + 24
    }
    wall(start, -6, 288 - start, 12)
    for (const sign of [-1, 1]) {
      const left = sign < 0 ? -288 : 48
      wall(left, 90, 96, 12)
      wall(left + 144, 90, 96, 12)
      door(sign * 168, 96, sign > 0 ? 'tea' : 'lobby')
      wall(left, bottom - 6, 240, 12)
    }
    door(0, 96, 'garden')
    if (!index) wall(-288, 0, 8, 96)
    if (index === order.length - 1) wall(280, 0, 8, 96)
    wall(-288, bottom + 182, 576, 8)
    wall(-288, bottom, 8, 188)
    wall(280, bottom, 8, 188)
    for (const u of [-123, 123]) object('plant', u, top + 18)
    object('board', 0, top + 16)
    object('printer', -120, -34)
    object('water', 122, -34)
    object('board', -110, 16)
    object('clock', -72, 18)
    object('lamp', 120, 16)
    object('plant', 168, 16)
    for (let y = -64; y >= top + 20; y -= 64) {
      object('bookcase', -252, y)
      object('bookcase', -187, y)
    }
    object('plant', 256, top + 14)
    object('lamp', 178, top + 15)
    object('coffee', 96, 134)
    object('water', 258, 120)
    object('flower', 125, 134)
    object('plant', 228, 122)
    object('board', -92, 119)
    object('clock', -252, 121)
    object('desk', -192, 158)
    object('chair', -192, 164)
    object('lamp', -226, 154)
    object('plant', -73, 160)
    // Keep an open grid row between the sofa and the full 22px tabletop sprite.
    function lounge(u: number, y: number, offset: number) {
      object('sofa', u, y)
      object('table', u + offset, y + tableOffset)
    }
    for (let y = receptionSeat; y + tableOffset + wallHeight <= bottom; y += loungeStride) {
      lounge(-106, y, 0)
      object('bookcase', -240, y)
      object('plant', -198, y)
    }
    const rests: Pick<Seat, 'tea' | 'visitor'>[] = []
    for (let row = 0; row < lounges; row++) {
      const y = 178 + row * loungeStride
      const groups = Math.max(2, Math.min(3, Math.ceil((team.length - row * 6) / 2)))
      for (const u of groups === 3 ? [96, 168, 240] : [104, 224]) {
        const v = y + (u < 128 ? 0 : u === 168 ? 8 : -8) + 3
        lounge(u, v, 4)
        // A visitor stands beyond the armrest, leaving the other cushion free.
        for (const side of [-1, 1]) {
          rests.push({
            tea: { x: x + u + side * 8, y: v + 3 },
            visitor: { x: x + u + side * (dimensions.sofa / 2 + 5), y: v + 3 },
          })
        }
      }
      if (groups === 2) {
        object('plant', 148, y - 8)
        object('lamp', 264, y + 12)
      }
    }

    function stations(staff: Person[], columns: number[], offset: number, kind: 'bench' | 'desk') {
      for (let i = 0; i < Math.max(staff.length, columns.length); i++) {
        const u = columns[i % columns.length],
          y = -68 - 72 * Math.floor(i / columns.length),
          p = staff[i]
        object(kind, u, y, p?.id)
        object('chair', u, y + 6, p?.id)
        if (p) seats.set(p.id, { work: { x: x + u, y: y + 12 }, ...rests[offset + i] })
      }
    }
    stations(regular, [-112, -48, 48, 112], 0, 'desk')
    stations(interns, [184, 248], regular.length, 'bench')
    object('fountain', -96, bottom + 96)
    object('seat', 96, bottom + 68)
    object('bush', 128, bottom + 64)
    object('bush', 61, bottom + 66)
    for (const u of [-246, -172, 160, 242]) {
      object('tree', u, bottom + 50 + (u % 3) * 8)
      object('bush', u + 16, bottom + 96)
      object('tree', u - 14, bottom + 166)
    }
    for (const u of [-56, 56]) object('bush', u, bottom + 24)
    return { x, project, top, bottom, rooms }
  })
  return { floor, walls, doors, items, seats, wings }
}
