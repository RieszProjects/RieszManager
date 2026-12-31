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
  roof(p, x, y, w, eave, style, main)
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

function roof(p: Plot, x: number, y: number, w: number, eave: number, style: number, main = false, curve = 1) {
  const [shade, tile, ridge] = roofs[style]
  for (let j = 0; j < eave - y; j++) {
    const a = j / (eave - y)
    const inset = Math.round((1 - a) ** curve * w * 0.16)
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
}

// Double eaves over glazed transoms distinguish the hall from the open
// tea veranda even when the map is too small to show the names.
export function pavilion(p: Plot, x: number, y: number, w: number, h: number, kind: 'tea' | 'lobby' | 'shop') {
  const left = x - Math.floor(w / 2)
  if (kind === 'shop' || w < 28) return house(p, left, y, w, h, kind === 'tea' ? 6 : 4)
  const end = y + h
  if (kind === 'lobby') {
    const high = y + Math.floor(h * 0.24)
    house(p, left, high + 5, w, end - high - 5, 4)
    const half = Math.floor(w * 0.39)
    p(dark, x - half + 3, high, half * 2 - 6, 6)
    for (let u = x - half + 5; u < x + half - 7; u += 5) p(u % 2 ? '#ffd985' : '#a8d1d4', u, high + 2, 3, 3)
    roof(p, x - half, y, half * 2, high, 4)
    for (const d of [-1, 1]) p(gold, x + d * Math.round(half * 0.7), y - 4, 2, 3)
    const height = Math.min(15, Math.floor(h * 0.22))
    p(dark, x - 9, end - height, 19, height + 1)
    p('#3b333a', x - 6, end - height + 1, 13, height - 1)
    p('#ffd985', x - 6, end - height + 1, 13, 2)
    p('#c28748', x, end - height + 3, 1, height - 3)
    for (const d of [-1, 1]) {
      p(light, x + d * 8, end - height, 1, height)
      p(gold, x + d * 2, end - 5, 1, 2)
    }
    p('#efc587', x - 10, end, 21, 2)
    p('#b78c5e', x - 12, end + 2, 25, 2)
    return
  }
  const eave = y + Math.floor(h * 0.62)
  const height = end - eave
  p('#4c4e3266', left + 4, eave, w - 4, height + 4)
  p(dark, left + 2, eave, w - 4, height + 2)
  p('#bf672b', left + 4, eave, w - 8, height - 1)
  p('#ffb95a', left + 6, eave + 3, w - 12, height - 6)
  p(light, x - 5, eave + 4, 11, height - 5)
  for (const d of [-1, 1]) {
    const u = d < 0 ? left + 4 : x + 7
    const span = Math.floor(w / 2) - 11
    for (let j = 1; j < 8; j++) p(j % 2 ? '#82502b' : '#eabe71', u, eave + j, span)
    p(dark, u, end - 5, span, 2)
    for (let i = 0; i < span; i += 3) p('#804326', u + i, end - 3, 1, 3)
    p(dark, x + d * 7, eave, 2, height)
    const lamp = x + d * (Math.floor(w / 2) - 6)
    p('#872f17', lamp - 2, eave + 3, 5, 8)
    p('#ff8c31', lamp - 1, eave + 4, 3, 6)
    p(light, lamp, eave + 5, 1, 3)
  }
  roof(p, left, y, w, eave, 6, false, 1.55)
  const chimney = x + Math.floor(w * 0.23)
  p(dark, chimney - 2, y - 2, 6, 13)
  p('#c06237', chimney - 1, y - 1, 3, 11)
  p('#f4b560', chimney - 3, y - 3, 8, 2)
  p('#fff9dc', chimney, y - 6, 4, 2)
  p('#fff9dc', chimney + 3, y - 8, 4, 2)
}
