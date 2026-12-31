import { internRow, studio } from './studios'
import { loungeStride } from './campus'
import type { Area, Item, Scene, Seat, Wing } from './plan'
import { capacity, type Team } from './levels'
import { installStairs } from './stairs'

const dimensions = {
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
  curio: 36,
  conference: 88,
  presentation: 68,
  market: 88,
  pastry: 50,
  produce: 44,
}
const depth: Partial<Record<Item['kind'], number>> = {
  fountain: 28,
  desk: 18,
  bench: 18,
  table: 22,
  chair: 6,
  conference: 26,
  market: 34,
  pastry: 20,
  produce: 16,
}

export function fit(
  scene: Scene,
  project: string,
  kind: Item['kind'],
  x: number,
  y: number,
  variant: number,
  owner?: string,
  compact = false,
) {
  const width = compact ? dimensions.bench : dimensions[kind]
  const item: Item = { x, y, level: scene.level, kind, project, width, owner, variant, compact }
  scene.items.push(item)
  if (kind === 'tuft') return item
  const w = kind === 'tree' ? 18 : kind === 'table' || kind === 'sofa' ? width : width - 2
  const h = depth[kind] ?? 10
  scene.floor.add({ x: x - w / 2, y: y - h, w, h })
  return item
}

type Place = (kind: Item['kind'], u: number, y: number, owner?: string) => void
type Rest = Pick<Seat, 'tea' | 'visitor' | 'loungeDir'>

function groundLounge(wing: Wing, object: Place): Rest[] {
  const { x, bottom } = wing
  object('coffee', 96, 134)
  object('water', 258, 120)
  object('flower', 125, 134)
  object('plant', 228, 122)
  object('board', -92, 119)
  const reception = wing.seed % 3
  object(reception === 1 ? 'flower' : 'clock', -256, 121)
  const counter = reception === 2 ? -119 : -204
  object('desk', counter, 158)
  object('chair', counter, 164)
  object('lamp', counter + (reception === 2 ? 34 : -34), 154)
  object('plant', reception === 2 ? -236 : -73, 160)
  object('presentation', reception === 1 ? -99 : -240, 274)
  object('plant', reception === 1 ? -240 : -73, 250)
  object('conference', -168, 328)
  for (const u of [-190, -146]) for (const v of [292, 338]) object('chair', u, v)
  object('lamp', -255, 365)
  object('bookcase', -88, 372)
  // Keep an open grid row between the sofa and tabletop.
  const rests: Rest[] = []
  for (let y = 178, row = 0; y + 78 <= bottom; y += loungeStride, row++) {
    for (const u of [96, 168, 240]) {
      // The second and third rows trade one pair of seats for reading corners.
      if ((row === 1 || row === 2) && u === ((wing.seed + row) % 2 ? 96 : 240)) {
        object(row === 1 ? 'bookcase' : 'plant', u, y + 13)
        object(row === 1 ? 'flower' : 'table', u, y + 39)
        continue
      }
      const v = y + (u === 96 ? 0 : u === 168 ? 8 : -8) + 3
      object('sofa', u, v)
      object('table', u + 4, v + 33)
      for (const side of [-1, 1])
        rests.push({
          tea: { x: x + u + side * 8, y: wing.y + v + 3 },
          loungeDir: side < 0 ? 'right' : 'left',
          visitor: { x: x + u + side * (dimensions.sofa / 2 + 5), y: wing.y + v + 3 },
        })
    }
  }
  return rests
}

function upperLounge(wing: Wing, object: Place): Rest[] {
  const { x, west, level } = wing
  const rests: Rest[] = []
  object('coffee', -250, west + 20)
  object('flower', -218, west + 20)
  object('water', -180, west + 20)
  for (let row = 0; -91 - row * 80 >= west + 46; row++) {
    for (const u of [-251, -181]) {
      const y = (u === -251 ? -91 : -51) - row * 80
      object('sofa', u, y)
      for (const side of [-1, 1]) {
        const seat = x + u + side * 8
        rests.push({
          tea: { x: seat, y: wing.y + y + 3, level },
          loungeDir: side < 0 ? 'right' : 'left',
          visitor: { x: seat, y: wing.y + y + 23, level },
        })
      }
    }
  }
  return rests
}

function walls(scene: Scene, wing: Wing) {
  const { x, top, east, west, bottom, level } = wing
  function wall(u: number, y: number, w: number, h: number) {
    const b = { wing, x: x + u, y: wing.y + y, w, h, outer: h === 12 && (level > 1 || y === bottom - 6) }
    scene.walls.push(b)
    scene.floor.add(b)
  }
  function door(u: number, y: number, area: Area) {
    scene.doors.push({ x: x + u, y: wing.y + y, project: wing.project.id, area })
    const half = area === 'garden' ? 44 : 24
    for (const side of [-1, 1])
      scene.floor.add({ x: x + u + side * (half + 2) - 6, y: wing.y + y - 8, w: 12, h: 16 })
  }
  wall(-288, west - 8, 136, 8)
  wall(-152, top - 8, 304, 8)
  wall(152, east - 8, 136, 8)
  wall(-288, west, 8, -west)
  wall(280, east, 8, -east)
  for (const u of [-152, 152]) {
    const roof = u < 0 ? west : east
    wall(u - 4, roof, 8, -112 - roof)
    wall(u - 4, -72, 8, 72)
  }
  if (level > 1) {
    wall(-288, -6, 576, 12)
    return
  }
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
  for (const u of [-288, 280]) wall(u, 96, 8, bottom - 96)
  for (const u of [-48, 48]) wall(u - 4, 96, 8, bottom - 96)
  for (const sign of [-1, 1]) {
    const left = sign < 0 ? -288 : 48
    wall(left, 90, 96, 12)
    wall(left + 144, 90, 96, 12)
    door(sign * 168, 96, sign > 0 ? 'tea' : 'lobby')
    wall(left, bottom - 6, 240, 12)
  }
  door(0, 96, 'garden')
  wall(-288, 210, 96, 12)
  wall(-144, 210, 96, 12)
  door(-168, 216, 'meeting')
  const row = scene.campus.rows[wing.lot.row - scene.campus.rows[0].index]
  for (const side of [-1, 1]) {
    if (row.wings.some((other) => other.x === wing.x + 576 * side)) continue
    const x = wing.x + 288 * side,
      y = wing.y + 40
    scene.portals.push({ x, y, side })
    scene.floor.add({ x: x - 6, y: wing.y, w: 12, h: 14 })
    scene.floor.add({ x: x - 6, y: y + 28, w: 12, h: 28 })
  }
}

export function buildShop(scene: Scene) {
  const { x, y } = scene.shop
  function wall(u: number, v: number, w: number, h: number) {
    const b = { x: x + u, y: y + v, w, h, outer: v === 170 }
    scene.walls.push(b)
    scene.floor.add(b)
  }
  wall(-144, -6, 120, 12)
  wall(24, -6, 120, 12)
  wall(-144, 0, 8, 176)
  wall(136, 0, 8, 176)
  wall(-144, 170, 288, 12)
  scene.doors.push({ x, y, project: '', area: 'shop' })
  for (const side of [-1, 1]) scene.floor.add({ x: x + side * 26 - 6, y: y - 8, w: 12, h: 16 })
  const stock: [Item['kind'], number, number][] = [
    ['market', 76, 72],
    ['pastry', -85, 68],
    ['produce', -106, 133],
    ['flower', -41, 65],
    ['plant', -44, 141],
    ['table', 36, 142],
    ['sofa', 92, 128],
    ['lamp', -65, 136],
  ]
  stock.forEach(([kind, u, v], i) => fit(scene, '', kind, x + u, y + v, i))
}

export function buildRooms(scene: Scene, wing: Wing, team: Team, seats: Map<string, Seat>) {
  const {
    x,
    level,
    top,
    project: { id },
  } = wing
  const variants = new Map<string, number>()
  const place: Place = (kind, u, y, owner) => {
    const v = variants.get(kind) ?? ((wing.seed >>> 8) + level * 7) % 30
    variants.set(kind, v + 1)
    fit(scene, id, kind, x + u, wing.y + y, v, owner)
  }
  walls(scene, wing)
  const { stations, display, style } = studio(wing)
  for (const u of [-123, 123]) place(style === 2 || u * display.x < 0 ? 'plant' : 'flower', u, top + 16)
  if (wing.total > 1) installStairs(scene, wing)
  const side = display.x > 0 ? 1 : -1
  place('printer', -122 * side, -35)
  place(style === 2 ? 'plant' : 'water', 129 * side, -35)
  place(style === 4 ? 'flower' : 'plant', 256, wing.east + 14)
  place(style === 0 || style === 3 ? 'lamp' : 'board', 184, wing.east + 16)
  if (level === 1) {
    place(style % 2 ? 'board' : 'plant', -112, 16)
    place(style === 0 || style === 2 ? 'lamp' : 'flower', -69, 18)
    if (style % 2 === 0) place('board', 113, 16)
    place(style === 1 || style === 5 ? 'clock' : 'plant', 169, 16)
    for (let y = -64, row = 0; y >= top + 20; y -= 64, row++) {
      const alcove = (style + row) % 3
      const a = row > 0 && alcove === 1
      const b = row > 0 && alcove === 2
      place(a ? 'plant' : 'bookcase', -252, y)
      place(b ? (row === 1 ? 'lamp' : 'flower') : 'bookcase', -187, y + (style % 2 && row > 0 ? 8 : 0))
    }
  }
  const rests = level === 1 ? groundLounge(wing, place) : upperLounge(wing, place)
  function desk(kind: 'desk' | 'bench', u: number, y: number, index: number, compact = false) {
    const owner = kind === 'desk' ? team.staff[index] : team.interns[index]
    const desk = fit(
      scene,
      id,
      kind,
      x + u,
      wing.y + y,
      ((wing.seed >>> 12) + index + level * 7) % 36,
      owner?.id,
      compact,
    )
    // An unused workbench has the same footprint as its future workstation.
    if (!owner && kind === 'desk' && desk.variant % 3 !== 1) desk.tableStyle = style
    place('chair', u, y + 6, owner?.id)
    if (owner)
      seats.set(owner.id, {
        project: id,
        level,
        slot: kind === 'desk' ? index : undefined,
        internSlot: kind === 'bench' ? index : undefined,
        work: { x: x + u, y: wing.y + y + 12, level },
        ...rests[kind === 'desk' ? index : capacity + index],
      })
  }
  fit(scene, id, 'curio', x + display.x, wing.y + display.y, style)
  stations.forEach((p, i) => desk('desk', p.x, p.y, i, p.compact))
  const left = style % 2 === 0
  const reading = left ? 186 : 250
  const craft = left ? 252 : 182
  place('sofa', reading, -185)
  place('table', reading, -148)
  place(style === 0 || style === 3 ? 'plant' : 'lamp', craft, -201)
  fit(scene, id, 'bench', x + craft, wing.y - 156, level + style, undefined, true).tableStyle = style
  place('chair', craft, -150)
  for (let i = 0; i < Math.max(2, team.interns.length); i++) desk('bench', i % 2 ? 248 : 184, internRow(i), i)
}
