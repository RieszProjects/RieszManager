import { internRow, studio } from './studios'
import { boardSide, loungeStride, meetingTable } from './commons'
import { walls, shopWalls } from './structure'
import type { Item, Scene, Seat, Wing } from './plan'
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
  bamboo: 28,
  rock: 32,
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
// The sprite width is also the click target. Feet only have to clear the
// base at floor level; wide screens, leaves and armrests can overhang it.
const bases: Partial<Record<Item['kind'], [width: number, depth: number]>> = {
  desk: [44, 18],
  bench: [32, 17],
  chair: [14, 6],
  sofa: [48, 10],
  table: [36, 20],
  bookcase: [44, 9],
  presentation: [54, 7],
  conference: [82, 26],
  board: [34, 7],
  clock: [18, 9],
  curio: [32, 9],
  coffee: [30, 9],
  water: [12, 8],
  printer: [20, 8],
  plant: [14, 8],
  flower: [10, 6],
  lamp: [10, 6],
  market: [82, 34],
  pastry: [46, 19],
  produce: [40, 16],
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
  const base = bases[compact ? 'bench' : kind]
  if (base) {
    const [w, h] = base
    scene.floor.block({ x: x - w / 2, y: y - h, w, h: h + 1 })
    // Commuters leave enough room for shoulders beside a tea table. The
    // player can still squeeze past its legs to reach the sofa.
    if (kind === 'table') scene.aisles.add({ x: x - width / 2, y: y - 22, w: width, h: 22 })
  } else {
    const w = kind === 'tree' ? 18 : width - 2
    const h = kind === 'fountain' ? 28 : 10
    scene.floor.add({ x: x - w / 2, y: y - h, w, h })
  }
  return item
}

type Place = (kind: Item['kind'], u: number, y: number, owner?: string) => void
type Rest = Pick<Seat, 'tea' | 'visitor' | 'loungeDir'>

function groundLounge(wing: Wing, object: Place): Rest[] {
  const { x, common, project } = wing
  const { tea, lobby } = common
  if (lobby.host === project.id) {
    const place: Place = (kind, u, v) => object(kind, lobby.x - x + u, v)
    place('board', 76, 119)
    const reception = wing.seed % 3
    place(reception === 1 ? 'flower' : 'clock', -88, 121)
    const counter = reception === 2 ? 49 : -36
    place('desk', counter, 158)
    place('chair', counter, 164)
    place('lamp', counter + (reception === 2 ? 34 : -34), 154)
    place('plant', reception === 2 ? -68 : 95, 160)
    place('presentation', boardSide(wing) * 78, 263)
    place('plant', reception === 1 ? -72 : 95, 250)
    place('conference', 0, meetingTable.y)
    for (const [u, v] of meetingTable.chairs) place('chair', u, v)
    place('lamp', -87, 336)
    place('bookcase', 80, 336)
  }
  // Both neighbours resolve their own seats against the same furniture.
  // Only the host draws and installs its collision footprints.
  const place: Place = (kind, u, v) => {
    if (tea.host === project.id) object(kind, tea.x - x + u, v)
  }
  place('coffee', -72, 134)
  place('water', 90, 120)
  place('flower', -43, 134)
  place('plant', 60, 122)
  const { bottom } = tea
  // Keep an open grid row between the sofa and tabletop.
  const rests: Rest[] = []
  for (let y = 174, row = 0; y + 78 <= bottom; y += loungeStride, row++) {
    for (const u of [-72, 0, 72]) {
      // A reading corner takes the place of one sofa.
      if (row === 1 && u === ((tea.x / 8 + row) % 2 ? -72 : 72)) {
        place('bookcase', u, y + 13)
        place('flower', u, y + 39)
        continue
      }
      const v = y + (u === -72 ? 0 : u === 0 ? 8 : -8) + 3
      place('sofa', u, v)
      place('table', u + 4, v + 33)
      for (const side of [-1, 1])
        rests.push({
          tea: { x: tea.x + u + side * 8, y: wing.y + v + 3 },
          loungeDir: side < 0 ? 'right' : 'left',
          visitor: { x: tea.x + u + side * (dimensions.sofa / 2 + 5), y: wing.y + v + 3 },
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

export function buildShop(scene: Scene) {
  const { x, y } = scene.shop
  shopWalls(scene)
  const stock: [Item['kind'], number, number][] = [
    ['market', 76, 72],
    ['pastry', -85, 68],
    ['produce', -106, 133],
    ['flower', -41, 65],
    ['plant', -44, 141],
    ['table', 36, 142],
    ['sofa', 92, 136],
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
    const item = fit(scene, id, kind, x + u, wing.y + y, v, owner)
    if (kind === 'bookcase' && y < 0 && wing.theme !== 6) item.trade = wing.theme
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
    for (let y = -64, row = 0; y >= wing.west + 20; y -= 64, row++) {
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
    if (wing.theme !== 6) desk.trade = wing.theme
    place('chair', u, y + 6, owner?.id)
    if (owner)
      seats.set(owner.id, {
        project: id,
        level,
        slot: kind === 'desk' ? index : undefined,
        internSlot: kind === 'bench' ? index : undefined,
        work: { x: x + u, y: wing.y + y + 12, level },
        ...rests[level === 1 ? wing.common.guests.get(owner.id)! : kind === 'desk' ? index : capacity + index],
      })
  }
  const exhibit = [0, 1, 5, 3, 4, 5, style][wing.theme]
  fit(scene, id, 'curio', x + display.x, wing.y + display.y, exhibit)
  stations.forEach((p, i) => desk('desk', p.x, p.y, i, p.compact))
  const left = style % 2 === 0
  const reading = left ? 186 : 250
  const craft = left ? 252 : 182
  if (wing.east <= -236) {
    place('sofa', reading, -185)
    place('table', reading, -148)
    place(style === 0 || style === 3 ? 'plant' : 'lamp', craft, -201)
    fit(scene, id, 'bench', x + craft, wing.y - 156, level + style, undefined, true).trade =
      wing.theme === 6 ? undefined : wing.theme
    place('chair', craft, -150)
  }
  for (let i = 0; i < Math.max(2, team.interns.length); i++) desk('bench', i % 2 ? 248 : 184, internRow(i), i)
}
