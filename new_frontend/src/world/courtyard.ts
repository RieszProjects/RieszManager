import type { GardenKind } from '../art/garden'
import { columnX, type Campus } from './campus'

type Place = (kind: GardenKind, x: number, y: number) => void

// 每组占半个翼楼的宽度。横坐标从靠近喷泉的一端算起，纵坐标从南墙算起。
// 成对长椅、林间空地和独座错开，树冠最北端仍在横径以南。
const groves: [GardenKind, number, number][][] = [
  [
    ['tree', 47, 169],
    ['bush', 64, 183],
    ['bush', 87, 124],
    ['seat', 121, 126],
    ['seat', 175, 126],
    ['bush', 209, 124],
    ['tree', 233, 190],
    ['bush', 224, 205],
    ['bush', 120, 204],
  ],
  [
    ['bush', 33, 114],
    ['tree', 62, 198],
    ['bush', 37, 207],
    ['tree', 139, 163],
    ['bush', 161, 173],
    ['tree', 239, 201],
    ['bush', 218, 113],
    ['bush', 248, 120],
  ],
  [
    ['tree', 44, 201],
    ['bush', 71, 205],
    ['seat', 114, 166],
    ['bush', 148, 164],
    ['tree', 199, 169],
    ['bush', 228, 186],
    ['bush', 66, 117],
    ['bush', 96, 113],
  ],
  [
    ['bush', 40, 203],
    ['tree', 74, 166],
    ['bush', 52, 173],
    ['tree', 151, 209],
    ['bush', 177, 211],
    ['bush', 175, 118],
    ['seat', 209, 123],
    ['bush', 244, 122],
  ],
]

export function furnishCourt(campus: Campus, place: Place) {
  const { court: center, lanes, rows } = campus
  const bottom = center.y - 64
  place('fountain', center.x, bottom + 140)
  // Keep the two street crossings and the entire north-south run free.
  for (const row of rows) {
    for (const x of lanes) {
      for (let y = row.y - 224; y < row.path - 42; y += 112) {
        if (Math.abs(y - row.y - 40) < 98) continue
        for (const side of [-1, 1]) {
          const u = x + side * 50
          place((y + row.index + side) % 3 ? 'bush' : 'tree', u, y)
          place('tuft', u + 5, y + 12)
        }
      }
    }
    for (const { x, y, east, west, seed } of row.wings) {
      for (const side of [-1, 1]) {
        place('bush', x + side * 63, row.path - 37)
        place('bush', x + side * 197, row.path - 40)
        place('tree', x + side * (88 + (seed % 32)), y - 347)
        place('bush', x + side * 203, y + (side < 0 ? west : east) - 53)
      }
    }
    for (let col = campus.firstColumn; col <= campus.lastColumn; col++) {
      const x = columnX(col)
      if (!row.wings.some((w) => w.x === x)) {
        for (const d of [-1, 1]) {
          place('tree', x + d * 170, row.y - 88)
          place('tree', x + d * 94, row.y - 148)
          place('bush', x + d * 104, row.y - 115)
          place('seat', x + d * 69, row.y - 47)
          place('bush', x + d * 102, row.y - 41)
          place('tree', x + d * 147, row.y + 260)
          place('bush', x + d * 124, row.y + 294)
          place('bush', x + d * 84, row.y + 167)
          place('tree', x + d * 204, row.y + 124)
        }
      }
      for (const side of [-1, 1]) {
        const mid = x + side * 144
        if (!row.index && Math.abs(mid - center.x) < 288) continue
        const list = groves[Math.abs(col * 3 + row.index + side) % groves.length]
        for (const [kind, u, v] of list) place(kind, x + side * u, row.path - 64 + v)
      }
    }
  }
  // Little orchards flank the shop. An open apron surrounds its door.
  for (let col = campus.firstColumn; col <= campus.lastColumn; col++) {
    const x = columnX(col)
    if (Math.abs(x - center.x) < 300) continue
    const sign = col < 0 ? -1 : 1
    for (const [dx, dy] of [
      [-190, 327],
      [-128, 385],
      [41, 353],
      [161, 409],
      [205, 334],
    ]) {
      place('tree', x + sign * dx, bottom + dy)
      place('bush', x + sign * (dx + 24), bottom + dy + 13)
    }
    place('seat', x - sign * 44, bottom + 331)
    place('bush', x + sign * 92, bottom + 416)
  }
  for (const side of [-1, 1]) {
    const add: Place = (kind, u, v) => place(kind, center.x + side * u, bottom + v)
    add('seat', 104, 123)
    add('bush', 139, 120)
    add('bush', 54, 207)
    add('bush', 84, 201)
    add('tree', 170, side < 0 ? 183 : 166)
    add('bush', 146, side < 0 ? 195 : 174)
    add('tree', 234, side < 0 ? 164 : 207)
    add('bush', 255, side < 0 ? 181 : 122)
    add('bush', 224, side < 0 ? 202 : 117)
    add('tree', 195, 347)
    add('bush', 224, 355)
    add('tree', 228, 397)
  }
}
