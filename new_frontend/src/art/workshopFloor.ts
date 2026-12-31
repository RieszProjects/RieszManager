import type { Rect } from '../world/geometry'
import { noise } from './interiorFloor'
import type { Plot } from './gardenPixels'

// Flat-topped tiles, offset every other column so the sloping edges mesh.
// Each scanline belongs to a single tile, even on a chunk boundary.
export function honeycomb(p: Plot, view: Rect, seed: number) {
  const tones = ['#d2dfc9', '#d7e1cc', '#e0e3d0', '#d8dfc4', '#c9d9c6']
  for (let i = Math.floor((view.x - 16) / 16); i * 16 < view.x + view.w + 16; i++) {
    const x = i * 16
    const dy = (i & 1) * 9
    for (let y = 18 * Math.floor((view.y - dy) / 18) + dy; y < view.y + view.h; y += 18) {
      const color = tones[Math.floor(noise(x + seed, y) * tones.length)]
      for (let j = 0; j < 18; j++) {
        const width = 10 - Math.floor((Math.abs(j - 8.5) * 4) / 9 + 0.5)
        p('#afc3ac', x - width, y + j, 2 * width)
        if (j !== 0) p(j === 1 ? '#e8ecd5' : color, x - width + 1, y + j, 2 * width - 1)
      }
      if (noise(x, y) > 0.94) {
        p('#abc4af', x - 2, y + 8, 5, 3)
        p('#93b6a3', x - 1, y + 7, 3, 5)
        p('#e8e7b4', x, y + 8, 1, 2)
      }
    }
  }
}

export function plating(p: Plot, view: Rect) {
  for (let y = Math.floor(view.y / 24) * 24; y < view.y + view.h; y += 24) {
    for (let x = Math.floor(view.x / 32) * 32; x < view.x + view.w; x += 32) {
      p('#a29888', x, y, 32, 24)
      p('#dbcab0', x + 1, y + 1, 31, 23)
      p(noise(x, y) < 0.5 ? '#c7bda9' : '#ccc1ab', x + 1, y + 2, 31, 22)
      for (const i of [2, 28])
        for (const j of [3, 20]) {
          p('#ad9c8a', x + i, y + j, 2, 2)
          p('#ecdfc4', x + i, y + j)
        }
      if (noise(y, x) < 0.22)
        for (let i = 0; i < 4; i++) {
          p('#b4a895', x + 11 + i * 3, y + 10, 2, 4)
          p('#d9cdb3', x + 11 + i * 3, y + 10, 1, 4)
        }
    }
  }
}
