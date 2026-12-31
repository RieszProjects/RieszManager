import { stamp, type Plot } from './gardenPixels'

const iron = '#403843',
  timber = '#603b2d',
  brass = '#ba7838',
  gold = '#f0c167',
  ivory = '#fff4bc'
const dark = '#30434d',
  slate = '#506575',
  light = '#839d9f'
const metal = { k: timber, g: gold, b: brass, w: ivory }

// The back of the building is seen both from the floor and from the
// garden behind it. The skyline stays below the next garden path.
export const skylineHeight = 90

function dome(p: Plot) {
  for (let y = -26; y <= 0; y++) {
    const r = Math.round(39 * Math.sqrt(1 - (y * y) / 729))
    p(iron, -r, y, 2 * r + 1)
    p('#54517e', 1 - r, y, 2 * r - 1)
    p('#7674a2', 2 - r, y, r)
    p('#464371', Math.round(0.46 * r), y, Math.ceil(0.5 * r))
    for (const u of [-0.85, -0.39, 0.25, 0.75]) {
      const x = Math.round(r * u)
      p('#393650', x, y, 2)
      p(u < 0 ? '#f1c783' : '#ae8269', x, y)
    }
    if (y === -8 || y === -21) p('#dbb575', -r, y, 2 * r)
  }
  p(timber, -41, -3, 83, 5)
  p(gold, -40, -2, 81, 2)
  p(timber, -9, -28, 19, 3)
  p(gold, -8, -27, 17)
  stamp(p, metal, -4, -38, [
    '....b....',
    '...bgb...',
    '...bwb...',
    '..bgwgb..',
    'bbgwwwgbb',
    '..bgwgb..',
    '...bwb...',
    '...bgb...',
    '....b....',
    '...bgb...',
    '...bgb...',
  ])
  for (const x of [-64, 54]) {
    p(iron, x, -9, 10, 10)
    p('#605d8b', x + 1, -8, 8, 9)
    for (let i = 0; i < 6; i++) p(i % 2 ? brass : gold, x + i, -10 - i, 11 - 2 * i)
    p(ivory, x + 5, -17, 1, 4)
  }
}

function glass(p: Plot) {
  for (const x of [-64, 0, 64]) {
    for (let j = 0; j < 20; j++) {
      const r = j + 12
      p('#245952', x - r - 1, j - 20, 2 * r + 3)
      p(j === 1 ? '#bde8c8' : '#81c1ad', x - r + 1, j - 20, r + 2)
      p('#5e9c92', x + 2, j - 20, r - 2)
      for (const f of [-0.66, -0.3, 0, 0.38, 0.76]) {
        const u = x + Math.round(r * f)
        p('#33615d', u, j - 20, 2)
        p(f < 0 ? '#f5edb9' : '#a4caba', u, j - 20)
        if (j < 8 && f < 0) p('#daead0', u + 2, j - 20, 2)
      }
      if (j === 10) p('#416961', x - r - 1, j - 20, 2 * r + 3)
    }
    p('#315545', x - 14, -23, 29, 4)
    p('#f4d286', x - 13, -22, 27)
    p(brass, x - 1, -28, 3, 5)
    p(ivory, x, -27, 1, 4)
  }
  for (const x of [-106, 102]) {
    p(timber, x, -30, 7, 31)
    p('#ac6e47', x + 1, -29, 5, 30)
    p('#f8c381', x + 1, -29, 2, 30)
    for (const v of [-30, -25, -8]) {
      p(timber, x - 2, v, 11, 4)
      p(gold, x - 1, v + 1, 9)
    }
  }
}

function truss(p: Plot) {
  for (const x of [-122, -60, 0, 60, 122]) {
    p(timber, x - 2, -21, 6, 22)
    p('#be7443', x - 1, -20, 4, 21)
    p('#ffc880', x - 1, -20, 1, 19)
  }
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 30; j++) {
      const x = -120 + i * 30 + j
      const y = -Math.round((i % 2 ? j : 30 - j) * 0.54)
      p(timber, x, y - 1, 1, 6)
      p('#e49c4a', x, y, 1, 3)
    }
  p(timber, -132, -18, 266, 6)
  p('#d68d46', -131, -17, 264, 4)
  p('#f5c178', -131, -17, 264)
  for (let x = -120; x <= 120; x += 30) stamp(p, metal, x - 2, -18, ['kkkkk', 'bgggb', 'bgwgb', 'bbbbb', 'kkkkk'])
  p(timber, -61, -37, 2, 17)
  for (let i = 0; i < 18; i++) {
    const y = -36 + Math.round(Math.sin(i * 0.35))
    p(i < 5 ? '#c14832' : '#b4412f', -59 + i, y, 1, 9 - Math.floor(i * 0.3))
    p('#f7b051', -59 + i, y)
  }
}

function gable(p: Plot) {
  for (let i = -50; i <= 50; i++) {
    const h = 28 - Math.floor(0.53 * Math.abs(i))
    p(timber, i, -h, 1, h)
    p('#9f4d3f', i, 2 - h, 1, h - 1)
    if (i % 6 === 0) p('#713532', i, 3 - h, 1, h - 1)
    p(brass, i, -h + 1)
    p(gold, i, -h + 2)
  }
  for (let y = -10; y <= 10; y++) {
    const w = Math.round(Math.sqrt(110 - y * y))
    p(timber, -w, y - 11, 2 * w + 1)
    if (w > 3) p(gold, 1 - w, y - 11, 2 * w - 1)
    if (w > 5) p('#fff1c7', 2 - w, y - 11, 2 * w - 3)
  }
  for (const s of [-1, 1])
    for (let j = 0; j <= 4; j++) p(timber, s * j, -11 - (s < 0 ? j : Math.round(j * 0.5)), 2, 2)
  for (const x of [-76, 76]) {
    p(timber, x - 8, -14, 17, 16)
    p('#955343', x - 7, -13, 15, 14)
    for (let j = 0; j < 7; j++) p(j === 6 ? gold : timber, x - j * 2, j - 20, 4 * j + 2)
    p('#ffd97f', x - 3, -11, 7, 8)
    p(timber, x, -11, 1, 8)
    p(timber, x - 3, -8, 7)
  }
}

function pavilion(p: Plot) {
  for (let x = -136; x <= 136; x++) {
    const h = Math.round(10 + 14 * (Math.abs(x) / 136) ** 8)
    p(dark, x, -h, 1, h + 2)
    p(slate, x, 1 - h, 1, 9)
    p(light, x, 1 - h)
    p(dark, x, 6 - h)
    if (x % 5 === 0) p('#9caba6', x, 3 - h, 1, 6)
  }
  for (const x of [-134, 134])
    stamp(p, metal, x - 3, -28, ['..kkk..', '.kgwgk.', 'kgwggbk', 'kggbbbk', '.kbbbk.', '..kkk..'])
  for (const x of [-114, 114]) {
    p(timber, x, -9, 1, 17)
    stamp(p, { ...metal, r: '#b84431', o: '#e47639' }, x - 5, 4, [
      '...kkkkk...',
      '..kgggggk..',
      '.krrrrrrrk.',
      'krooogooork',
      'krogoogoork',
      'krogoogoork',
      'krogoogoork',
      'krooogooork',
      '.krrrrrrrk.',
      '..kgggggk..',
      '...kkkkk...',
      '.....g.....',
      '....rrr....',
      '....r.r....',
    ])
  }
}

function sawtooth(p: Plot) {
  for (let x = -117; x < 110; x += 46) {
    for (let u = 0; u < 46; u++) {
      const h = 6 + Math.round(0.34 * u)
      p(iron, x + u, -h, 1, h + 1)
      p('#97624b', x + u, 1 - h, 1, h - 1)
      if (u > 15 && u < 44 && u % 7 !== 0) p(u % 7 === 1 ? '#d2e4de' : '#8aa9b0', x + u, 4 - h, 1, h - 6)
      p('#db9c5c', x + u, 1 - h)
      if (u === 45) p(iron, x + u, -h, 1, h)
    }
  }
  for (const [x, h] of [
    [-109, 35],
    [-91, 29],
  ]) {
    p(iron, x, -h, 11, h)
    p('#9b5239', x + 1, 1 - h, 9, h - 1)
    p('#d5814c', x + 2, 1 - h, 3, h - 1)
    for (const y of [-h, 6 - h, -7]) {
      p(iron, x - 1, y, 13, 4)
      p('#bdab8b', x, y + 1, 11)
    }
  }
}

const profiles = [dome, glass, truss, gable, pavilion, sawtooth]
export function skyline(p: Plot, x: number, y: number, kind: number) {
  const profile = profiles[kind]
  if (!profile) return
  profile((color, u, v, w, h) => p(color, x + u, y - 49 + v, w, h))
}
