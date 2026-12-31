import { workshopWall } from './workshopWall'
import type { Decor } from './decor'
import { miniature } from './decorGallery'
import { curtains, wallpaper, wainscot } from './decorWall'
import { stamp, type Plot } from './gardenPixels'
import { noise } from './interiorFloor'
import { wallHeight } from '../world/plan'
import type { Rect } from '../world/geometry'

const dark = '#523729',
  oak = '#986441',
  trim = '#c99763',
  lip = '#ebc48c',
  nut = '#734a2b'
const bronze = { k: dark, s: '#82501b', m: '#b87a2e', h: '#f7dc88', l: '#fff1bf', w: '#faf5ea' }

export function wallShade(p: Plot, a: Rect) {
  const { x, y, w, h } = a
  for (const [size, ink] of [
    [13, '#3b2e2a09'],
    [8, '#3b2e2a0d'],
    [4, '#3b2e2a12'],
    [2, '#3b2e2a1c'],
  ] as const) {
    p(ink, x - size, y, w + 2 * size, h + size)
  }
}

export function partition(p: Plot, a: Rect, theme: Decor, foot = true) {
  const { nut, oak, trim, lip } = theme.panel
  const { x, y, w, h } = a
  p(dark, x, y, w, h)
  const length = foot ? h - 6 : h
  p(nut, x + 1, y, w - 2, foot ? h - 2 : h)
  p(trim, x + 1, y, w - 4, length)
  p(lip, x + 1, y, 1, length)
  p(oak, x + 3, y, 2, length)
  for (const v of foot ? [y, y + h - 7] : [y]) {
    p(dark, x, v, w, 5)
    p(trim, x + 1, v + 1, w - 2, 3)
    p(lip, x + 1, v + 1, w - 2)
  }
}

export function wall(p: Plot, a: Rect, tall: boolean, theme: Decor, kind = 6) {
  const { nut, oak, trim, lip } = theme.panel
  const { x, w } = a
  const foot = a.y + a.h
  const top = foot - (tall ? 49 : wallHeight)
  p(dark, x, top, w, foot - top)
  if (kind < 6) workshopWall(p, x + 5, top + 7, w - 10, foot - top - 18, kind, theme)
  else wallpaper(p, x + 5, top + 7, w - 10, foot - top - 18, theme)
  wainscot(p, x, foot, w, theme)
  p(oak, x + 1, top + 1, w - 2, 4)
  p(trim, x + 1, top + 1, w - 2, 2)
  for (const v of [top + 4, foot - 11]) {
    p(nut, x + 1, v, w - 2, 3)
    p(lip, x + 1, v, w - 2)
  }
  for (const u of [x, x + w - 5]) {
    p(dark, u, top, 5, foot - top)
    p(oak, u + 1, top + 1, 3, foot - top - 3)
    p(trim, u + 1, top + 1, 1, foot - top - 4)
  }
}

export function sconce(p: Plot, x: number, y: number) {
  for (const r of [14, 10, 7]) {
    for (let j = -r; j <= r; j++) {
      const n = Math.round(Math.sqrt(r * r - j * j))
      p('#ffe68a39', x - n, y + j, 2 * n + 1)
    }
  }
  stamp(p, bronze, x - 5, y - 9, [
    '.....s.....',
    '....mhm....',
    '...shhhk...',
    '..smhhhmk..',
    '.shlllllhk.',
    '.slwwwwllk.',
    '.slwwwwllk.',
    'smllllllhmk',
    'kshhhhhhhsk',
    '...skmks...',
    '..m.skks.m.',
    '.shmshhsmhs',
    '..sskhksss.',
    '....shs....',
    '.....m.....',
    '....shk....',
    '.....s.....',
  ])
}

function vista(p: Plot, x: number, y: number, w: number, h: number, variation: number) {
  p('#c4e2e2', x, y, w, h)
  const u = x + 4 + Math.floor(noise(y + variation, x) * (w - 14))
  p('#faf5ea', u, y + 2, 9)
  p('#faf5ea', u + 2, y + 1, 4)
  for (let i = 0; i < w; i++) {
    const ridge = Math.floor(h * (0.44 + 0.15 * Math.sin((i + x) * 0.24) + 0.07 * Math.cos(i * 0.42)))
    const bank = Math.floor(h * 0.78)
    p('#87aeb3', x + i, y + ridge, 1, bank - ridge)
    p('#a7d3de', x + i, y + bank, 1, h - bank)
    const tree = Math.floor((h * 0.52 + 3 * noise(i, x)) * Math.abs(i / w - 0.54) * 1.65)
    if (tree > 0) {
      p('#749566', x + i, y + h - tree, 1, tree)
      p('#b7ce90', x + i, y + h - tree)
    }
  }
  p('#fff1c9', x + 9, y + h - 2, 5)
}

export function painting(p: Plot, x: number, y: number, companion: boolean, theme: Decor) {
  const { nut, trim, lip } = theme.panel
  p('#734a2b44', x - 16, y - 7, 36, 17)
  p(nut, x - 18, y - 8, 36, 16)
  p(trim, x - 17, y - 7, 34, 14)
  p(lip, x - 17, y - 7, 34)
  p(dark, x - 16, y - 6, 32, 12)
  miniature(p, x - 15, y - 5, companion ? theme.companion : theme.painting, Boolean(theme.variation & 8))
}

export function windowBay(p: Plot, x: number, foot: number, tall: boolean, theme: Decor, indoor = false) {
  const { nut, trim, oak } = theme.panel
  const h = tall ? 27 : 14
  const y = foot - h - 12
  p(dark, x - 23, y - 2, 46, h + 4)
  p(trim, x - 22, y - 1, 44, h + 2)
  if (indoor) {
    p('#a88656', x - 21, y, 42, h)
    p('#ead3a3', x - 21, y + 1, 42, h - 5)
    p(theme.carpet.d, x - 21, y + h - 3, 42, 3)
    for (const u of [-19, -13, 8, 10]) p('#76604a', x + u, y + 1, 1, h - 2)
  } else vista(p, x - 21, y, 42, h, theme.variation)
  for (let i = 0; i < h; i++) {
    for (const u of [-8, 7, 17]) p('#faf5ea56', x + u - Math.floor(i * 0.45), y + i, 3)
  }
  for (const u of [-8, 6]) {
    p(nut, x + u, y, 2, h)
    p('#efe5d1', x + u, y, 1, h)
  }
  p(oak, x - 21, y + Math.floor(h / 3), 42)
  p('#faf5ea', x - 21, y + Math.floor(h / 3) - 1, 42)
  p(nut, x - 25, y + h, 50, 3)
  p('#f4d699', x - 25, y + h, 50)
  curtains(p, x, y, h, theme)
}

export function sunlight(p: Plot, x: number, foot: number) {
  for (let j = 0; j < 64; j++) {
    const u = x - 20 + Math.floor(j * 0.54)
    const v = foot + j
    p('#fff3bf14', u - 8, v, 57)
    if (j < 5 || j === 36 || j === 37) continue
    for (const d of [0, 14, 28]) {
      p(['#fff5c732', '#fff5c72a', '#fff5c721', '#fff5c712'][Math.floor(j / 16)], u + d, v, 12)
    }
  }
}

export function portico(p: Plot, x: number, y: number, half: number) {
  p(trim, x - half, y, half * 2, 3)
  p(nut, x - half, y + 3, half * 2, 3)
  p(lip, x - half, y + 3, half * 2, 2)
  for (const side of [-1, 1]) {
    const u = x + side * (half + 5) - 5
    p('#3b2e2a2e', u, y + 6, 12, 3)
    p(dark, u, y - 36, 10, 42)
    p(oak, u + 1, y - 35, 8, 40)
    p(trim, u + 2, y - 32, 5, 34)
    p(lip, u + 2, y - 32, 1, 34)
    p(oak, u + 5, y - 24, 1, 21)
    for (const v of [y - 36, y - 31, y - 3, y + 2]) {
      p(nut, u - 1, v, 12, 4)
      p(trim, u, v, 10, 2)
      p(lip, u + 1, v, 8)
    }
    stamp(p, bronze, u + 2, y - 28, ['..m..', '.mhms', 'shlhs', '.shs.', '..s..'])
  }
}

export function alcove(p: Plot, x: number, y: number) {
  p(trim, x - 12, y - 6, 24, 14)
  p(oak, x - 10, y - 8, 20, 16)
  p(dark, x - 10, y - 5, 20, 12)
  p(dark, x - 8, y - 7, 16, 4)
  const bindings = ['#68826d', '#bc6952', '#dcaa60', '#6f8796']
  for (let i = 0; i < 4; i++) {
    const u = x - 9 + i * 3
    const v = y - 2 + (i % 3)
    p(bindings[i], u, v, 2, y + 6 - v)
    p(lip, u, v + 1, 2)
  }
  p('#a7d3de', x + 5, y - 2, 3, 5)
  p('#6ca4b5', x + 4, y + 1, 5, 5)
  p('#dff2f5', x + 5, y + 1, 1, 3)
  p(nut, x - 13, y + 6, 26, 3)
  p(lip, x - 12, y + 6, 24)
}
