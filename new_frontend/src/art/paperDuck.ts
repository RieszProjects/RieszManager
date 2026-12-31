import { stamp, type Plot } from './gardenPixels'

type DuckPose = 'sheet' | 'fold' | 'fly' | 'walk' | 'rest' | 'boat'

const paper = {
  k: '#45352e',
  w: '#ffffff',
  p: '#edf4fa',
  s: '#cce0f0',
  d: '#96b3ca',
  o: '#f4993d',
  b: '#cc6a26',
}

const sheets = [
  [
    '..kkkkkkkkk..',
    '.kwwwwwwwmmk.',
    '.kwwppwwwwmk.',
    'kwwwwwwwwwwk.',
    'kwwpppwwwwpk.',
    'kwwwwwwwwspk.',
    'kwwwppwwsdwk.',
    '.kwwwwwwddk..',
    '..ksssssdk...',
    '...kkkkkk....',
  ],
  [
    '...kkkkkkkkk.',
    '..kwwwwwwmmk.',
    '.kwwwppwwwmk.',
    '.kwwwwwwwwwk.',
    'kwwwpppwwwwk.',
    'kwwwwwwwwspk.',
    'kwwppwwwsdwk.',
    'kwwwwwwsddk..',
    '.kssssssdk...',
    '..kkkkkkk....',
  ],
]

const folds = [
  [
    '......kkk......',
    '.....kwmmk.....',
    '....kwwwmdk....',
    '...kwwwwdsk....',
    '..kwwwwpdssk...',
    '.kwwwwpddsssk..',
    'kwwwwpdddssssk.',
    '.ksssddsssssk..',
    '..kssssssssk...',
    '...kssssssk....',
    '....kkkkkk.....',
  ],
  [
    '..kk.......kk..',
    '.kmmk.....kwwk.',
    '.kwmkk...kwwwk.',
    '..kwwdk.kdwwwk.',
    '..kwwwdkdwwwsk.',
    '...kwwdddwwsk..',
    '...kwsdddsssk..',
    '....kssssssk...',
    '....ksssssk....',
    '.....ksssk.....',
    '......kkk......',
  ],
  [
    '.........kkk...',
    '.kk.....kwwwk..',
    'kmmk...kwwpwkk.',
    'kwmwk..kwswwwoo',
    '.kwwwkkdwsswwbb',
    '.kwpwwdwwwwskk.',
    '..kwsdwwwsswk..',
    '..kssddsssswk..',
    '...ksssssswk...',
    '....ksssssk....',
    '.....kkkkk.....',
  ],
]

const walkBody = [
  '........kkk....',
  '.......kwwwk...',
  '......kwwkwkk..',
  '.kk...kwwpwwooo',
  'kmmk..kwsdwwbbb',
  'kwmwk.kwsswwwkk',
  '.kwwwkkdwwwwk..',
  '.kwpwwdwwwpwwk.',
  '..kwsdwwwsdwwk.',
  '..kssddssssswk.',
  '...kkkkkkkkkk..',
]

const flyBody = [
  '.........kkk....',
  '........kwwwk...',
  '.kk....kwwkwkk..',
  'kmmk..kwwpwwooo.',
  'kwmwkkwssdwwbbb.',
  '.kwwwwdsssswwkk.',
  '..ksssssssswwk..',
  '...kbbkkkkkkk...',
]

const wings: [number, number, string[]][] = [
  [-5, -13, ['.kk.....', 'kwwk.kk.', 'kwswkssk', '.kwwds..', '..kwwdk.', '...kwsk.', '....kdk.']],
  [-4, -8, ['..kkk..', '.kwwwk.', 'kwwswdk', '.kssddk']],
  [-4, -7, ['..kkkk.', '.kwwwdk', '.kwwsdk', 'kwwsdk.', 'kwssk..', 'kssk...', 'kk.....']],
]

const restBody = [
  '.kk............',
  'kmmk...kkkkk...',
  'kwmwkkdwwwwkk..',
  '.kwwwdwwwpwwwk.',
  '.kwpwwdwwsdwwk.',
  '..kssddssssswk.',
  '...kkkbkkkkbkk.',
]
const restHead = ['..kkk....', '.kwwwk...', 'kwwkkwk..', 'kwspwwoo.', '.kwddwobb', '..dwwkkk.']

// 古典无帆折纸船（23x10）：翘起船首尾，中央上缘凹空供真小鸭骑坐。
const boatRows = [
  '.kk.................kk.',
  'kwwk...............kmmk',
  'kwswkk...........kkwmwk',
  'kwwswskkkkkkkkkkkswswwk',
  '.kwwwdsssssssssssdwwwk.',
  '.kwpwwdwwwwwwwwwdwwpwk.',
  '..kwswsdwwwwwwwdswswk..',
  '..kssswsdwwwwwdswsssk..',
  '...kssssdddddddssssk...',
  '....kkkkkkkkkkkkkkk....',
]

const cyc = (t: number, rate: number, n: number) => ((Math.floor(t * rate) % n) + n) % n

export function paperDuck(
  p: Plot,
  x: number,
  y: number,
  pose: DuckPose,
  right: boolean,
  t: number,
  color: string,
): void {
  const ox = Math.round(x)
  const oy = Math.round(y)
  const ink = { ...paper, m: color }
  const pen: Plot = (c, u, v, w = 1, h = 1) => p(c, ox + (right ? u : 1 - u - w), oy + v, w, h)

  if (pose === 'sheet') return stamp(pen, ink, -6, -10, sheets[cyc(t, 3.5, 2)])
  if (pose === 'fold') return stamp(pen, ink, -7, -11, folds[cyc(t, 5, 3)])
  if (pose === 'boat') return stamp(pen, ink, -11, -10, boatRows)
  if (pose === 'rest') {
    stamp(pen, ink, -7, -7, restBody)
    stamp(pen, ink, -1, -11 + (Math.sin(t * 2.2) < -0.35 ? 1 : 0), restHead)
    return
  }
  if (pose === 'fly') {
    stamp(pen, ink, -7, -10, flyBody)
    const [wx, wy, rows] = wings[[0, 1, 2, 1][cyc(t, 10, 4)]]
    stamp(pen, ink, wx, wy, rows)
    return
  }
  const step = cyc(t, 8, 4)
  const legs: [number, number, string][] = [
    [[-2, -2, 1, 0][step], step === 1 ? -1 : 0, paper.b],
    [[1, 0, -2, -2][step], step === 3 ? -1 : 0, paper.o],
  ]
  for (const [lx, ly, c] of legs) {
    pen(c, lx, -2 + ly)
    pen(c, lx, -1 + ly, 2)
  }
  stamp(pen, ink, -7, -13, walkBody)
}
