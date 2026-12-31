import type { Plot } from '../art/gardenPixels'
import { noise } from '../art/interiorFloor'
import type { Wing } from '../world/plan'

// Slates, sunlit tiles, ridge caps. The seven rooflines also appear as
// miniatures in the journal, without the paths and garden around them.
const roofs = [
  ['#3b3555', '#525487', '#9193c5'],
  ['#2e5657', '#4b9380', '#9bc8a5'],
  ['#854329', '#ce6940', '#ffaf63'],
  ['#573340', '#9f4750', '#db8172'],
  ['#313e55', '#53717e', '#83a3ae'],
  ['#533731', '#946148', '#d69d52'],
  ['#36554b', '#527661', '#97ae72'],
]
const dark = '#533c31',
  gold = '#fcc364',
  light = '#fff2bd'

export function house(p: Plot, x: number, y: number, w: number, h: number, style: number, main = false) {
  const [shade, tile, ridge] = roofs[style]
  const eave = y + Math.floor(h * 0.63)
  const left = x + 3,
    width = w - 6
  p('#4c4e3266', left + 1, y + 6, width + 3, h)
  p(dark, left - 1, eave - 3, width + 2, h + y - eave + 5)
  p('#e2aa73', left, eave, width, h + y - eave)
  p('#fff0be', left + 1, eave + 2, width - 2, h + y - eave - 3)
  p('#b97a4c', left, eave, width, 4)
  for (let u = left + 2; u < left + width - 5; u += 9) {
    const v = eave + 6
    const n = h + y - v - 3
    if (n < 3) continue
    p('#955c3a', u, v, 6, n + 1)
    p('#4c5848', u + 1, v, 4, n)
    p(noise(u, v) > 0.5 ? '#ffd177' : '#a5cfc0', u + 1, v + 1, 3, n - 3)
    p('#896542', u + 2, v, 1, n)
    p('#f5ce8e', u - 1, v + n, 8)
  }
  for (let j = 0; j < eave - y; j++) {
    const a = j / (eave - y)
    const inset = Math.round((1 - a) * w * 0.16)
    const b = x + inset
    const v = y + j
    p(shade, b, v, w - 2 * inset)
    const k = j % 6
    if (k !== 5) p(k === 0 ? ridge : tile, b + 1, v, w - 2 * inset - 2)
    if (k > 0 && k < 5) for (let u = b + 2; u < x + w - inset - 1; u += 4) p(ridge, u, v)
  }
  p(dark, x - 1, eave, w + 2, 3)
  p(ridge, x, eave, w, 1)
  const hip = Math.floor(w * 0.16)
  p(shade, x + hip - 2, y - 2, w - hip * 2 + 4, 4)
  p(ridge, x + hip - 2, y - 2, w - hip * 2 + 4, 1)
  for (const d of [-1, 1]) {
    const u = d < 0 ? x : x + w - 1
    for (let i = 0; i < 5; i++) {
      p(shade, u - d * i, eave - 5 + i, 1, 5)
      p(ridge, u - d * i, eave - 5 + i)
    }
    p(gold, u, eave - 1, 2, 2)
    if (main) {
      p('#9a432d', u - d * 6, eave + 4, 4, 6)
      p('#ffae52', u - d * 6, eave + 5, 3, 3)
      p(dark, u - d * 6, eave + 3, 4)
    }
  }
  if (!main || h < 20) return
  const cx = Math.floor(x + w / 2)
  p('#83492d', cx - 7, y + h - 12, 15, 13)
  p('#483736', cx - 5, y + h - 11, 11, 12)
  p('#d49555', cx, y + h - 11, 1, 12)
  p('#efc587', cx - 8, y + h, 17, 2)
  p('#b78c5e', cx - 9, y + h + 2, 19, 2)
  if (style === 0) {
    for (let j = -11; j < 1; j++) {
      const r = Math.floor(Math.sqrt(144 - j * j))
      p(shade, cx - r, y + j + 4, 2 * r)
      p(tile, cx - r + 1, y + j + 4, 2 * r - 2)
      p(ridge, cx - Math.floor(r * 0.6), y + j + 4, 3)
    }
    p(gold, cx - 1, y - 13, 2, 6)
    p(light, cx - 3, y - 12, 6, 2)
  } else if (style === 1 || style === 4) {
    for (let j = 0; j <= 10; j++) {
      p(shade, cx - j - 3, y - 7 + j, 2 * j + 7)
      p(j % 3 ? '#96d2bd' : light, cx - j - 1, y - 7 + j, 2 * j + 3)
      p(shade, cx, y - 7 + j)
    }
    p(gold, cx - 2, y - 9, 5, 2)
  } else if (style === 5 || style === 2) {
    const u = cx - 12
    p(dark, u, y - 10, 7, 16)
    p('#cc7548', u + 1, y - 10, 4, 15)
    p(dark, u - 1, y - 12, 9, 4)
    p(gold, u - 1, y - 12, 9)
    p(shade, cx + 8, y - 5, 4, 9)
    p(ridge, cx + 8, y - 5, 2, 9)
  } else {
    p(dark, cx - 6, y - 5, 13, 10)
    p('#ffc672', cx - 4, y - 4, 9, 7)
    p(shade, cx - 2, y - 4, 5, 7)
    for (let j = 0; j < 9; j++) p(j === 0 ? gold : tile, cx - j, y - 13 + j, 2 * j + 1)
  }
}

type Footprint = Pick<Wing, 'theme' | 'east' | 'west' | 'top'>
export function estate(p: Plot, w: Footprint, cx: number, baseline: number, k: number) {
  const edge = (u: number) => cx + Math.round(u * k)
  for (const side of [-1, 1]) {
    const u = side === -1 ? -279 : 154
    const height = Math.round(-k * (side === -1 ? w.west : w.east))
    house(p, edge(u), baseline - height, Math.round(125 * k), height, w.theme)
  }
  const h = Math.round(-w.top * k)
  house(p, edge(-153), baseline - h, Math.round(306 * k), h, w.theme, true)
}

export function pavilion(p: Plot, x: number, y: number, w: number, h: number, tea: boolean) {
  house(p, x - Math.floor(w / 2), y, w, h, tea ? 6 : 4)
  if (tea) {
    p('#7e4d3a', x - 5, y - 3, 11, 5)
    p(gold, x - 4, y - 2, 9, 3)
  }
}
