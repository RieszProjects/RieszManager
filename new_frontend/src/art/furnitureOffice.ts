import { arrangements, pens, succulent, photo } from './furnitureDesktop'
import { drawer, mug, oak, stained, type Brush, type Painter } from './furniturePixels'

type Screen = 'code' | 'wave' | 'chart'

const wave = [0, 1, 2, 1, 0, 0, -1, -1, 0, 0, 0]
const screens: Screen[] = ['code', 'wave', 'chart']

function animationFrame(time: number, v: number, mode: Screen) {
  const count = mode === 'wave' ? wave.length : mode === 'chart' ? 5 : 3
  return Math.floor(time * (2 + (v % 3) * 0.4) + v) % count
}

function monitor(
  { box, sprite }: Brush,
  x: number,
  y: number,
  w: number,
  frame: number,
  on: boolean,
  mode: Screen,
) {
  box('~', x + 2, y + 11, w + 1, 2)
  box('N', x + 1, y, w - 2, 12)
  box('N', x, y + 1, w, 10)
  box('S', x + 1, y, w - 2)
  box('I', x + 2, y, 4)
  box('s', x, y + 1, 1, 9)
  box('n', x + 1, y + 1, w - 2, 10)
  box('N', x + 2, y + 2, w - 4, 8)
  box('S', x + 2, y + 10, 3)
  box('s', x + w - 6, y + 10, 2)
  box(on ? 'L' : 'y', x + w - 3, y + 10)
  if (!on) {
    sprite(x + 2, y + 2, ['nnnn..', 'nnn..n', 'nn..n.', 'n..n..', '..n...'])
    return
  }
  box(mode === 'wave' ? 'j' : 'C', x + 2, y + 2, w - 4, 8)
  box(mode === 'wave' ? 'l' : 'i', x + 2, y + 2, w - 4)
  box('W', x + 2, y + 2, 2)
  if (mode === 'wave') {
    for (let i = 0; i < w - 6; i++) {
      const y1 = wave[(i + frame) % wave.length]
      box('L', x + 3 + i, y + 5 + y1)
    }
    box('Y', x + 3 + (frame % (w - 6)), y + 8)
    return
  }
  if (mode === 'chart') {
    for (let i = 0; i < w - 7; i += 2) {
      const h = 2 + ((i * 2 + frame) % 5)
      box(i % 4 ? 'i' : 'Y', x + 4 + i, y + 9 - h, 1, h)
    }
    return
  }
  box('c', x + 2, y + 3, 2, 7)
  for (let i = 0; i < 3; i++) {
    const n = (frame + i) % 3
    const line = y + 4 + 2 * i
    box(n === 0 ? 'Y' : 'I', x + 5 + n, line, 3)
    box(n === 1 ? 'L' : 'i', x + 9 + n, line, n === 2 ? 1 : 3)
  }
  if (frame % 3 !== 1) box('W', x + w - 4, y + 8)
}

function legs({ box, sprite }: Brush, x: number, y: number) {
  box('d', x, y, 5, 10)
  box('m', x + 1, y + 1, 3, 8)
  sprite(x, y + 2, ['boobd', 'mhobd', '.obm.', '.hbm.', '.obm.', 'mbbmd', 'myamd', 'mmbmd'])
}

function keys({ box, sprite }: Brush, x: number, y: number, w: number) {
  box('~', x + 1, y + 1, w + 1, 4)
  box('n', x, y, w, 4)
  box('p', x, y, w, 3)
  for (let k = 0; k < w - 1; k += 2) {
    box('W', x + k, y)
    box('W', x + k + 1, y + 1)
  }
  box('W', x + 3, y + 2, w - 6)
  sprite(x + w + 2, y, ['.p.', 'WSn', 'PSn~', '.n~~'])
}

function laptop(pen: Brush, x: number, depth: number, frame: number, on: boolean, mode: Screen) {
  monitor(pen, x, 0, 16, frame, on, mode)
  const { box } = pen
  box('S', x, 11, 16, depth)
  box('N', x, 11 + depth, 16)
  for (let i = x + 1; i < x + 15; i += 2) {
    box('n', i, 11)
    box('n', i + 1, 12)
  }
  if (depth > 4) box('n', x + 4, 13, 8)
  box('s', x + 6, 9 + depth, 4, 2)
}

export const desk: Painter = (pen, v, time, on) => {
  const style = v % arrangements.length
  const { box, sprite } = pen
  const left = style % 2 === 1
  const drawers = left ? 2 : 33
  box('d', 3, 18, 42, 8)
  box('m', 6, 22, 37, 3)
  box('b', left ? 16 : 9, 24, 23)
  legs(pen, left ? 41 : 2, 22)
  box('d', drawers, 20, 13, 12)
  drawer(pen, drawers + 1, 21, 11, 5)
  drawer(pen, drawers + 1, 26, 11, 5)
  oak(pen, 48, 8, 10)
  const setup = arrangements[style]
  setup.decorate(pen, v, time, on)
  const mode = screens[style % screens.length]
  const frame = animationFrame(time, v, mode)
  if (setup.display === 'laptop') {
    laptop(pen, 16, 6, frame, on, mode)
    return
  }
  const width = setup.display
  const display = setup.cream ? stained(pen, { S: 'P', s: 't', n: 'e' }) : pen
  sprite(18, 11, ['....snN...', '...snnN...', '.SSsssssn.', 'nnnnnnnnnN'])
  monitor(display, 24 - width / 2, 0, width, frame, on, mode)
  keys(pen, 17, 14, 14)
}

export const bench: Painter = (pen, v, time, on) => {
  const { box, sprite } = pen
  box('m', 3, 16, 30, 5)
  box('b', 6, 19, 23)
  legs(pen, 2, 18)
  legs(pen, 29, 18)
  oak(pen, 36, 6, 9)
  if (v % 3 === 0) pens(pen, 2, 4)
  else if (v % 3 === 1) succulent(pen, 1, 2)
  else photo(pen, 0, 4)
  const mode = screens[v % screens.length]
  laptop(pen, 10, 4, animationFrame(time, v, mode), on, mode)
  sprite(2, 11, ['mhhhho.', 'mryRrr~', 'mrRrru~', 'mPpppt~'])
  mug(pen, 27, 8, v % 2 === 1)
}

export const chair: Painter = ({ sprite }, v, _time, on) => {
  if (!on)
    sprite(0, 0, [
      '....nnnnnnnnnn....',
      '...sSSSSSSSSssn...',
      '..nSssssssssssnN..',
      '.mnssssssssssnnNm.',
      'dbmnssssssssnnNmbd',
      'mmNNnnnnnnnnNNNNmm',
      'mm....nNNNNn....mm',
      'mbm............mbm',
      '.mm............mm.',
      '.......snN........',
      '.......snN........',
      '.......snN........',
      '.......snN........',
      '.......snN........',
      '.......snN........',
      '.....nnssnnnn.....',
      '..nssnsnnnnnnsnn..',
      '.nnNN..snN...NNNn.',
      '.ND....nnN.....DN.',
      '.......NDD........',
    ])
  sprite(
    1,
    5,
    [
      '...mmmmmmmmmm...',
      '.mbhHHhhhhhobbm.',
      'mhhooooooooobbbm',
      'mhoGGGGGGGGGGobd',
      'bhgLLLLlllllgGbd',
      'boglllllllgggGmd',
      'mogllllllggggGmd',
      'mbGggggggggGGGmd',
      '.mbGGGGGGGGGFmd.',
      '..mohhooooobbm..',
      '...mmmmmmmdmd...',
      '......dmmD......',
    ],
    v % 3 === 1
      ? { L: 'S', l: 's', g: 'n', G: 'N', F: 'D' }
      : v % 3 === 2
        ? { L: 'h', l: 'R', g: 'r', G: 'u', F: 'U' }
        : undefined,
  )
}
