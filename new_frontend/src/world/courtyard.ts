import type { GardenKind } from '../art/garden'
import type { Point } from './geometry'
import type { Wing } from './plan'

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

export function furnishCourt(wings: Wing[], center: Point, place: Place) {
  const bottom = center.y - 64
  place('fountain', center.x, bottom + 140)
  for (const { x } of wings) {
    for (const side of [-1, 1]) {
      place('bush', x + side * 63, bottom + 27)
      place('bush', x + side * 197, bottom + 24)
      if (side < 0) place('bush', x - 227, bottom + 29)
    }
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

    // 以庭院中轴向两端延伸，偶数翼楼时中轴恰好穿过两楼之间。
    for (let i = 1; i < wings.length; i++) {
      const grove = groves[(i + (side < 0 ? 1 : 3)) % groves.length]
      for (const [kind, u, v] of grove) add(kind, i * 288 + u, v)
    }
  }
}
