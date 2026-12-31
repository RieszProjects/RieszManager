import type { Plot } from './gardenPixels'
import { stamp } from './gardenPixels'
import { noise } from './interiorFloor'
import type { Decor } from './decor'

const brass = { d: '#76533b', b: '#ce9450', h: '#ffe390', w: '#fff9d7' }
const spark = ['..h..', '..w..', 'hwwwh', '..w..', '..h..']

function starChart(p: Plot, x: number, y: number, w: number, h: number) {
  p('#3b4265', x, y, w, h)
  p('#515880', x, y + Math.floor(h * 0.4), w, Math.floor(h * 0.6))
  for (let u = x + 3; u < x + w - 6; u += 5) {
    const v = y + Math.floor(noise(x + y, u) * (h - 6))
    const n = noise(v, u)
    if (n < 0.2) stamp(p, brass, u, v, spark)
    else p(n < 0.65 ? '#ced3ec' : '#bbabcf', u, v, 1, 1)
  }
  for (let u = x + 1; u < x + w; u++) {
    const v = y + h - 2 - Math.round((h - 6) * (0.5 + 0.5 * Math.cos((u - x) / 19)))
    p('#f8da9055', u, v)
  }
  p('#b48758', x, y + h - 2, w)
}

function masonry(p: Plot, x: number, y: number, w: number, h: number, brick: boolean) {
  const shades = brick
    ? ['#b96c4b', '#ca7752', '#c07153', '#cf8762']
    : ['#e3f1dc', '#f1f3df', '#daebdb', '#dfede5']
  const stride = brick ? 14 : 11
  p(brick ? '#edbc92' : '#afc9bf', x, y, w, h)
  for (let j = 0; j < h; j += 7) {
    for (let i = j % 2 ? -Math.floor(stride / 2) : 0; i < w; i += stride) {
      const u = x + Math.max(0, i)
      const l = Math.min(w, i + stride - 1) + x - u
      if (l <= 0) continue
      p(shades[Math.floor(4 * noise(i + x, j + y))], u, y + j, l, Math.min(6, h - j))
      p(brick ? '#ffc98760' : '#ffffff8c', u, y + j, l)
    }
  }
  if (brick) {
    for (let u = x + 14; u < x + w - 6; u += 38) {
      p('#6a3d27', u, y, 5, h)
      p('#be7845', u + 1, y, 3, h)
      p('#efbf74', u + 1, y, 1, h)
      for (const v of [y + 1, y + h - 4]) stamp(p, brass, u, v, ['ddddd', 'bhbwb', 'ddddd'])
    }
  } else {
    p('#6f5441', x, y + 1, w, 4)
    p('#d19252', x, y + 1, w, 3)
    p('#ffdaa0', x, y + 1, w)
    for (let u = x + 6; u < x + w - 8; u += 43)
      stamp(p, brass, u, y, ['ddddd', 'dbhbd', 'dbwbd', 'dbhbd', 'dbbbd', '.ddd.'])
  }
}
function stacks(p: Plot, x: number, y: number, w: number, h: number) {
  const spines = ['#a85845', '#729189', '#bc8752', '#b79f74', '#61737b', '#8f5651', '#a9874c', '#708256']
  p('#502f25', x, y, w, h)
  for (let v = y + h - 2; v >= y + 6; v -= 10) {
    let i = 0
    while (i < w - 4) {
      const u = x + i
      const tone = noise(u, v)
      const size = Math.min(v - y - 1, 5 + Math.floor(noise(v, u) * 4))
      const width = 2 + (tone < 0.4 ? 1 : 0)
      p(spines[Math.floor(tone * spines.length)], u, v - size, width, size)
      p('#fceaca66', u, v - size, 1, size)
      p('#edc982', u, v - size + 1, width)
      if (tone < 0.6) p('#fee6a599', u, v - 2, width)
      i += width + (tone < 0.8 ? 1 : 0)
    }
    p('#c58f52', x, v, w)
    p('#864527', x, v + 1, w)
  }
  for (let u = x + 20; u < x + w - 4; u += 31) {
    p('#462e22', u, y, 4, h)
    p('#93603b', u + 1, y, 2, h)
    p('#cf9458', u + 1, y, 1, h)
  }
  if (h >= 22 && w > 260) {
    for (let v = 2; v < h; v += 5) p('#e1ac67', x + 179 - Math.floor(v / 5), y + v, 11, 2)
    for (let v = 0; v < h; v++)
      for (const i of [0, 11]) {
        const u = x + 178 + i - Math.floor(v / 5)
        p('#583424', u, y + v, 4)
        p('#dea45b', u + 1, y + v, 2)
        p('#ffe4a2', u + 1, y + v)
      }
  }
}
function lattice(p: Plot, x: number, y: number, w: number, h: number) {
  p('#fff3d9', x, y, w, h)
  p('#788f86', x, y, w, 6)
  p('#3c5456', x, y + 5, w)
  for (let i = 0; i < w - 5; i += 6) {
    p('#425d5c', x + i, y + 1, 4, 3)
    p('#f1dea7', x + i + 1, y + 1, 2, 3)
  }
  if (h < 22) return
  for (let u = x + 16; u < x + w - 12; u += 53) {
    if (w > 240 && (u < x + 30 || u > x + w - 30)) continue
    for (let j = -9; j <= 9; j++) {
      const width = Math.min(10, 16 - Math.abs(j))
      const v = y + 15 + j
      p('#324f4c', u - width, v, width * 2 + 1)
      if (Math.abs(j) < 8) p(j > 2 ? '#a6c7b0' : '#f8e0af', u - width + 2, v, width * 2 - 3)
    }
    for (const d of [-5, 0, 5]) p('#5c786b', u + d, y + 8, 1, 16)
    for (const d of [-4, 4]) p('#5c786b', u - 8, y + 15 + d, 17)
    p('#985646', u - 1, y + 12, 3, 4)
  }
}
function rivets(p: Plot, x: number, y: number, w: number, h: number) {
  p('#4d5055', x, y, w, h)
  for (let i = 0; i < w - 1; i += 22) {
    const l = Math.min(21, w - i - 1)
    const u = x + i + 1
    p('#969fa1', u, y + 1, l, h - 2)
    p('#d4d7c6', u, y + 1, l)
    p('#76848a', u, y + h - 2, l)
    if (l < 12) continue
    for (const a of [u + 1, u + l - 3])
      for (const b of [y + 2, y + h - 5]) {
        p('#535967', a, b, 2, 2)
        p('#f8e6b9', a, b)
      }
    if (h > 10)
      for (let j = 0; j < 3; j++) {
        p('#51555a', u + 5, y + 3 + j * 2, l - 10)
        p('#ecdbb4', u + 5, y + 4 + j * 2, l - 10)
      }
  }
  if (h >= 24) for (let u = x; u < x + w; u++) p((u - x) % 10 < 5 ? '#533f35' : '#ebab49', u, y + h - 5, 1, 4)
}

export function workshopWall(p: Plot, x: number, y: number, w: number, h: number, kind: number, theme: Decor) {
  if (kind === 0) starChart(p, x, y, w, h)
  if (kind === 1 || kind === 2) masonry(p, x, y, w, h, kind === 2)
  if (kind === 3) stacks(p, x, y, w, h)
  if (kind === 4) lattice(p, x, y, w, h)
  if (kind === 5) rivets(p, x, y, w, h)
  p(theme.panel.lip, x, y + h - 1, w)
}
