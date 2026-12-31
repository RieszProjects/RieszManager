import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'

import { glyphs } from './glyphs'

const enamel = [
  '#334780',
  '#23706a',
  '#91422d',
  '#66407e',
  '#2e628b',
  '#506824',
  '#8b3757',
  '#68524a',
  '#285039',
  '#546086',
  '#86431b',
  '#3e5263',
]
const inks = { w: '#fff9d9', y: '#ffcf64', r: '#ff9891', g: '#9ce4b1', d: '#382c33' }
function seal(id: number) {
  const motif = id % glyphs.length
  const set = Math.floor(id / glyphs.length)
  const color = (motif * 7 + set) % enamel.length
  const shape = (Math.floor(motif / 3) + Math.floor(set / enamel.length)) % 4
  const cycle = Math.floor(set / (4 * enamel.length))
  // After all combinations of the base palette, encode further enamel
  // colours in three disjoint five-bit channels; avoid recycling a seal.
  const extra = ((cycle - 1) * enamel.length + color) * 1597
  const fill = cycle
    ? '#' + (0x302020 + ((extra & 31) << 16) + (((extra >> 5) & 31) << 8) + ((extra >> 10) & 31)).toString(16)
    : enamel[color]
  return { fill, shape, rows: glyphs[motif] }
}

// A woven, foreshortened version sits flush with the floor between the posts.
export function inlay(p: Plot, x: number, y: number, seed: number) {
  const { fill, rows } = seal(seed)
  for (let j = -7; j <= 7; j++) {
    const half = 15 - Math.max(0, Math.abs(j) - 3) * 2
    p('#b98d58', x - half, y + j, 2 * half + 1)
    if (Math.abs(j) < 7) p('#f3d6a1', x - half + 2, y + j, 2 * half - 3)
    if (Math.abs(j) < 6) p(fill, x - half + 3, y + j, 2 * half - 5)
  }
  stamp(p, inks, x - 4, y - 4, rows)
}

export function crest(p: Plot, x: number, y: number, seed: number, large = false) {
  const { fill, rows, shape } = seal(seed)
  const radius = large ? 15 : 9
  for (let j = -radius; j <= radius; j++) {
    const v = Math.abs(j)
    const u =
      shape === 0
        ? Math.floor(Math.sqrt((radius + 0.3) ** 2 - j * j))
        : shape === 1
          ? radius - Math.max(0, v - radius + 3)
          : shape === 2
            ? radius - Math.max(0, Math.ceil((v - radius * 0.4) * 0.94))
            : radius - Math.max(0, j > 0 ? 2 * (v - radius + 4) : v - radius + 2)
    p('#452f2852', x - u + 1, y + j + 1, 2 * u + 1)
    p('#533124', x - u, y + j, 2 * u + 1)
    if (v < radius) p(j < 0 ? '#ffeb9e' : '#d09a54', x - u + 1, y + j, 2 * u - 1)
    if (v < radius - 1) p(fill, x - u + 2, y + j, 2 * u - 3)
  }
  p('#fff9d8', x - 4, y - radius + 1, 5)
  stamp(p, { w: '#2b273a77', y: '#2b273a77', r: '#2b273a77', g: '#2b273a77', d: '#2b273a77' }, x - 4, y - 3, rows)
  stamp(p, inks, x - 4, y - 4, rows)
  if (large)
    for (const d of [-1, 1]) {
      p('#f7d48e', x + 10 * d - 1, y, 3)
      p('#f7d48e', x + 10 * d, y - 1, 1, 3)
      p('#fff4db', x, y + 10 * d, 1, 2)
    }
}

export function banner(p: Plot, x: number, top: number, seed: number, theme: Decor) {
  const y = top - 44
  const cloth = theme.runner
  p('#603b2b', x - 29, y, 58, 3)
  p('#eeba67', x - 28, y, 56)
  for (const d of [-1, 1]) {
    p('#9f672f', x + 29 * d - 2, y - 1, 5, 5)
    p('#ffe5a2', x + 29 * d - 1, y, 3, 2)
  }
  for (let i = -22; i <= 22; i++) {
    const h = 41 - Math.floor(Math.abs(i) * 0.32)
    p('#51322340', x + i + 2, y + 4, 1, h)
    p(cloth.d, x + i, y + 1, 1, h)
    p(Math.abs(i) === 20 ? cloth.s : cloth.f, x + i, y + 2, 1, h - 3)
    p(cloth.h, x + i, y + h - 2)
  }
  crest(p, x, y + 19, seed, true)
}
