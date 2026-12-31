import type { GardenKind } from '../art/garden'
import type { Floor, Point } from './geometry'
import { columnX, type Campus } from './campus'

type Place = (kind: GardenKind, x: number, y: number) => void
export type Pool = Point & { width: number; depth: number; bend: number; bridge: boolean }

// The painter and the collision mesh sample the very same scalloped shoreline.
// Keep the bridge clear across its entire length, including the stepping stones.
export function bank(pool: Pool, v: number) {
  const t = v / pool.depth
  const half = Math.round(
    pool.width * Math.sqrt(Math.max(0, 1 - t * t)) * (0.93 + 0.06 * Math.sin(t * 9 + pool.bend)),
  )
  const x = pool.x + Math.round((Math.sin(3 * t) * 0.14 + Math.sin(8 * t) * 0.05) * pool.width * pool.bend)
  return [x - half, x + half]
}

export function duckPond(shop: Point): Pool {
  return { x: shop.x - 209, y: shop.y + 91, width: 36, depth: 84, bend: -1, bridge: false }
}

export function furnishCourt(campus: Campus, floor: Floor, place: Place) {
  const { court, lanes, rows, shop } = campus
  const pools: Pool[] = []
  function pool(x: number, y: number, width: number, depth: number, bend: number, bridge: boolean) {
    const water = { x, y, width, depth, bend, bridge }
    pools.push(water)
    for (let v = -depth; v < depth; v += 4) {
      const [l, r] = bank(water, v + 2)
      function bar(a: number, b: number) {
        if (b > a) floor.add({ x: a, y: y + v, w: b - a, h: 4 })
      }
      if (!bridge) bar(l, r)
      else {
        bar(l, Math.min(r, x - 16))
        bar(Math.max(l, x + 16), r)
      }
    }
  }
  const center = court.y < 200
  for (const row of rows) {
    for (const x of lanes) {
      for (let y = row.y - 212; y < row.path - 62; y += 126) {
        if (Math.abs(y - row.y - 40) < 88) continue
        for (const side of [-1, 1]) {
          const u = x + side * 39
          place((y + side + row.index) % 3 ? 'bamboo' : 'tree', u, y)
          place('tuft', u, y + 9)
        }
      }
    }
    for (const { x, y, west, east, seed, bays } of row.wings) {
      for (const side of [-1, 1]) {
        const roof = side < 0 ? west : east
        place('bamboo', x + side * 200, y + roof - 57)
        if (roof > -248) place('tree', x + side * 245, y + roof - 64)
        const mid = x + side * 168
        const bay = bays.find((b) => b.x === mid)
        if (bay) {
          for (const u of [-89, 74]) place('bush', mid + u, y + bay.bottom + 21)
          if (row.path - y - bay.bottom > 144) {
            place('seat', mid, y + bay.bottom + 80)
            place('tree', mid + 57, y + bay.bottom + 74)
            place('rock', mid - 78, y + bay.bottom + 78)
          }
          continue
        }
        if (center && row.index === 0 && Math.abs(mid - court.x) < 200) continue
        // Small gardens open off the gallery: lotus steps, a reading
        // corner or a dry rock garden. Both long axes remain unobstructed.
        const mode = (seed + (side > 0 ? 1 : 0)) % 3
        const h = y + 248
        if (mode !== 1) pool(mid, h, 87, 62, side, mode === 0)
        else {
          place('tree', mid - 8, h + 8)
          place('seat', mid + 28, h + 44)
          place('bush', mid + 68, h + 38)
          place('rock', mid - 48, h + 48)
          place('tree', mid + 66, h - 18)
        }
        place('bamboo', mid - side * 79, h - 68)
        place('rock', mid - side * 58, h - 79)
        place('bush', mid + side * 47, h + 86)
        place('tree', mid + side * 83, h + 75)
        place('bush', mid + side * 96, h + 87)
        if (mode !== 1) place('seat', mid + side * 51, h - 82)
      }
    }
    for (let col = campus.firstColumn; col <= campus.lastColumn; col++) {
      const x = columnX(col)
      if (row.wings.some((w) => w.x === x)) continue
      for (const d of [-1, 1]) {
        place('tree', x + d * 176, row.y - 92)
        place('bamboo', x + d * 125, row.y - 179)
        place('bush', x + d * 107, row.y - 115)
        place('seat', x + d * 83, row.y - 48)
        // A vacant parcel has one waterside and one wooded bank. The
        // meander changes direction across rows without moving the path.
        if (row.bottom < 350) continue
        const wet = (col + row.index) % 2 ? -1 : 1
        if (d === wet) {
          pool(x + d * 129, row.y + 234, 108, 72, d, col % 2 === 0)
          place('rock', x + d * 229, row.y + 284)
          place('seat', x + d * 48, row.y + 156)
        } else {
          place('bamboo', x + d * 84, row.y + 230)
          place('rock', x + d * 126, row.y + 232)
          place('seat', x + d * 146, row.y + 295)
          place('tree', x + d * 207, row.y + 249)
          place('tree', x + d * 168, row.y + 231)
          place('bush', x + d * 224, row.y + 257)
          place('bush', x + d * 55, row.y + 272)
        }
        place('tree', x + d * 191, row.y + 147)
        place('bush', x + d * 204, row.y + 155)
      }
    }
  }
  place('fountain', court.x, court.y + 76)
  for (const side of [-1, 1]) {
    const add: Place = (kind, u, v) => place(kind, court.x + side * u, court.y + v)
    add('seat', 104, 59)
    add('bush', 139, 56)
    add('bush', 58, 143)
    add('bamboo', 92, 148)
    add('rock', 120, 118)
    add('tree', 173, side < 0 ? 115 : 94)
    add('bush', 152, side < 0 ? 125 : 111)
    add('bamboo', 218, 141)
    if (center || side < 0) {
      const pond = duckPond(shop)
      pool(side < 0 ? pond.x : shop.x + 209, pond.y, pond.width, pond.depth, side, pond.bridge)
      add('rock', 176, 347)
      add('bamboo', 225, 362)
    } else {
      add('tree', 213, 258)
      add('bush', 231, 267)
      add('bamboo', 196, 324)
    }
  }
  return pools
}
