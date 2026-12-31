import { pond } from './waterGarden'
import type { Rect } from '../world/geometry'
import type { Scene, Wing } from '../world/plan'
import { avenue, approach, crossing, courtyardWalk, steppingStones, terrace } from './courtyardStone'
import { boundary } from './courtyardFence'
import { tuft } from './gardenPlants'
import { noise } from './interiorFloor'
import type { Plot } from './gardenPixels'

function patch(p: Plot, color: string, x: number, y: number, w: number, h: number) {
  // 椭圆中心的同宽像素行合成一个矩形。
  let edge = 1
  while (edge < h && Math.round(w * Math.sqrt(1 - (edge / h) ** 2)) === w) edge++
  p(color, x - w, y - edge + 1, w * 2, 2 * edge - 1)
  for (let v = edge; v < h; v++) {
    const r = Math.round(w * Math.sqrt(1 - (v / h) ** 2))
    p(color, x - r, y + v, r * 2)
    p(color, x - r, y - v, r * 2)
  }
}

function flowers(p: Plot, x: number, y: number, v: number) {
  tuft((ink, i, j, w, h) => p(ink, x + i, y + j, w, h), v, 0)
}

export function meadow(p: Plot, view: Rect, wings: Wing[], pathY: number) {
  p('#a6c47d', view.x, view.y, view.w, view.h)
  // 同一片草地先铺色块，再叠叶尖。遍历范围包含分块外的草簇中心。
  for (let j = Math.floor((view.y - 26) / 24); j * 24 < view.y + view.h + 26; j++) {
    for (let i = Math.floor((view.x - 42) / 36); i * 36 < view.x + view.w + 42; i++) {
      const x = i * 36 + Math.floor(36 * noise(i, j))
      const y = j * 24 + Math.floor(24 * noise(j, i))
      if (x + 34 < view.x || x - 34 > view.x + view.w || y + 16 < view.y || y - 16 > view.y + view.h) continue
      // 跨室内外的地块，跳过会被木地板整簇覆盖的草叶。
      if (
        wings.some(
          (a) => Math.abs(x - a.x) <= 254 && y >= a.y + Math.max(a.top, a.west, a.east) + 16 && y <= a.y + 80,
        )
      )
        continue
      const sunny = noise(x, y) > 0.56
      for (let k = 0; k < 5; k++) {
        const u = x + Math.floor(noise(x, k) * 36) - 18
        const v = y + Math.floor(noise(k, y) * 20) - 10
        patch(p, sunny ? '#d5df873d' : '#608c6338', u, v, 5 + Math.floor(11 * noise(v, u)), 2 + (k % 4))
        if (k % 2) continue
        p(sunny ? '#cddf89' : '#88a965', u, v, 4)
        p(sunny ? '#dbe996' : '#c0d183', u + 1, v - 1, 2)
        p('#799e61', u - 2, v - 1)
        p('#87a878', u + 6, v - 2, 1, 2)
      }
      // 零散花簇只生在开阔草地，避开路沿、台阶和沿墙种植区。
      if (sunny || noise(y, x) >= 0.24 || Math.abs(y - pathY) < 36) continue
      if (wings.some((a) => Math.abs(x - a.x) < 45 && y >= a.y + 96 && y <= a.y + a.bottom + 36)) continue
      flowers(p, x, y, Math.floor(16 * noise(x, j)))
    }
  }
}

function shade(p: Plot, x: number, y: number) {
  patch(p, '#38543a28', x, y, 46, 18)
  for (let n = 0; n < 27; n++) {
    const angle = n * 2.4
    const t = Math.sqrt(noise(x + n, y))
    const u = x + Math.round(43 * Math.cos(angle) * t)
    const v = y + Math.round(18 * Math.sin(angle) * t)
    patch(p, '#38543a30', u, v, 6 + (n % 8), 3 + (n % 5))
    if (n % 3 === 0) patch(p, '#e8e89059', u - 1, v, 4, 2)
  }
}

// 石径与花带都只铺在地面上。高于脚面的树木和灌木由场景物件负责。
function border(p: Plot, x: number, y: number, radius: number) {
  patch(p, '#71935866', x, y, radius + 4, 6)
  for (let i = -radius; i <= radius; i += 9) {
    const u = x + i + Math.floor(4 * noise(x + i, y))
    const v = y + Math.floor(8 * noise(y, u))
    patch(p, '#60855680', u, v - 1, 7, 3)
    flowers(p, u, v, [7, 4, 2, 5, 3][Math.floor(5 * noise(u, v))])
  }
}

function parterre(p: Plot, x: number, y: number) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const a = 0.36 + i * 0.112
      const u = x + side * Math.round(86 * Math.sin(a))
      const v = y + 71 - Math.round(44 * Math.cos(a))
      patch(p, '#65875466', u, v + 1, 9, 4)
      flowers(p, u, v + 3, [4, 7, 2, 3][i % 4])
    }
    border(p, x + side * 70, y + 146, 34)
  }
}

function verge(p: Plot, wing: Wing, view: Rect) {
  const { x, bottom } = wing
  if (view.y > bottom + 36 || view.y + view.h < 96) return
  for (const side of [-1, 1]) {
    const u = x + side * 37
    for (let v = 120; v < bottom; v += 21) {
      if (v < view.y || v > view.y + view.h + 10) continue
      flowers(p, u, v, Math.floor(16 * noise(u, v)))
    }
    if (view.y + view.h < bottom + 6) continue
    border(p, x + side * 75, bottom + 27, 31)
    border(p, x + side * 184, bottom + 26, 36)
    border(p, x + side * 132, bottom + 14, 21)
  }
}

export function landscape(p: Plot, plan: Scene, view: Rect) {
  const r = view.x + view.w,
    b = view.y + view.h
  const wings = plan.wings.filter((a) => a.x + 288 >= view.x && a.x - 288 <= r)
  meadow(p, view, wings, plan.court.y)
  const { x, y } = plan.court
  const { lanes, rows } = plan.campus
  const west = lanes[0] - 24,
    east = lanes.at(-1)! + 24
  for (const lane of lanes) {
    if (lane + 32 < view.x || lane - 32 > r) continue
    const top = rows[0].y + 16,
      bottom = rows.at(-1)!.path + 16
    avenue((ink, u, v, w, h) => p(ink, v, u, h, w), top, bottom, lane + 2, {
      x: view.y,
      y: view.x,
      w: view.h,
      h: view.w,
    })
  }
  for (const row of rows) {
    for (const street of [row.y + 40, row.path]) {
      avenue(p, west, east, street, view)
      if (street < view.y - 36 || street > b + 36) continue
      for (const lane of lanes) if (lane >= view.x - 32 && lane <= r + 32) crossing(p, lane, street)
    }
    if (row.y > b || row.path + 20 < view.y) continue
    for (const wing of row.wings) {
      if (wing.x + 290 < view.x || wing.x - 290 > r) continue
      const local: Plot = (ink, u, v, w, h) => p(ink, u, v + wing.y, w, h)
      const box = { ...view, y: view.y - wing.y }
      verge(local, wing, box)
      approach(local, wing.x, row.path - row.y - 64, box)
      crossing(p, wing.x, row.path)
    }
  }
  for (const pool of plan.pools) {
    if (
      pool.x + pool.width + 28 < view.x ||
      pool.x - pool.width - 28 > r ||
      pool.y + pool.depth + 20 < view.y ||
      pool.y - pool.depth - 25 > b
    )
      continue
    pond(p, pool)
  }
  if (y < 200 && b >= y - 28 && view.y <= y + 38) courtyardWalk(p, x, y, view)
  if (x + 30 >= view.x && x - 30 <= r && !wings.some((w) => w.x === x && w.y === 0)) crossing(p, x, y)
  if (b >= y + 16 && view.y <= y + 156 && x + 120 >= view.x && x - 120 <= r) {
    terrace(p, plan.court)
    parterre(p, x, y)
  }
  for (const item of plan.items) {
    const { x: u, y: v, kind } = item
    if (u + 74 < view.x || u - 48 > r || v + 32 < view.y || v - 22 > b) continue
    if (kind === 'tree') {
      shade(p, u + 14, v + 4)
      border(p, u - 6, v + 6, 17)
    }
    if (kind === 'seat') {
      patch(p, '#38543a32', u + 4, v, 30, 8)
      steppingStones(p, u, v)
    }
  }
  boundary(p, plan.campus, view)
}
