import { bank, type Pool } from '../world/courtyard'
import { stamp, type Plot } from './gardenPixels'
import { noise } from './interiorFloor'

function lotus(p: Plot, x: number, y: number, n: number) {
  for (let j = -3; j <= 3; j++) {
    const r = Math.floor(6 * Math.sqrt(1 - (j * j) / 13))
    p('#386b55', x - r, y + j + 1, r * 2)
    p(j < 1 ? '#9bbd5f' : '#739c50', x - r, y + j, r * 2)
    if (j >= 0) p('#509786', x, y + j, j + 1)
  }
  p('#c1d785', x - 4, y - 2, 5)
  if (n % 3) return
  p('#ba6067', x - 4, y - 4, 8, 3)
  p('#f69894', x - 3, y - 5, 6, 3)
  p('#ffe1bc', x - 1, y - 7, 2, 4)
  for (const d of [-1, 1]) p('#ffbeb2', x + d * 3 - 1, y - 5, 2, 2)
  p('#fcdc7b', x - 1, y - 3, 3)
}

export function pond(p: Plot, pool: Pool) {
  const { x, y, depth, bend, bridge } = pool
  for (let v = -depth; v < depth; v++) {
    const [l, r] = bank(pool, v)
    const w = r - l
    p('#63794e', l - 5, y + v, w + 10)
    p('#b5af7e', l - 3, y + v, w + 6)
    p('#efd4a0', l - 2, y + v, w + 4)
    p(v < 0 ? '#326e68' : '#417d71', l, y + v, w)
    if (w > 12) p(v < -depth * 0.61 ? '#4d8979' : v > depth * 0.6 ? '#74b39a' : '#60a698', l + 4, y + v, w - 8)
    if (w > 24) p(v < 0 ? '#57998d' : '#70b3a5', l + 8, y + v, w - 16)
    if (w < 38) continue
    const n = noise(v, x + bend)
    if (n < 0.28) p('#b7dbb7', l + 10 + Math.floor((w - 27) * noise(v, 63)), y + v, 3 + Math.floor(n * 16))
    if (n > 0.6) p('#438778', l + 3, y + v, 3 + Math.floor(n * 7))
  }
  for (let i = 0; i < 13; i++) {
    const v = Math.round((noise(i, 32 + x) - 0.5) * depth * 1.6)
    const [l, r] = bank(pool, v)
    const u = i % 2 ? l + 9 + i : r - 9 - i
    if (!bridge || Math.abs(u - x) > 30) lotus(p, u, y + v, i)
  }
  if (!bridge) return
  const top = y - depth - 10
  for (let j = 0; j < 2 * depth + 20; j += 6) {
    const v = top + j
    p('#613c2c', x - 22, v, 45, 6)
    p(j % 12 ? '#ae7144' : '#bb8051', x - 19, v, 39, 5)
    p('#e5ac6d', x - 19, v, 39)
    p('#966041', x - 19 + (j % 17), v + 3, 13)
  }
  for (const side of [-1, 1]) {
    const u = x + side * 21
    p('#683d2a', u - 2, top - 5, 5, depth * 2 + 24)
    p('#d9995a', u - 1, top - 5, 2, depth * 2 + 22)
    for (let i = 0; i <= 4; i++) {
      const v = top + i * (depth / 2 + 5)
      p('#582f22', u - 3, v - 13, 7, 14)
      p('#b05a3c', u - 2, v - 12, 4, 11)
      p('#ffe6a9', u - 3, v - 13, 6, 3)
      p('#c68c45', u - 4, v - 11, 8, 2)
    }
  }
}

// Cloud-pattern stepping stones set between the end of the gallery and the spring.
const scales = { s: '#316c61', r: '#af5036', o: '#ee8051', w: '#fff5cb', g: '#ffdb76', t: '#dcecb1' }

// Fish move around the middle of a pool. On a bridge the observer sees
// them disappear one pixel at a time under the deck, then reappear.
export function koi(p: Plot, pool: Pool, t: number) {
  const local = t + pool.x * 0.017
  for (let i = 0; i < (pool.width < 50 ? 2 : 3); i++) {
    const phase = local * (0.44 + i * 0.04) + i * 2.1
    const v = Math.round(Math.sin(phase * 1.8) * pool.depth * 0.35)
    const [l, r] = bank(pool, v)
    const facing = Math.cos(phase) > 0 ? 1 : -1
    const x = Math.round((l + r) / 2 + Math.sin(phase) * (r - l) * 0.3)
    const y = pool.y + v
    const tail = Math.round(Math.sin(phase * 13))
    const pen: Plot = (color, u, v, w = 1, h = 1) => {
      const a = x + (facing > 0 ? u : -u - w + 1)
      for (let j = 0; j < w; j++) {
        if (pool.bridge && Math.abs(a + j - pool.x) < 25) continue
        p(color, a + j, y + v, 1, h)
      }
    }
    pen('#38786c80', -4, 2, 9, 2)
    pen('#ffdea0', -5, tail, 2, 1)
    pen('#ecab69', -4, tail - 1, 1, 3)
    stamp(pen, scales, -3, -2, ['..w...w.', '..woorw.', 'gwworwwr', '.wgoroow', '...w..w.'])
    pen('#54382b', 3, -1)
    if (Math.cos(phase * 3) > 0.5) pen('#c6f4d4', 6, -2, 2)
  }
}
