import type { Rect } from '../world/geometry'
import type { Scene } from '../world/plan'
import { bush, tree } from './gardenPlants'
import type { Plot } from './gardenPixels'
import { noise } from './interiorFloor'

// Keep the canopy outside the walkable plan. All foliage in the paths is a
// separate scene object, so the player can pass on either side of it.
function grove(p: Plot, view: Rect, x: number, y: number, seed: number) {
  if (x < view.x - 60 || x > view.x + view.w + 60 || y < view.y - 10 || y > view.y + view.h + 84) return
  const local: Plot = (ink, i, j, w, h) => p(ink, x + i, y + j, w, h)
  for (let v = -9; v < 10; v++) {
    const r = Math.round(34 * Math.sqrt(1 - (v * v) / 100))
    local('#44584138', 4 - r, v, r * 2)
  }
  tree(local, seed, 0)
  bush((ink, i, j, w, h) => local(ink, i + (seed % 2 ? 19 : -19), j + 5, w, h), seed + 1, 0)
}

function slope(p: Plot, view: Rect, x: number, y: number, w: number, h: number) {
  if (x + w < view.x || y + h < view.y || x > view.x + view.w || y > view.y + view.h) return
  p('#34403f3b', x + 4, y + 6, w, h)
  p('#50392b', x, y, w, h)
  p('#bd8460', x + 1, y + 1, w - 2, h - 4)
  for (let j = 0; j < h - 7; j += 8) {
    const height = Math.min(8, h - j - 7)
    if (y + j + 10 < view.y || y + j > view.y + view.h) continue
    for (let i = j % 16 ? -7 : 0; i < w - 4; i += 14) {
      const u = Math.max(0, i),
        width = Math.min(w - 4, i + 14) - u
      if (width < 1 || x + i + 18 < view.x || x + i > view.x + view.w) continue
      const shade = noise(x + i, y + j)
      p('#364850', x + u + 2, y + 2 + j, width, height)
      if (height > 1) {
        p(shade > 0.5 ? '#526572' : '#5c7179', x + u + 2, y + 2 + j, width - 1, height - 1)
        p('#839392', x + u + 2, y + 2 + j, width - 1)
      }
    }
  }
  p('#d8a570', x + 1, y + h - 5, w - 2, 2)
}

export function exterior(p: Plot, plan: Scene, view: Rect) {
  const { x, seed, top, west, east } = plan.wings[0]
  // From an upper window the eaves throw a deeper shadow into the canopy.
  for (let band = 0; band < 4; band++) p('#2b4d5221', x - 304 + band * 5, 20, 615, 37 + band * 6)
  for (let i = -4; i <= 4; i++) {
    const u = x + i * 71 + (i % 2) * 13
    const v = 102 + Math.floor(noise(seed, i) * 29)
    grove(p, view, u, v, seed + i + 7)
  }
  for (const d of [-1, 1]) {
    const roof = d < 0 ? west : east
    const gap = (seed >>> 8) % 39
    grove(p, view, x + d * (93 + gap), top - 106, seed + 2)
    grove(p, view, x + d * (190 + gap), roof - 62, seed + 4)
    for (let j = roof - 43; j < 130; j += 115) grove(p, view, x + d * 357, j + gap, Math.abs(seed + j))
    slope(p, view, d < 0 ? x - 318 : x + 112, roof - 77, 206, 89 - roof)
    grove(p, view, x + d * 217, 126 + gap, seed + 1)
  }
  slope(p, view, x - 161, top - 78, 322, 90 - top)
  eaves(p, view, x, seed)
}

// Overlapping rows of rounded slates overhang the garden. The copper gutter
// marks the near edge, above the canopy rather than down at lawn level.
function eaves(p: Plot, view: Rect, x: number, seed: number) {
  if (view.y > 54 || view.y + view.h < 0) return
  p('#514039', x - 320, 0, 640, 37)
  for (let row = 0; row < 4; row++) {
    const y = 24 - row * 7
    for (let i = -26; i <= 26; i++) {
      const u = x + i * 12 + (row % 2 ? 0 : -6)
      if (u + 12 < view.x || u > view.x + view.w) continue
      const ink = noise(u + seed, row) > 0.5 ? '#447575' : '#4a7d7c'
      p('#273f41', u, y, 12, 10)
      p('#273f41', u + 2, y + 10, 8)
      p(ink, u + 1, y, 10, 8)
      p(ink, u + 2, y + 8, 8)
      p('#779693', u + 2, y + 4, 2, 4)
      p('#94ada1', u + 4, y + 8, 5)
      p('#3e615e', u + 9, y + 4, 2, 3)
    }
  }
  p('#563b2c', x - 321, 35, 642, 6)
  p('#bb7843', x - 320, 36, 640, 3)
  p('#efbc7a', x - 320, 36, 640)
  for (let u = -300; u <= 300; u += 60) {
    p('#71432d', x + u - 2, 34, 5, 7)
    p('#f1b767', x + u - 1, 34, 2, 6)
    const count = Math.floor(noise(seed, u) * 8)
    for (let i = 0; i < count; i++) {
      const a = x + u + 8 + (i % 2) * 3,
        b = 34 + 2 * i
      p('#365345', a, b, 4, 4)
      p('#749344', a, b, 3, 3)
      p('#c1cf72', a, b, 2)
    }
  }
}

export function awning(p: Plot, x: number, y: number) {
  p('#44302755', x - 28, y - 30, 56, 16)
  p('#64412c', x - 26, y - 40, 52, 4)
  p('#ecb870', x - 25, y - 39, 50)
  for (let j = 0; j < 8; j++) {
    const u = x - 24 + j * 6
    const red = j % 2 === 0
    p('#78442c', u, y - 36, 6, 13)
    p(red ? '#994537' : '#cead7a', u, y - 36, 6, 12)
    p(red ? '#d77553' : '#fff1c3', u + 1, y - 36, 5, 9)
    p(red ? '#ec9974' : '#fff8db', u + 1, y - 33, 5)
    p('#5b3628', u + 1, y - 25, 4, 3)
    p(red ? '#c15b45' : '#f1d8a1', u + 1, y - 26, 4, 3)
  }
}

// The south face looks onto the garden. Stone reveals and a continuous
// copper drip edge distinguish it from the wallpaper on the room side.
const masonry = [
  ['#7a7695', '#6d6b88', '#8880a3', '#b7a7bf', '#534861'],
  ['#95ad9f', '#8eaa99', '#9bb7a6', '#d1e2bb', '#52796f'],
  ['#bf805c', '#b77355', '#c18a67', '#efbc8e', '#824738'],
  ['#995b4a', '#924e41', '#aa674e', '#d4946e', '#653d35'],
  ['#e4d7ba', '#ded0b5', '#ebe1c6', '#f6efd8', '#b8ac9a'],
  ['#7f8986', '#788380', '#8e9993', '#b5bca3', '#565758'],
]
export function facade(p: Plot, r: Rect, height: number, kind = 2) {
  const [light, mid, warm, grout, seam] = masonry[kind] ?? masonry[2]
  const { x, w } = r
  const top = r.y + r.h - height
  p('#5c4738', x, top, w, height)
  for (let y = 4; y < height - 4; y += 6) {
    for (let u = y % 12 === 4 ? 0 : -7; u < w; u += 14) {
      const start = Math.max(u, 0)
      const width = Math.min(w - 1, u + 14) - start
      if (width <= 0) continue
      const ink = noise(x + u, y)
      p(ink > 0.55 ? light : ink > 0.18 ? mid : warm, x + start, top + y, width, 6)
      p(grout, x + start, top + y, width, 1)
      p(seam, x + start, top + y + 1, 1, 5)
    }
  }
  p('#69766a', x, top + 1, w, 2)
  p('#9eae8b', x + 2, top + 1, w - 4)
  p('#583d31a8', x, top + 3, w, 3)
  p('#dfb58c', x, top + height - 5, w, 3)
  p('#ffe5b7', x, top + height - 5, w)
  for (const u of [x + 1, x + w - 9]) {
    for (let y = 5; y < height - 5; y += 6) {
      p('#93694e', u, top + y, 8, 6)
      p('#ddb28b', u, top + y, 7, 5)
      p('#f6d7ac', u, top + y, 7)
    }
  }
}
