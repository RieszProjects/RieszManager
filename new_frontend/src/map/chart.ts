import { estate, pavilion } from './houses'
import { bank } from '../world/courtyard'
import { basin, shopfront, tree } from './symbols'
import { workshopDecor } from '../art/decor'
import { noise } from '../art/interiorFloor'
import { pixels, type Plot } from '../art/gardenPixels'
import type { Point } from '../world/geometry'
import type { Scene } from '../world/plan'

// Both maps use the actual plan. Round the two edges, not the width:
// adjacent rooms must still share a wall on a small drawing.
export function drawChart(
  canvas: HTMLCanvasElement,
  scene: Scene,
  origin: Point,
  scale: number,
  overview = false,
) {
  const c = canvas.getContext('2d')!
  const { width, height } = canvas
  const p = pixels(c, false)
  const X = (x: number) => Math.round((x - origin.x) * scale)
  const Y = (y: number) => Math.round((y - origin.y) * scale)
  const box: Plot = (color, x, y, w = 1, h = 1) => {
    p(color, X(x), Y(y), Math.max(1, X(x + w) - X(x)), Math.max(1, Y(y + h) - Y(y)))
  }
  const { campus, level, shop } = scene
  const detailed = scale > 0.115
  if (!overview) p('#eee4be', 0, 0, width, height)
  const { left, right, north, south } = campus
  if (level === 1) {
    box('#81926a', left, north, right - left, south - north)
    box('#c4d49a', left + 6, north + 6, right - left - 12, south - north - 12)
    for (let y = 0; y < height; y += 7)
      for (let x = 0; x < width; x += 9) {
        const n = noise(x, y)
        if (n < 0.53 && x > X(left) && x < X(right) - 6 && y > Y(north) && y < Y(south) - 6)
          p(n < 0.15 ? '#eef0ae' : '#afc48c', x + Math.floor(n * 9), y + Math.floor(noise(y, x) * 7), 2)
      }
    if (detailed) {
      for (const sign of [-1, 1]) {
        const u = sign < 0 ? X(left) : X(right)
        for (let i = Y(north) + 8; i <= Y(south); i += 10) {
          const x = u - sign * (2 + Math.floor(noise(i, u) * 5))
          tree(p, x, i, Number(noise(i, 0) > 0.35))
        }
        const y = sign < 0 ? Y(north) + 8 : Y(south)
        for (let i = X(left) + 7; i < X(right); i += 10)
          tree(p, i, y + Math.floor(noise(i, y) * 5) - 3, Number(noise(i, 1) > 0.3))
      }
    }
    for (const lane of campus.lanes) {
      const top = campus.rows[0].y + 16,
        length = campus.rows.at(-1)!.path - top + 16
      box('#a4a67c', lane - 31, top, 62, length)
      box('#fff0c9', lane - 24, top, 48, length)
    }
    for (const row of campus.rows) {
      const x = campus.lanes[0] - 24,
        w = campus.lanes.at(-1)! - x + 24
      for (const y of [row.path, row.y + 40]) {
        box('#a2ab79', x, y + 22, w, 6)
        box('#fff1c4', x, y - 24, w, 46)
        for (const lane of campus.lanes) {
          box('#bc8859', lane - 12, y - 12, 24, 24)
          box('#568577', lane - 6, y - 6, 12, 12)
        }
      }
    }
    for (const pool of scene.pools) {
      for (let dy = -pool.depth; dy < pool.depth; dy += 4) {
        const [l, r] = bank(pool, dy)
        box('#6a9276', l - 5, pool.y + dy, r - l + 10, 4)
        box('#66b4b0', l, pool.y + dy, r - l, 4)
        if (dy % 12 === 0) box('#ade0be', l + 4, pool.y + dy, 6, 2)
      }
      if (overview) {
        for (let i = 0; i < 7; i++) {
          const dy = Math.round((noise(i, pool.x) - 0.5) * pool.depth * 1.5)
          const [l, r] = bank(pool, dy)
          const x = X(i % 2 ? l + 12 : r - 12),
            y = Y(pool.y + dy)
          p('#4f925c', x - 2, y, 5, 2)
          p('#b0c966', x - 1, y - 1, 3, 2)
          if (i % 3 === 0) p('#fdb1a1', x, y - 2, 2, 2)
        }
      }
      if (pool.bridge) {
        box('#835136', pool.x - 18, pool.y - pool.depth - 6, 36, 2 * pool.depth + 12)
        box('#efbb77', pool.x - 13, pool.y - pool.depth - 6, 26, 2 * pool.depth + 12)
      }
    }
    if (scene.court.y < 200) box('#fce5b6', scene.court.x - 288, scene.court.y - 18, 576, 29)
    box('#a0734e', shop.x - 144, shop.y, 288, 176)
    box('#ffe4af', shop.x - 134, shop.y + 10, 268, 156)
    for (let i = 0; i < 7; i++) box(i % 2 ? '#fff6cd' : '#b55e3f', shop.x - 56 + i * 16, shop.y - 10, 16, 32)
    box('#f6e7b1', shop.x - 17, shop.y - 70, 34, 60)
  }
  for (const wing of scene.wings) {
    const { x, y, west, east, top, bottom } = wing
    if (
      X(x + 292) < 0 ||
      X(x - 292) > width ||
      Y(y + bottom + 72) < 0 ||
      Y(y + Math.min(west, east, top) - 12) > height
    )
      continue
    const { runner, carpet } = workshopDecor(wing.seed, level, wing.theme)
    box('#ebcd9c', x - 288, y + west, 136, -west)
    box('#f1dcb3', x + 152, y + east, 136, -east)
    box('#fff2cd', x - 152, y + top, 304, -top)
    for (const [u, v] of [
      [-288, west],
      [152, east],
    ]) {
      box('#9e5942', x + u, y + v, 136, 25)
      box('#d78658', x + u + 2, y + v + 2, 132, 16)
      for (let i = 10; i < 130; i += 18) box('#efae76', x + u + i, y + v, 4, 15)
    }
    box(runner.f, x - 152, y + top, 304, 24)
    box(runner.d, x - 152, y + top + 24, 304, 5)
    if (wing.total > 1) {
      for (let v = 0; v < 5; v++) box('#966641', x - 40, y + top + 24 + 8 * v, 80, 5)
    }
    if (level === 1) {
      box('#fff1c4', x - 20, y + 90, 40, bottom - 22)
      box('#f7ddb2', x - 288, y, 576, 96)
      box(carpet.f, x - 257, y + 21, 514, 34)
      for (const bay of wing.bays) {
        box('#75542c52', bay.x - 112, y + 104, 240, bay.bottom - 90)
        box('#f8dfb7', bay.x - 120, y + 96, 240, bay.bottom - 96)
        box(bay.kind === 'tea' ? carpet.s : runner.s, bay.x - 100, y + 127, 200, bay.bottom - 164)
      }
    }
  }
  for (const wall of scene.walls) box('#74573e', wall.x, wall.y, wall.w, wall.h)
  for (const a of scene.items) {
    const x = X(a.x),
      y = Y(a.y)
    if (x < -32 || y < -32 || x > width + 32 || y > height + 32) continue
    const w = Math.max(2, Math.round(a.width * scale))
    const u = x - Math.floor(w / 2)
    switch (a.kind) {
      case 'desk':
      case 'bench':
      case 'bookcase':
      case 'conference':
      case 'market':
      case 'sofa':
      case 'seat': {
        const h = Math.max(2, Math.floor(w * 0.48))
        const soft = a.kind === 'sofa' || a.kind === 'seat'
        p(soft ? '#4a7866' : '#976342', u, y - h, w, h)
        if (detailed) {
          p(soft ? '#8cad7c' : '#dfaa68', u + 1, y - h, w - 2, h - 1)
          if (a.kind === 'desk' || a.kind === 'bench') p('#42685c', x - 1, y - h, 3, 2)
        }
        break
      }
      case 'bamboo':
      case 'tree':
      case 'bush':
      case 'plant': {
        if (detailed && a.kind === 'tree') {
          if (overview) {
            for (const sign of [-1, 1]) tree(p, x + sign * 7, y + Math.round(noise(x, y) * 6), sign < 0 ? 1 : 2)
          }
          tree(p, x, y, a.variant % 5 === 1 ? 2 : a.variant % 2)
          continue
        }
        const r = Math.max(1, Math.round(w * 0.45))
        p('#597043', x - r + 1, y - r + 1, 2 * r - 1, r + 1)
        p('#809f65', x - r, y - r, 2 * r + 1, r)
        p('#a5bd71', x - r + 1, y - r - 1, 2 * r - 1, r)
        if (r > 2) p('#b4c877', x - r + 2, y - r - 2, r, 2)
        if (r > 2) p(a.variant % 2 ? '#fff2be' : '#e4a68a', x - 1, y - r, 2, 2)
        break
      }
      case 'fountain': {
        // At atlas scale the interactive landmark carries the fountain.
        if (overview) break
        if (detailed) {
          basin(p, x, y)
          continue
        }
        const r = Math.max(3, Math.round(60 * scale))
        for (let j = -r; j <= r; j++) {
          const dx = Math.round(Math.sqrt(r * r - j * j))
          p('#957b53', x - dx, y + j, dx * 2 + 1)
          if (dx > 1) p('#fef6cd', x - dx + 1, y + j, dx * 2 - 1)
          if (dx > 2 && Math.abs(j) < r - 1) p('#65b4bb', x - dx + 2, y + j, dx * 2 - 3)
        }
        p('#efffff', x - 1, y - 2, 3, 5)
      }
    }
  }
  if (overview) {
    for (const wing of scene.wings) {
      const { x, y } = wing
      estate(p, wing, X(x), Y(y - 4), scale)
      for (const b of wing.bays)
        pavilion(p, X(b.x), Y(y + 108), Math.round(241 * scale), Math.round((b.bottom - 104) * scale), b.kind)
    }
    pavilion(p, X(shop.x), Y(shop.y), Math.round(288 * scale), Math.round(176 * scale), 'shop')
  }
  if (!overview && detailed && level === 1) shopfront(p, X(shop.x), Y(shop.y + 23))
}

export function cityBounds(scene: Scene) {
  const { left, right, north, south } = scene.campus
  return { x: left - 32, y: north - 32, w: right - left + 64, h: south - north + 64 }
}
