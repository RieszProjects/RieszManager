import type { Decor } from './decor'
import { tapestry } from './decorWeave'
import type { Plot } from './gardenPixels'
import type { Rect } from '../world/geometry'

export function noise(x: number, y: number) {
  let a = Math.imul(x, 65537) ^ Math.imul(y, 0x78ab21)
  a = Math.imul(a ^ (a >>> 13), 0x5bd1e995)
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296
}

// 以世界坐标定位整块木板。所有纹理都留在本板内，裁切块不必查找邻板。
export function boards(p: Plot, view: Rect, theme: Decor) {
  const { length, tones, seam } = theme.floor
  const seed = theme.variation
  for (let y = Math.floor(view.y / 12) * 12; y < view.y + view.h; y += 12) {
    const offset = Math.floor(noise(y, seed) * length)
    const first = Math.floor((view.x - offset) / length) * length + offset
    for (let x = first; x < view.x + view.w; x += length) {
      const t = noise(x + seed, y)
      p(seam, x, y, length, 12)
      p(tones[Math.floor(t * tones.length)], x + 1, y, length - 1, 11)
      p('#ffe2ad55', x + 1, y, length - 1)
      const u = x + 4 + Math.floor(noise(y, x - seed) * (length - 34))
      const v = y + 3 + Math.floor(noise(x, y + seed) * 5)
      p('#89462714', u, v, 12 + Math.floor(t * 17))
      p('#fff8d81e', u + 4, v + 1, 10)
      if (t < 0.23) {
        p('#7745261f', u + 11, v - 1, 4)
        p('#89462716', u + 8, v - 2, 10)
        p('#89462716', u + 18, v - 1, 8)
      } else if (t > 0.65) {
        p('#fff8d81c', u + 2, v - 2, 12)
        p('#89462712', u + 14, v - 1, 6)
      }
    }
  }
}

export function rug(p: Plot, x: number, y: number, w: number, h: number, green: boolean, view: Rect, theme: Decor) {
  if (x + w + 3 < view.x || x - 3 > view.x + view.w || y + h + 3 < view.y || y - 3 > view.y + view.h) return
  const long = w > h
  const weave: Plot = (c, i, j, a = 1, b = 1) => (long ? p(c, x + i, y + j, a, b) : p(c, x + j, y + i, b, a))
  p('#3b2e2a30', x + 1, y + 2, w, h)
  tapestry(weave, Math.max(w, h), Math.min(w, h), green ? theme.carpet : theme.runner, theme)
}
