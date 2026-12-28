import type { Rect } from '../world/geometry'
import type { Plan, Wing } from '../world/plan'
import { fence } from './gardenWood'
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

function meadow(p: Plot, view: Rect, wings: Wing[]) {
  p('#a6c47d', view.x, view.y, view.w, view.h)
  // 同一片草地先铺色块，再叠叶尖。遍历范围包含分块外的草簇中心。
  for (let j = Math.floor((view.y - 26) / 24); j * 24 < view.y + view.h + 26; j++) {
    for (let i = Math.floor((view.x - 42) / 36); i * 36 < view.x + view.w + 42; i++) {
      const x = i * 36 + Math.floor(36 * noise(i, j))
      const y = j * 24 + Math.floor(24 * noise(j, i))
      if (x + 34 < view.x || x - 34 > view.x + view.w || y + 16 < view.y || y - 16 > view.y + view.h) continue
      // 跨室内外的地块，跳过会被木地板整簇覆盖的草叶。
      if (wings.some(a => Math.abs(x - a.x) <= 254 && y >= a.top + 16 && y <= a.bottom - 16 &&
        (y <= 80 || Math.abs(x - a.x) >= 82))) continue
      const sunny = noise(x, y) > .56
      for (let k = 0; k < 5; k++) {
        const u = x + Math.floor(noise(x, k) * 36) - 18
        const v = y + Math.floor(noise(k, y) * 20) - 10
        patch(p, sunny ? '#d5df873d' : '#608c6338', u, v, 5 + Math.floor(11 * noise(v, u)), 2 + k % 4)
        if (k % 2) continue
        p(sunny ? '#cddf89' : '#88a965', u, v, 4)
        p(sunny ? '#dbe996' : '#c0d183', u + 1, v - 1, 2)
        p('#799e61', u - 2, v - 1)
        p('#87a878', u + 6, v - 2, 1, 2)
      }
      if (!sunny && noise(y, x) < .24) flowers(p, x, y, Math.floor(16 * noise(x, j)))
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
    patch(p, '#38543a30', u, v, 6 + n % 8, 3 + n % 5)
    if (n % 3 === 0) patch(p, '#e8e89059', u - 1, v, 4, 2)
  }
}

function stone(p: Plot, x: number, y: number, w: number, h: number) {
  const t = noise(x, y)
  const face = t < .3 ? '#dacaa7' : t < .7 ? '#e3d3b0' : '#e8dabc'
  p('#748756', x + 1, y + 2, w - 2, h - 1)
  p('#b8a681', x, y + 1, w, h - 2)
  p(face, x, y + 1, w, h - 3)
  p(face, x + 1, y, w - 2, h - 1)
  p('#faf1d1', x + 2, y, w - 4)
  if (t < .38) p('#bfa98a78', x + 2, y + 2, 3)
}

function walk(p: Plot, x: number, bottom: number, view: Rect) {
  for (let j = Math.max(0, Math.floor((view.y - 112) / 10)); j * 10 + 96 < Math.min(view.y + view.h + 10, bottom + 156); j++) {
    const y = 96 + j * 10
    const l = x - 19 - Math.floor(noise(j, x) * 4)
    const r = x + 19 + Math.floor(noise(x, j) * 4)
    const joints = [l, x - 10 + Math.floor(noise(y, x) * 8), x + 3 + Math.floor(noise(x, y) * 8), r]
    p('#afad78', l + 1, y, r - l - 2, 10)
    for (let i = 0; i < 3; i++) stone(p, joints[i], y, joints[i + 1] - joints[i] - 1, 10)
    if (j === 0) continue
    const u = j % 2 ? l - 3 : r + 1
    if (noise(y, 2) < .22) flowers(p, u, y + 5, j % 11)
    else {
      patch(p, '#87a878', u, y + 2, 4, 2)
      p('#d0de87', u - 2, y + 1, 3)
      p('#668c53', u + 1, y, 1, 3)
    }
  }
}

function terrace(p: Plot, x: number, y: number) {
  patch(p, '#84965f', x, y, 47, 24)
  patch(p, '#b4a789', x, y, 44, 22)
  for (const [rx, ry, count] of [[42, 20, 34], [35, 15, 28]]) {
    for (let i = 0; i < count; i++) {
      const a = i * Math.PI * 2 / count
      const u = x + Math.round(rx * Math.cos(a)), v = y + Math.round(ry * Math.sin(a))
      const w = 3 + Math.round(Math.abs(Math.sin(a)))
      patch(p, '#aa9c7b', u, v + 1, w, 3)
      patch(p, i % 3 ? '#dcccb0' : '#caba9a', u, v, w, 3)
      p('#efe5d1', u - 2, v - 2, 4)
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const a = i * .19 - .78
      const u = x + side * Math.round(47 * Math.cos(a))
      const v = y + Math.round(28 * Math.sin(a))
      flowers(p, u + Math.floor(noise(u, v) * 6) - 3, v, [2, 0, 3, 7, 4][i % 5])
    }
  }
}

export function landscape(p: Plot, plan: Plan, view: Rect) {
  const r = view.x + view.w, b = view.y + view.h
  const wings = plan.wings.filter(a => a.x + 288 >= view.x && a.x - 288 <= r)
  meadow(p, view, wings)
  if (b < 96) return
  for (const { x, bottom } of wings) {
    if (bottom + 190 < view.y) continue
    if (x + 32 >= view.x && x - 32 <= r) walk(p, x, bottom, view)
    if (b < bottom + 165 || view.y > bottom + 186) continue
    for (let u = x - 280; u < x + 288; u += 16) {
      if (u + 8 < view.x || u - 8 > r) continue
      fence((ink, i, j, w, h) => p(ink, u + i, bottom + 186 + j, w, h), Math.abs(u / 8))
    }
  }
  for (const { x, y, kind } of plan.items) {
    if (x + 86 < view.x || x - 90 > r || y + 42 < view.y || y - 48 > b) continue
    if (kind === 'tree') shade(p, x + 14, y + 4)
    if (kind === 'seat' || kind === 'fountain') {
      const side = kind === 'seat' ? 1 : -1
      for (let i = 0; i < 5; i++) {
        stone(p, x - side * (67 - i * 14) - 6, y + 13 - (i % 2) * 4, 11 + i % 3, 7)
      }
      if (kind === 'seat') shade(p, x + 4, y)
      else terrace(p, x, y - 7)
    }
  }
}
