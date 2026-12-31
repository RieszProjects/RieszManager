import { mug, type Brush, type Painter } from './furniturePixels'

function longTable({ box, sprite }: Brush) {
  box('d', 10, 23, 68, 5)
  box('b', 12, 26, 64)
  for (const x of [8, 73]) {
    sprite(x, 24, [
      'mbbbbbd',
      'mHhoobd',
      'myyyaam',
      '.mhobd.',
      '.mhobd.',
      '.mhobd.',
      '.mhobd.',
      '.mhobd.',
      '.mbbmd.',
      'mYyyaam',
      'mhobbbd',
      'mmbbmmd',
    ])
  }
  // 逐行收进桌沿，两层轮廓之间露出三像素厚的木板。
  const rim = [9, 5, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 5, 9]
  const layers = ['d', 'b', 'o', 'm'] as const
  for (const [layer, color] of layers.entries()) {
    rim.forEach((dx, y) => box(color, dx, 3 + y - layer, 88 - 2 * dx))
  }
  rim.forEach((dx, y) => {
    if (!y || y === rim.length - 1) return
    const inset = Math.max(dx + 1, rim[y - 1], rim[y + 1])
    box(y === 1 || y === 22 ? 'H' : y === 12 ? 'o' : 'h', inset, y, 88 - 2 * inset)
  })
  for (const [x, y, w] of [
    [6, 4, 7],
    [3, 16, 9],
    [73, 19, 9],
    [61, 14, 7],
    [28, 13, 5],
    [74, 4, 6],
    [13, 10, 9],
    [54, 3, 6],
    [75, 10, 9],
  ]) {
    box('H', x, y, w)
    box('o', x + 2, y + 1, w - 3)
  }
}

function notes({ sprite }: Brush, x: number, y: number, blue: boolean) {
  sprite(
    x,
    y,
    [
      '.rWWWWWWWWp.',
      '.rPssssPPPt~',
      'urPPPPPPPPt~',
      'uWPsPPsssPt~',
      'uWPPPPPPPpt~',
      'uppppppptt~~',
      'uuuuuuuuuu~~',
    ],
    blue ? { r: 'c', u: 'C' } : undefined,
  )
}

export const conference: Painter = (pen, variant, _time, active) => {
  const { box, sprite } = pen
  longTable(pen)
  box('k', 35, 1, 18, 22)
  box('j', 36, 1, 16, 22)
  for (const x of [37, 50]) box('l', x, 1, 1, 22)
  box('f', 36, 21, 16)
  for (const x of [16, 60]) {
    const left = x === 16
    notes(pen, x, 3, left)
    notes(pen, x + (left ? 4 : -4), 16, !left)
    mug(pen, left ? 9 : 74, 6, variant % 2 === 1)
    mug(pen, left ? 12 : 70, 17, variant % 2 === 0)
  }
  // 铜麦克风的灯只在会议期间点亮。
  sprite(36, 2, [
    '...AAA...',
    '..aYYya..',
    '..aAaaa..',
    '..aYyya..',
    'A.aAaaa.A',
    'y.ayyaa.a',
    'a..AAA..A',
    '.ayyyyaa.',
    '..AAAAA..',
    '...ayA...',
    '...ayA...',
    '.mYyyyya.',
    'mabbbbbam',
    '.mmmmmmm~',
  ])
  box(active ? 'r' : 'k', 39, 14, 3)
  if (active) box('Y', 40, 14)
  sprite(42, 9, [
    '........iCC',
    '......IWicC',
    '.....IWiic.',
    '....IWicC..',
    '....Iicc...',
    '...Icc.....',
    '...C.......',
    '..a........',
    '.aYYa......',
    '.nssn......',
    'NsnnnN.....',
    'NNNNNN~....',
  ])
}

function chart({ box, sprite }: Brush, time: number, active: boolean) {
  for (let y = 14; y <= 29; y += 5) box('v', 9, y, 38)
  box('t', 8, 12, 1, 18)
  box('t', 8, 30, 39)
  // 各数据点缓慢上下移动，按列插值保持折线连续。
  const heights = [26, 21, 23, 16, 19, 12].map((y, i) =>
    active ? y + Math.round(2 * Math.sin(time * 2.4 - i)) : y,
  )
  for (let i = 0; i < heights.length; i++) {
    const x = 10 + 7 * i
    const y = heights[i]
    box(active ? 'i' : 'p', x - 1, y, 3, 30 - y)
    if (i) {
      for (let dx = 1; dx < 7; dx++) {
        box(active ? 'j' : 'g', x - dx, y + Math.round(((heights[i - 1] - y) * dx) / 7), 1, 2)
      }
    }
    sprite(x - 1, y - 1, ['.j.', 'jLj', '.j.'], i === 5 ? { j: 'r', L: 'Y' } : undefined)
  }
  sprite(51, 12, ['.ggg.', 'gLLLg', '.ggg.', '.....', 'ggggggggg', '.........', 'llllll'])
  sprite(51, 22, ['.rrr.', 'rYYYr', '.rrr.', '.....', 'rrrrrrrrr', '.........', 'RRRRRR'])
}

export const presentation: Painter = (pen, _v, time, active) => {
  const { box, sprite } = pen
  for (const x of [8, 54]) {
    box('d', x, 36, 6, 11)
    box('o', x + 1, 40, 3, 6)
    box('H', x + 1, 40, 1, 6)
    sprite(x - 2, 45, ['.myyyyyam.', 'mHhooooobd', 'mmbbbbbmmd'])
  }
  box('d', 2, 2, 64, 36)
  box('o', 3, 3, 61, 33)
  box('m', 4, 3, 60, 33)
  box('p', 5, 4, 58, 31)
  box(active ? 'W' : 'P', 6, 6, 57, 28)
  box('f', 8, 8, 15, 2)
  box('l', 25, 8, 6, 2)
  chart(pen, time, active)
  for (const y of [0, 35]) {
    box('m', 1, y, 66, 5)
    box('h', 1, y + 1, 65, 2)
    box('H', 3, y + 1, 59)
    box('b', 2, y + 3, 64)
    for (const x of [0, 62]) sprite(x, y, ['.AAAA.', 'aYYyaA', 'aYyyaA', 'AyaaAA', '.AAAA.'])
  }
  sprite(30, 37, ['mYyyyyyam', '.AAAAAAA.', '....a....', '...aYa...', '....A....'])
}
