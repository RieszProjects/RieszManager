import { stamp, type Plot } from './gardenPixels'
import type { Rect } from '../world/geometry'

export function noise(x: number, y: number) {
  let a = Math.imul(x, 65537) ^ Math.imul(y, 0x78ab21)
  a = Math.imul(a ^ (a >>> 13), 0x5bd1e995)
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296
}

const oak = ['#dfb487', '#e2b689', '#e3b98e', '#e3b78b', '#e1b78c']

// 所有接缝都从世界原点排起。跨房间裁切时保留同一块板的木纹。
export function boards(p: Plot, view: Rect) {
  for (let y = Math.floor(view.y / 12) * 12; y < view.y + view.h; y += 12) {
    const offset = Math.floor(noise(y, 32) * 68)
    for (let x = Math.floor((view.x - offset) / 68) * 68 + offset; x < view.x + view.w; x += 68) {
      const t = noise(x, y)
      p('#d1a47b', x, y, 68, 12)
      p(oak[Math.floor(t * oak.length)], x + 1, y, 67, 11)
      p('#f2c99080', x + 1, y, 67)
      const u = x + 4 + Math.floor(noise(y, x) * 32)
      const v = y + 3 + Math.floor(t * 5)
      p('#a16f4315', u, v, 12 + Math.floor(t * 17))
      p('#faf5ea21', u + 4, v + 1, 10)
      if (t < .25) {
        p('#a16f432b', u + 11, v - 1, 4)
        p('#a16f431c', u + 8, v - 2, 10)
      }
    }
  }
}

const sage = { d: '#546f61', f: '#769083', m: '#91a58c', s: '#b6b998', h: '#e4cd9e' }
const clay = { d: '#995947', f: '#bf7460', m: '#ce8b6e', s: '#dfa57c', h: '#f2cf98' }
const flower = [
  '....m....', '.s.msm.s.', '..mmsmm..', '.mmdhdmm.', 'msshhhssm',
  '.mmdhdmm.', '..mmsmm..', '.s.msm.s.', '....m....',
]

export function rug(p: Plot, x: number, y: number, w: number, h: number, green: boolean, view: Rect) {
  if (x + w + 3 < view.x || x - 3 > view.x + view.w || y + h + 3 < view.y || y - 3 > view.y + view.h) return
  const ink = green ? sage : clay
  const { d, f, m, s } = ink
  const long = w > h
  const length = long ? w : h
  const width = long ? h : w
  const weave: Plot = (c, i, j, a = 1, b = 1) =>
    long ? p(c, x + i, y + j, a, b) : p(c, x + j, y + i, b, a)
  p('#3b2e2a30', x + 1, y + 2, w, h)
  for (let j = 1; j < width - 1; j += 3) {
    for (const u of [-2, length]) weave('#e8c794', u, j, 2, 2)
  }
  p(d, x, y, w, h)
  p(f, x + 1, y + 1, w - 2, h - 2)
  for (const i of [2, 7]) {
    for (const u of [i, length - i - 1]) weave(i === 2 ? s : m, u, i, 1, width - 2 * i)
    for (const v of [i, width - i - 1]) weave(i === 2 ? s : m, i, v, length - 2 * i)
  }
  for (const side of [0, 1]) {
    const v = side ? width - 5 : 4
    for (let u = 8 + (length / 2 - 8) % 16; u < length - 7; u += 16) {
      weave(m, u - 4, v, 9, 2)
      weave(s, u - 6, v + side, 2)
      weave(s, u + 5, v + side, 2)
      weave(s, u - 1, v - 1, 3, 4)
      weave(f, u, v, 1, 2)
    }
    const end = side ? length - 16 : 15
    stamp(weave, ink, end - 4, width / 2 - 4, flower)
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        weave(m, end + (side ? -1 : 1) * (11 - i), width / 2 + i * sign, 2)
        weave(s, end, width / 2 + (6 + i) * sign)
      }
      weave(s, end - 2, width / 2 + 10 * sign, 5)
      weave(m, end - 3, width / 2 + 9 * sign)
      weave(m, end + 3, width / 2 + 9 * sign)
    }
  }
}
