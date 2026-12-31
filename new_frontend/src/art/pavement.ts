import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'
import { noise } from './interiorFloor'
import { parquet } from './pavementParquet'
import type { Rect } from '../world/geometry'

const stone = { w: 26, h: 22, seam: '#b3bfc4', tones: ['#c8d4da', '#c4d0d7', '#d6ddde', '#dbdfdd'] }
const sand = { w: 32, h: 21, seam: '#b9c6c0', tones: ['#d5dcd6', '#e1decd', '#c6d8de', '#cddade'] }
const glaze = { w: 20, h: 18, seam: '#b3c3a8', tones: ['#d3ddbf', '#d8dfc3', '#ccdabd', '#c9d7b9'] }
const marble = { w: 32, h: 26, seam: '#d7c9b6', tones: ['#f0e4cf', '#efe2cd', '#eddec9', '#ebdecb'] }
const clay = { w: 24, h: 16, seam: '#c99176', tones: ['#e3a583', '#dea080', '#e3a987', '#dd9e80'] }
const materials = [stone, sand, glaze, null, marble, clay]

const brass = { d: '#a8b6be', b: '#bf975b', l: '#f4d994', h: '#fff0c0' }
const petals = { s: '#99b394', m: '#aec49e', l: '#f4f0cc', y: '#d7b56f' }

// 星饰跨过四块砖的接缝。砖面铺完后单独画，视口边缘也要包含星尖。
function stars(p: Plot, view: Rect) {
  const dx = 4 * stone.w, dy = 2 * stone.h
  for (let j = Math.floor((view.y - 4) / dy); j * dy < view.y + view.h + 4; j++) {
    const shift = (j & 1) * dx / 2
    const first = Math.floor((view.x - shift - 5) / dx) * dx + shift
    for (let x = first; x < view.x + view.w + 5; x += dx) {
      stamp(p, brass, x - 5, j * dy - 4, [
        '.....b.....', '....dld....', '...dblbd...', '..dblhlbd..', 'bbllhhhllbb',
        '..dblhlbd..', '...dblbd...', '....dld....', '.....b.....',
      ])
    }
  }
}

function vein(p: Plot, x: number, y: number, slope: number) {
  const shadow = '#a68a6826'
  p(shadow, x, y, 3)
  p(shadow, x + 3, y + slope, 5)
  p('#fff8df86', x + 4, y + 2 * slope, 4)
  p(shadow, x + 8, y + 2 * slope, 2)
  p(shadow, x + 10, y + 3 * slope, 4)
  p('#a2876517', x + 6, y, 4)
  p('#a2876517', x + 10, y - slope, 2)
}

// 砖面细节只使用砖内坐标，取样与绘制顺序、分块大小无关。
function detail(p: Plot, tile: typeof stone, x: number, y: number, seed: number) {
  const n = noise(y + seed, x - 31)
  const u = x + 3 + Math.floor(noise(x, y - seed) * (tile.w - 11))
  const v = y + 4 + Math.floor(noise(y + 17, x) * (tile.h - 8))
  if (tile === glaze && (x / tile.w + y / tile.h) % 2 === 0 && n < .17) {
    stamp(p, petals, x + 7, y + 6, [
      '.ll.ll.', 'lml.lml', 'lms.sml', '...y...', 'lms.sml', 'lml.lml', '.ss.ss.',
    ])
  } else if (tile === sand && n < .18) {
    p('#77a9a6', u, v, 3, 2)
    p('#a4cbc0', u + 1, v - 1, 2, 2)
    p('#fff8da', u + 1, v - 1)
    p('#8db3c1', u + 5, v + 2, 2)
    p('#b1d2c8', u - 2, v + 3)
  } else if (tile === marble && n < .37) {
    vein(p, x + 2 + Math.floor((u - x) * .6), v, n < .18 ? 1 : -1)
  } else if (n > .66) {
    p('#ffffe84d', u, v, 2 + Math.floor(n * 3))
    p('#79583620', u - 1, v + 2, 2)
  }
  if ((tile === clay || tile === marble) && n < .58) {
    p('#87412826', u + 4, v - 2)
    p('#fff8db57', u + 5, v - 2)
    p('#7647291c', u + 2, v + 1)
  }
}

export function pavement(p: Plot, view: Rect, theme: Decor, kind: number) {
  const tile = materials[kind]
  if (!tile) return parquet(p, view, theme)
  const { w, h, seam, tones } = tile
  const seed = theme.variation
  for (let j = Math.floor(view.y / h); j * h < view.y + view.h; j++) {
    const y = j * h
    const shift = tile === sand || tile === clay ? (j & 1) * w / 2 : 0
    for (let i = Math.floor((view.x - shift) / w); i * w + shift < view.x + view.w; i++) {
      const x = i * w + shift
      const n = noise(x + seed, y)
      const tone = tile === stone ? ((i + j) & 1) * 2 + Math.floor(n * 2) : Math.floor(n * tones.length)
      p(seam, x, y, w, h)
      p(tones[tone], x + 1, y + 1, w - 1, h - 1)
      p('#fff9dc44', x + 2, y + 1, w - 3)
      if (tile === clay || tile === glaze) {
        p('#fff7ca33', x + 1, y + 2, 1, h - 3)
        p('#9152361a', x + 2, y + h - 1, w - 3)
      }
      detail(p, tile, x, y, seed)
    }
  }
  if (tile === stone) stars(p, view)
}
