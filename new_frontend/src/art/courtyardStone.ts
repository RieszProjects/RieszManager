import type { Point, Rect } from '../world/geometry'
import { stamp, type Plot } from './gardenPixels'
import { noise } from './interiorFloor'

const limestone = ['#dfceac', '#e7d7b6', '#e3d2af', '#e9d9ba', '#e6d5b2']

function slab(p: Plot, x: number, y: number, w: number, h: number) {
  if (w < 4) return
  const n = noise(x, y)
  const face = limestone[Math.floor(n * limestone.length)]
  p('#cbb692', x, y + 1, w - 1, h - 1)
  p(face, x, y + 1, w - 1, h - 2)
  p(face, x + 1, y, w - 3, h - 1)
  p('#f7eaca', x + 1, y, w - 3)
  if (w > 9 && h > 5) {
    const u = x + 2 + Math.floor(noise(y, x) * (w - 8))
    if (n < 0.4) p('#b99a764f', u, y + 3, 3)
    else p('#fff7da66', u, y + h - 4, 5)
    p('#ae89633b', u + 4, y + 2)
  }
}

// 与室内地毯相呼应的菱形嵌石，中心是一枚四瓣花。
const tile = { d: '#b28c68', t: '#cd9973', h: '#fff1cd', g: '#748f79', y: '#ecc375' }
function rosette(p: Plot, x: number, y: number) {
  for (let j = -9; j <= 9; j++) {
    const w = 18 - 2 * Math.abs(j)
    p(tile.d, x - w - 1, y + j, w * 2 + 2)
    if (w >= 2) p(tile.h, x - w + 1, y + j, w * 2 - 2)
    if (w >= 4) p(tile.t, x - w + 3, y + j, w * 2 - 6)
    if (w >= 6) p('#f5e2ba', x - w + 5, y + j, w * 2 - 10)
  }
  stamp(p, tile, x - 8, y - 4, [
    '.......gg.......',
    '......gggg......',
    '......hgg.......',
    '..ggghhddhhggg..',
    '.gggggdyydggggg.',
    '..ggghhddhhggg..',
    '.......gg.......',
    '......gggg......',
    '.......gg.......',
  ])
}

export function approach(p: Plot, x: number, bottom: number, view: Rect) {
  // 门槛与横径之间的长度随房间变化。将余量均分，避免尽头出现窄缝。
  const length = bottom + 40 - 96
  const count = Math.round(length / 11)
  p('#b9a585', x - 24, 96, 48, length)
  for (let i = 0; i < count; i++) {
    const offset = Math.round((length * i) / count)
    const y = 96 + offset
    const h = Math.round((length * (i + 1)) / count) - offset
    if (y + h < view.y || y > view.y + view.h) continue
    const joints = i % 2 ? [-24, -11, 11, 24] : [-24, 0, 24]
    for (let j = 1; j < joints.length; j++) slab(p, x + joints[j - 1], y, joints[j] - joints[j - 1], h)
    for (const u of [x - 29, x + 24]) {
      p('#95785a', u, y, 5, h)
      p('#cc9770', u + 1, y, 3, h - 1)
      p('#f0c58b', u + 1, y, 1, h - 1)
    }
  }
}

export function avenue(p: Plot, left: number, right: number, y: number, view: Rect) {
  if (view.y > y + 27 || view.y + view.h < y - 29) return
  // 横径板缝按世界坐标错开。竖径和台阶在交汇处盖住边砖。
  const start = left + Math.max(0, Math.floor((view.x - 24 - left) / 24) * 24)
  const end = Math.min(right, view.x + view.w + 24)
  if (start >= end) return
  p('#b9a585', start, y - 24, end - start, 44)
  for (let j = 0; j < 4; j++) {
    for (let x = start - (j % 2) * 12; x < end; x += 24) {
      const u = Math.max(left, x)
      slab(p, u, y - 24 + j * 11, Math.min(x + 24, right) - u, 11)
    }
  }
  for (let x = start; x < end; x += 12) {
    for (const v of [y - 29, y + 20]) {
      p('#95785a', x, v, 12, 5)
      p('#cc9770', x, v + 1, 11, 3)
      p('#f7d799', x, v + 1, 11)
      p('#af7754', x + 7, v + 3, 3)
    }
  }
}

// A shallow curve of staggered stone joins the inner edge of each
// entrance path. Its edging returns into the kerb at the two junctions.
export function courtyardWalk(p: Plot, x: number, y: number, view: Rect) {
  const span = 288 - 24
  const left = Math.max(-span, view.x - x),
    right = Math.min(span, view.x + view.w - x)
  for (let u = left; u <= right; u++) {
    const taper = Math.max(0, Math.abs(u) - span + 11)
    const rise = Math.round(Math.sin((Math.PI * u) / span) ** 2 * 9)
    const mid = y - 2 - rise
    const half = 13 + Math.round((taper * taper) / 22)
    const at = x + u
    p('#836d49', at, mid - half, 1, 2 * half + 1)
    p('#d3ab7b', at, mid - half + 1, 1, 2 * half - 1)
    p('#ffdda0', at, mid - half + 1)
    p('#f5d5a3', at, mid + half - 2)
    if ((at + 5) % 11 === 0) for (const side of [-1, 1]) p('#99724d', at, mid + side * (half - 2), 1, 2)
    p('#af9879', at, mid - 10, 1, 21)
    for (const row of [-1, 0]) {
      const shift = at + 9 * row,
        v = mid + 10 * row
      if (shift % 18 === 0) continue
      const k = Math.floor(shift / 18)
      p(limestone[Math.floor(noise(k, row) * limestone.length)], at, v + 1, 1, 9)
      p('#fff0ce', at, v + 1)
      if (shift % 18 === 4 && k & 1) p('#d4bd96', at, v + 5)
    }
  }
}

export function crossing(p: Plot, x: number, y: number) {
  rosette(p, x, y - 2)
  for (const u of [-27, 23]) {
    stamp(p, tile, x + u, y - 3, ['.tt.', 'tyyt', '.dd.'])
  }
}

function steps(p: Plot, x: number, y: number) {
  for (let i = 0; i < 3; i++) {
    const r = 24 + i * 2
    const v = y + i * 5
    p('#8e8164', x - r, v, 2 * r, 6)
    for (const u of [-r, 0]) slab(p, x + u, v, r, 5)
  }
}

// 按透视压扁同心圆，逐行绘制弧带。辐射状的短石缝连接内外缘。
export function terrace(p: Plot, center: Point) {
  const x = center.x,
    y = center.y + 70
  steps(p, x, center.y + 20)
  const rings: [number, number, string][] = [
    [75, 41, '#778756'],
    [74, 40, '#a38c67'],
    [73, 39, '#f5e7c5'],
    [71, 38, '#e1ceaa'],
    [63, 33, '#ac8662'],
    [62, 32, '#fbebc7'],
    [59, 31, '#709084'],
    [55, 29, '#f6e4bc'],
    [53, 28, '#bba283'],
    [52, 27, '#e7d6b7'],
    [39, 20, '#c28d69'],
    [36, 18, '#f9e9ca'],
  ]
  for (const [rx, ry, color] of rings) {
    for (let j = 1 - ry; j < ry; j++) {
      const r = Math.round(rx * Math.sqrt(1 - (j / ry) ** 2))
      p(color, x - r, y + j, 2 * r)
    }
  }
  for (let i = 0; i < 40; i++) {
    const a = (i * Math.PI) / 20
    const dx = Math.cos(a),
      dy = Math.sin(a)
    for (let r = 63; r < 73; r++) p('#bba381', x + Math.round(dx * r), y + Math.round(dy * (r * 0.55 - 2)))
    p('#fff4cf', x + Math.round(dx * 57) - 1, y + Math.round(dy * 29), 2)
    if (i % 2) continue
    for (let r = 39; r < 53; r++) p('#cdb795', x + Math.round(dx * r), y + Math.round(dy * r * 0.51))
    const u = x + Math.round(46 * Math.cos(a + Math.PI / 20))
    const v = y + Math.round(23 * Math.sin(a + Math.PI / 20))
    stamp(p, tile, u - 3, v - 1, ['..tt..', 'htyyth', '..dd..'])
  }
  steps(p, x, y + 37)
}

export function steppingStones(p: Plot, x: number, y: number) {
  for (let i = -2; i <= 2; i++) {
    const u = x + 13 * i - 6,
      v = y + 10 + (i % 2) * 2
    p('#819359', u + 1, v + 2, 10, 6)
    slab(p, u, v, 12 + Math.abs(i % 2), 7)
  }
}
