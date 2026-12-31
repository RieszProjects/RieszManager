import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'
import { noise } from './interiorFloor'
import { windowBay } from './interiorWalls'

// Shape the opening row by row so a round window never paints over the
// lattice or books behind it. The cut glass has its own coloured shadow.
function opening(kind: number, row: number) {
  if (kind === 4) return Math.round(Math.sqrt(225 - (row - 14) ** 2))
  if (kind === 0 || kind === 3) return Math.round(19 * Math.sqrt(1 - (Math.max(0, 13 - row) / 13.5) ** 2))
  const cut = Math.max(0, Math.abs(14 - row) - 9)
  return kind === 1 ? 21 - cut : kind === 5 ? 23 - cut : 22
}

export function workshopWindow(p: Plot, x: number, foot: number, w: Decor, kind: number) {
  if (kind === 6) return windowBay(p, x, foot, true, w)
  const { nut, oak, trim, lip } = w.panel
  const y = foot - 40
  const metal = kind === 1 || kind === 5
  const glass = kind === 0 ? ['#414971', '#606796', '#9488ac'] : ['#c1e2dd', '#86acb3', '#a0cace']
  for (let j = -1; j <= 29; j++) {
    const d = opening(kind, Math.max(0, Math.min(j, 28)))
    const v = y + j
    p(nut, x - d - 1, v, 2 * d + 3)
    if (j < 0 || j > 28) continue
    p(j > 14 ? trim : lip, x - d, v, 2 * d + 1)
    if (j === 0 || j === 28) continue
    p(nut, x - d + 1, v, 2 * d - 1)
    for (let i = 3 - d; i < d - 2; i++) {
      const horizon = 14 + Math.round(3 * Math.sin((i + x) * 0.18) + Math.cos(i * 0.36))
      const ink = glass[j < horizon ? 0 : j < 21 ? 1 : 2]
      const line = metal
        ? i % 9 === 0 || j === 9 || j === 18
        : kind === 4
          ? Math.abs(i) === 10 || Math.abs(j - 14) === 10
          : kind === 3
            ? i % 8 === 0 || j === 12 || j === 22
            : kind === 0
              ? Math.abs(i) === 9 || j === 20
              : i === -9
      p(line ? nut : ink, x + i, v)
      if (!line && i + j === 4) p('#fff7d65c', x + i, v)
      if (!line && j > 21 && (i + j) % 9 < 3) p('#fffecc6e', x + i, v)
    }
    if (kind === 0 && noise(x, j) > 0.68) p('#fff5b3', x + (j % 11) - 5, v)
  }
  if (kind === 0)
    stamp(p, { g: '#ffd881', w: '#ffffe6' }, x - 5, y + 5, [
      '.....g.....',
      '....gwg....',
      '....gwg....',
      '...ggwgg...',
      'gggwwwwwggg',
      '...ggwgg...',
      '....gwg....',
      '....gwg....',
      '.....g.....',
    ])
  if (kind === 4)
    stamp(p, { b: '#486855', s: '#6b9672', w: '#fff4c5', d: '#954735' }, x - 9, y + 8, [
      '..s.........www..',
      '...bs......wwwww.',
      '.ss.b......wwwww.',
      '....b.......www..',
      '..sb.............',
      '..b.s............',
      's.b..s...........',
      '..b..............',
      '..b.........d....',
      '..b........dd....',
      '..b.......ddd....',
      '..b......wwww....',
      '..b.....bbbbb....',
    ])
  if (kind === 2) {
    for (let i = 0; i < 42; i++) p(oak, x - 21 + i, y + 25 - Math.round(i * 0.5), 1, 3)
    p(nut, x - 25, y, 50, 5)
    p(trim, x - 24, y + 1, 48, 2)
    for (let u = -23; u < 24; u += 4) p(lip, x + u, y + 1, 1, 2)
  }
  if (kind === 5) for (const u of [-21, 21]) for (const v of [6, 22]) p(lip, x + u, y + v)
  const half = kind === 4 ? 12 : 24
  p(nut, x - half, y + 29, half * 2 + 1, 3)
  p(lip, x - half + 1, y + 29, half * 2 - 1)
  if (metal) for (let u = -16; u <= 16; u += 8) p(trim, x + u, y + 30, 3)
}
