import { stamp, type Plot } from './gardenPixels'

const wood = {
  k: '#3B2E2A', d: '#4D311E', s: '#734A2B', m: '#A16F43', b: '#C99763',
  l: '#E4BC80', h: '#F7DC88', t: '#38543A', g: '#5A7D56', a: '#87A878',
}

export function seat(p: Plot) {
  for (const x of [-18, 15]) {
    stamp(p, wood, x, -24, ['.s.', 'lhs', 'hbs', '.gk'])
    p(wood.k, x, -20, 3, 16)
    p(wood.t, x, -20, 2, 15)
    p(wood.g, x, -18, 1, 12)
  }
  for (const y of [-22, -17]) {
    p(wood.d, -20, y, 40, 4)
    p(wood.l, -19, y, 38)
    p(wood.b, -19, y + 1, 38)
    p(wood.m, -19, y + 2, 38)
    p(wood.m, y + 9, y + 1, 6)
    for (const x of [-17, 16]) {
      p(wood.h, x, y + 1)
      p(wood.s, x, y + 2)
    }
  }
  for (let i = 0; i < 3; i++) {
    const y = -12 + i * 2
    p(wood.s, -20, y, 40, 2)
    p(i === 0 ? wood.m : wood.b, -19, y, 38)
    p(i === 0 ? wood.b : wood.l, -15 + i, y, 29)
    p(wood.b, 6 - 2 * i, y, 4)
  }
  p(wood.d, -20, -6, 40, 2)
  p(wood.m, -19, -6, 38)
  for (const x of [-22, 16]) {
    const arm = [
      '..agt.', '.aggtk', 'agttk.', 'gttk..', 'gtkg..', 'gtk.t.',
      '.gtktk', '..ttk.', '..gtk.', '..gtk.', '..gtk.', '.gtk..',
      '.gtk..', 'ttkk..',
    ]
    stamp(p, wood, x, -14, x < 0 ? arm : arm.map(row => [...row].reverse().join('')))
  }
}

export function fence(p: Plot, v: number) {
  for (const y of [-13, -7]) {
    p(wood.s, -8, y, 16, 4)
    p(wood.l, -8, y, 16)
    p(wood.b, -8, y + 1, 16)
    p(wood.m, -8, y + 2, 16)
    p(wood.m, v % 4 - 6, y + 1, 3)
    p(wood.s, 3, y + 1, 1, 2)
  }
  stamp(p, wood, -3, -17, [
    '..ll..', '.lhhbs', 'lhhbbs', 'bbbmms', 'lbbbms', 'lbsbms',
    'lbmmms', 'lbbmms', 'lbmbms', 'lbmbms', 'lbbbms', 'lbsbms',
    'bbmmms', 'bbbmms', 'mbmbms', 'mmmmss', 'sssssd',
  ])
}
