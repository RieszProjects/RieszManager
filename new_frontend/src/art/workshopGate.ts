import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'

const gold = { k: '#49372e', d: '#815228', b: '#ce9147', y: '#f9d482', w: '#fff9d9' }
const lights = { ...gold, g: '#608a7d', i: '#e7ffed', l: '#98dbca', a: '#de6b45', r: '#9b4135' }

// The gate is cut away on the near face. Its feet never extend inside the
// walkable door. Only the decorative springers reach across the opening.
export function workshopGate(
  p: Plot,
  x: number,
  y: number,
  half: number,
  kind: number,
  theme: Decor,
  main: boolean,
) {
  const { nut, oak, trim, lip } = theme.panel
  const low = y + 6
  const high = y - 34
  p(nut, x - half, y, 2 * half, 6)
  p(trim, x - half, y + 1, 2 * half, 4)
  p(lip, x - half, y + 1, 2 * half)
  if (kind === 5)
    for (let i = 0; i < 2 * half - 5; i += 8)
      for (let j = 0; j < 4; j++) p('#5f5242', x - half + i + j, y + j + 1, 4)
  for (const sign of [-1, 1]) {
    const left = x + sign * half - (sign < 0 ? 10 : 0)
    const face: Plot = (ink, i, v, w = 1, h = 1) => p(ink, x + sign * (half + i) - (sign < 0 ? w : 0), y + v, w, h)
    p('#392b242d', left - 1, low, 12, 3)
    p('#44302b', left, high, 10, 40)
    p(nut, left + 1, high + 1, 8, 38)
    p(oak, left + 1, high + 1, 6, 38)
    p(trim, left + 1, high + 1, 3, 38)
    p(lip, left + 1, high + 1, 1, 36)
    if (kind === 0 || kind === 4 || kind === 3) {
      // Inward curve of a stone moon gate or a carved timber arch.
      const reach = kind === 4 ? 15 : kind === 3 ? 8 : 12
      for (let j = 0; j < reach; j++) {
        const u = Math.ceil(reach - Math.sqrt(reach ** 2 - (reach - j) ** 2))
        face(nut, -u, -33 + j, u + 5)
        face(trim, 1 - u, -33 + j, u + 2)
        face(lip, 1 - u, -33 + j)
        if (j % 5 === 0) face(oak, -u, -33 + j, u + 4)
      }
    }
    if (kind === 1) {
      p('#225852', left + 2, y - 28, 6, 25)
      p('#b9e0c7', left + 3, y - 27, 4, 23)
      for (let i = 0; i < 4; i++) {
        p('#f0ffdc', left + 4, y - 26 + 6 * i, 2, 3)
        p('#568675', left + 3, y - 23 + 6 * i, 4)
      }
      stamp(p, lights, left + 1, y - 26, [
        '..kkkk..',
        '.kbyybk.',
        'kylgligk',
        'kygiilgk',
        'kblilggk',
        'kdgggggk',
        '.kbbbdk.',
        '..kkkk..',
      ])
    }
    if (kind === 2) {
      for (let j = 0; j < 9; j++) {
        face(nut, j, -23 - j, 5)
        face(lip, j + 1, -23 - j, 2)
      }
      for (let j = -21; j <= -8; j += 4) p('#dfbc87', left + 1, y + j, 7, 2)
    }
    if (kind === 3) {
      for (const u of [2, 5]) p('#d5a46a', left + u, y - 23, 1, 20)
      stamp(p, gold, left + 1, y - 28, ['ybbwwbby', 'byyyyyyb', '.kybbyk.', '..dwwd..', '...bb...'])
    }
    if (kind === 4) {
      for (let j = -26; j < -6; j += 6) p(nut, left + 1, y + j, 7)
      face(nut, 6, -31, 10, 2)
      stamp(p, lights, left + (sign > 0 ? 9 : -8), y - 29, [
        '...kk...',
        '..byyb..',
        '.drrrrd.',
        'raayaaar',
        'raayaaar',
        'raayaaar',
        '.drrrrd.',
        '..byyb..',
        '...rr...',
        '...yy...',
      ])
    }
    if (kind === 5) {
      p(nut, left + 2, y - 29, 5, 24)
      for (let j = -27; j < -5; j += 3) p(ink(j), left + 3, y + j, 3, 2)
      function ink(v: number) {
        return v < -20 ? '#9aecd2' : v > -13 ? '#e5a253' : '#879398'
      }
    }
    for (const v of [high, y - 3, y + 2]) {
      p(nut, left - 1, v, 12, 4)
      p(trim, left, v + 1, 10, 2)
      p(lip, left + 1, v + 1, 8)
      if (kind === 2 || kind === 5) for (const i of [1, 7]) stamp(p, gold, left + i, v + 1, ['wb', 'dk'])
    }
    if (kind === 0) {
      p(nut, left + 2, y - 26, 6, 24)
      stamp(p, gold, left + 1, y - 25, [
        '...yy...',
        '...ww...',
        '..ywwy..',
        'yywwwwyy',
        '..ywwy..',
        '...ww...',
        '...yy...',
        '...bb...',
        '...yy...',
      ])
      p('#ebb973', left + 4, y - 15, 1, 10)
    }
    if (main) {
      p(nut, left - 2, high - 2, 14, 3)
      p(lip, left - 1, high - 2, 12)
      if (kind === 0 || kind === 3)
        stamp(p, gold, left + 1, high - 7, [
          '...bb...',
          '..bywb..',
          '..bywb..',
          '...bb...',
          '.byyyyb.',
          'dddddddd',
        ])
    }
  }
}
