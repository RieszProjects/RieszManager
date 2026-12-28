import { stained, type Brush, type Tint, type Painter } from './furniturePixels'

const fabrics: Tint[] = [
  {},
  { L: 'H', l: 'R', g: 'r', G: 'u', F: 'U' },
  { L: 'i', l: 'c', g: 'C', G: 'n', F: 'N' },
  { L: 'L', l: 'f', g: 'j', G: 'k', F: 'F' },
  { L: 'P', l: 'p', g: 't', G: 'e', F: 'm' },
  { L: 'S', l: 's', g: 'n', G: 'N', F: 'D' },
]

export const sofa: Painter = (pen, v) => {
  const style = v % fabrics.length
  const fabric = stained(pen, fabrics[style])
  const { box, sprite } = fabric
  for (const x of [4, 45]) sprite(x, 24, ['mbbbm', 'mobbm', 'myyam', '.mmd.'])
  box('F', 2, 9, 50, 16)
  box('G', 3, 3, 48, 22)
  box('G', 5, 1, 44, 2)
  box('g', 6, 0, 42)
  box('l', 5, 1, 43)
  box('g', 4, 2, 45, 20)
  box('G', 5, 20, 44, 3)
  box('g', 6, 22, 42)
  box('G', 5, 23, 44)
  box('m', 4, 25, 46)
  box('b', 6, 24, 42)
  if (style % 3 === 0) {
    for (const x of [6, 20, 34]) {
      sprite(x, 2, [
        '..LLLLLLLLLl..',
        '.Lllllllllllg.',
        'Llllllllllllgg',
        'llglllglllgllG',
        'lgGglgGglgGggG',
        'llllllllllgggG',
        'llllglllglllgG',
        'lglgGglgGglggG',
        'glgglggglggggG',
        'ggggggggggggGG',
        '.GGGGGGGGGGGGF',
        '..FFFFFFFFFFF.',
      ])
    }
  } else if (style % 3 === 1) {
    // 两片包边靠垫
    for (const x of [5, 27]) {
      box('G', x, 2, 22, 12)
      box('l', x + 1, 2, 20, 10)
      box('L', x + 2, 1, 18)
      box('L', x + 1, 3, 1, 6)
      box('g', x + 20, 3, 1, 9)
      box('g', x + 2, 11, 18)
      for (const dx of [6, 14]) sprite(x + dx, 6, ['.g.', 'gGg', '.L.'])
    }
  } else {
    // 木框与竖条软包
    box('m', 3, 1, 48, 3)
    box('h', 4, 1, 46)
    box('o', 4, 2, 46)
    for (let x = 6; x < 48; x += 6) {
      box('G', x, 4, 6, 10)
      box('l', x, 4, 5, 8)
      box('L', x + 1, 3, 4)
      box('g', x + 4, 5, 1, 7)
      box('g', x + 1, 12, 3)
    }
  }
  for (const x of [6, 20, 34]) {
    sprite(x, 14, [
      '.gllllllllllgG',
      'lLLLLLlllllllg',
      'Lllllllllllllg',
      'lllllllllllllg',
      'llllllllllllgg',
      'lglllllllllggG',
      'ggggggggggggGG',
      '.GGGGGGGGGGGF.',
    ])
  }
  if (style % 3 === 2) {
    for (const x of [0, 46]) {
      box('G', x + 1, 12, 6, 13)
      box('g', x + 2, 13, 4, 10)
      box('m', x, 11, 8, 7)
      box('o', x + 1, 11, 6, 5)
      box('h', x + 1, 11, 2, 4)
      box('H', x + 1, 11, 6)
      box('b', x + 1, 16, 6)
      box('o', x + 2, 18, 3, 6)
      box('y', x + 2, 23, 3)
    }
  } else rolledArms(fabric)
  dress(pen, style)
}

function rolledArms({ sprite }: Brush) {
  sprite(0, 10, [
    '...llll..',
    '..LLLllg.',
    '.LLllllgG',
    '.LlllllgG',
    'gLllllggG',
    'lLLLllggG',
    'LllllllgG',
    'lgggggggG',
    'glllllggG',
    'glggggggG',
    'glggggggG',
    'glggggggG',
    'gggggggGG',
    '.GGGGGGGF',
    '..FFFFFF.',
  ])
  sprite(45, 10, [
    '..llll...',
    '.gLLLll..',
    'Gllllllg.',
    'Gllllllg.',
    'Gllllllgg',
    'GlllllggG',
    'GllgggggG',
    'GggggggGG',
    'GgllllggG',
    'GgggggggG',
    'GgggggggG',
    'GgggggggG',
    'GggggggGG',
    'FGGGGGGG.',
    '.FFFFFF..',
  ])
}

function dress({ sprite }: Brush, style: number) {
  if (style === 1 || style === 4) {
    const x = style === 1 ? 5 : 33
    sprite(
      x,
      11,
      [
        '..LLLLlllg..',
        '.LlllllllgG.',
        'LllgllgllgG.',
        'lgglgglgglG.',
        'llgllgllglG.',
        'llLllLllLlG.',
        'llgllgllglG.',
        'llgllgllglG.',
        'llgllgllglG.',
        'lgGggGggGgG.',
        'ggggggggggG.',
        'PppPppPpppt.',
        'ggggggggggG.',
        'g.g.g.g.g.G.',
      ],
      style === 1 ? { L: 'W', l: 'P', g: 'p', G: 't', P: 'r', p: 'R' } : undefined,
    )
  }
  if (style === 2 || style === 5) {
    const x = style === 2 ? 8 : 31
    sprite(
      x,
      11,
      [
        '..mmmmmmmmmm..',
        '.aYYYYYYYYYYa.',
        'ayYyYyyyyyyaya',
        'yhyhyhyyyyyaya',
        'yhyhyhyyyyyaya',
        'ayyyyyyyyyyaAa',
        '.aaaaaaaaaaAA.',
        '..AAAAAAAAAA..',
        '..~~~~~~~~~~~.',
      ],
      style === 5 ? { a: 'r', Y: 'P', y: 'R', h: 'P', A: 'u' } : undefined,
    )
    if (style === 2) return
  }
  if (style !== 5)
    sprite(
      style === 1 || style === 3 ? 37 : 8,
      8,
      [
        'Rr.......',
        'rRRRRRrru',
        'rRrrYrrru',
        'rRrYPYrru',
        'rRYPrPYru',
        '.rRYPYrru',
        '.rRrYrrru',
        '.urrrrrru',
        '.uUuuuuuu',
        '..~~~~~~~',
      ],
      style === 1
        ? { R: 'P', r: 'L', u: 'g', U: 'G', Y: 'g', P: 'F' }
        : style === 4
          ? { R: 'I', r: 'c', u: 'C', U: 'N' }
          : undefined,
    )
  if (style === 3) {
    sprite(18, 15, [
      '...Rrrrrrrrru',
      '..RYyYyYyYyYu',
      '.Rrrrrrrrrru.',
      'Rrrrrrrrrru..',
      'Rrrrrrrrrru..',
      'Rrrrrrrrrru..',
      'ruuuuuuuuuu..',
      'rYYYYYYYYyu..',
      'rrrrrrrrrru..',
      'r.r.r.r.r.u..',
    ])
  }
  if (style === 0 || style === 5)
    sprite(style === 0 ? 40 : 4, 12, [
      '....tPPp..',
      '...pPWWPp.',
      '..pPWPPpPt',
      '.pWPPppPpt',
      'pWPPppPpt.',
      'WPPppPpt..',
      'PPppPpt...',
      'PppPppt...',
      'PppPppt...',
      'obaroba...',
      'PppPppt...',
      'P.p.P.t...',
    ])
}
