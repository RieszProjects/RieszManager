import { type Brush, type Painter } from './furniturePixels'

function plinth({ box, sprite }: Brush, width: number) {
  box('d', 1, 33, width - 2, 8)
  box('o', 2, 34, width - 4, 5)
  box('H', 2, 34, width - 4)
  box('b', 2, 38, width - 4)
  for (const x of [3, width - 9]) {
    sprite(x, 35, ['mhhobd', 'mYyyam', 'mhoobd', 'mhoobd', 'mayaam', 'mmbbmd', 'mmmmmd'])
  }
}

function cakes({ sprite }: Brush, variant: number) {
  // 上层的鲜奶油蛋糕和抹茶切块共用瓷盘的亮边。
  sprite(6, 6, [
    '.....g...g......',
    '....Rru.Rru.....',
    '...WRrWWRrWP....',
    '..WWWWWWWWWPp...',
    '.WPPWPWWPPWPPp..',
    '.PhhPhoohhPoot..',
    '.hRRRrrRRRrrrt..',
    '.WPPPPPPPPPppt..',
    '.Hhhhhhhhhooot..',
    '.hhooooooobbbt..',
    'WWPPPPPPPPPPppt.',
    '.ptttttttttttt~.',
  ])
  for (const x of [24, 35]) {
    sprite(
      x,
      9,
      [
        '....lG....',
        '...WgW....',
        '..WWPPp...',
        '.WPPPppt..',
        '.Lllllgt..',
        '.WPPPPpt..',
        '.llggggt..',
        'WPPPPPPpt.',
        '.ttttttt~.',
      ],
      (variant + x) % 2 ? { L: 'H', l: 'b', g: 'm' } : undefined,
    )
  }
  for (const x of [6, 16, 26, 36]) {
    sprite(
      x,
      22,
      [
        '....r....',
        '...Rru...',
        '..WPRW...',
        '.WPPPPp..',
        'WWPRPPWpt',
        'pWPPWPPpt',
        '.ryryryu.',
        '.ryryryu.',
        '..ururu..',
        '..ttttt~~',
      ],
      (variant + x) % 20 < 10 ? { y: 'i', r: 'c', u: 'C', R: 'Y' } : undefined,
    )
  }
}

export const pastry: Painter = (pen, variant) => {
  const { box, sprite } = pen
  plinth(pen, 50)
  // 玻璃背板、搁架和食品从后往前叠放，最后画前窗反光。
  box('n', 1, 3, 48, 30)
  box('C', 2, 2, 46, 30)
  for (const y of [5, 19]) {
    box('c', 3, y, 44, 13)
    box('i', 4, y + 2, 42, 11)
    box('I', 4, y + 10, 42, 3)
    box('W', 3, y + 13, 44)
  }
  cakes(pen, variant)
  for (const x of [1, 45]) {
    box('A', x, 4, 4, 29)
    box('Y', x + 1, 5, 1, 28)
    box('a', x + 2, 5, 1, 28)
    sprite(x - 1, 17, ['aYYYYa', 'Ayyyya', 'AaaaaA'])
  }
  box('m', 3, 0, 44, 5)
  box('h', 2, 1, 46, 3)
  box('H', 2, 1, 46)
  box('m', 0, 3, 50, 3)
  box('y', 1, 3, 48)
  box('a', 1, 4, 48)
  for (const [x, y] of [
    [5, 6],
    [38, 20],
  ]) {
    sprite(x, y, ['....IW.I', '...IW.I.', '..IW.I..', '.IW.I...', 'IW......'])
  }
  box('m', 0, 32, 50, 2)
  box('y', 1, 32, 48)
  box('j', 10, 35, 30, 3)
  sprite(20, 34, ['.aYYYYYYa.', 'aYWWWWWWYa', 'ayWbbbbWya', 'ayWWWWWWya', '.AaaaaaaA.'])
}

function bouquet({ sprite }: Brush, x: number, y: number, red: boolean) {
  sprite(
    x,
    y,
    [
      '.....RR.....',
      '..l.RYYr..g.',
      '.gLg.Rr.glG.',
      '..gg.g.Gg...',
      '.RR.gG.RR.g.',
      'RYYr.gRYYrG.',
      '.rrgLg.rrg..',
      'gLg.GggG....',
      '.gGGggGgGg..',
      '...PPPPpp...',
      '..iIiiiccC..',
      '...IiccCC...',
      '...iiccCC...',
      '...cccccC...',
      '....CCCC....',
    ],
    red ? undefined : { R: 'W', r: 'p' },
  )
}

function crate({ sprite, box }: Brush, x: number, y: number, citrus: boolean) {
  for (const [dx, dy] of [
    [3, 0],
    [9, 0],
    [0, 4],
    [6, 4],
    [12, 4],
  ]) {
    sprite(
      x + dx,
      y + dy,
      ['...gG.', '..mL..', '.RRrr.', 'rWRrru', 'rRrrru', 'urrruu', '.uuuu.'],
      citrus ? { R: 'Y', r: 'y', u: 'a' } : undefined,
    )
  }
  box('m', x, y + 9, 18, 5)
  box('h', x + 1, y + 9, 16)
  box('o', x + 1, y + 10, 16, 3)
  for (const dx of [1, 14]) sprite(x + dx, y + 9, ['Hhb', 'Hmb', 'hob', 'hmb'])
  sprite(x + 6, y + 9, ['WPPPPp', 'WAAApt', 'Pppppt'])
}

export const produce: Painter = (pen, variant) => {
  const { box, sprite } = pen
  plinth(pen, 44)
  box('m', 2, 8, 40, 26)
  for (const x of [1, 39]) {
    box('d', x, 6, 4, 28)
    box('h', x + 1, 6, 1, 28)
    box('b', x + 2, 6, 1, 28)
    sprite(x, 4, ['.aa.', 'aYYa', 'ayah', 'AaaA'])
  }
  bouquet(pen, 3, 1, true)
  bouquet(pen, 14, 0, false)
  for (const x of [26, 33]) {
    sprite(
      x,
      5,
      [
        '.ggggg.',
        '.WWPPp.',
        'glllllG',
        'gLlglgG',
        'gWPPppG',
        'gWggppG',
        'gWPPppG',
        'gllllgG',
        'gllgggG',
        'GGGGGGG',
      ],
      x === 26 ? undefined : { L: 'Y', l: 'R', g: 'r', G: 'u' },
    )
  }
  crate(pen, 4, 18, variant % 2 === 1)
  crate(pen, 22, 18, variant % 2 === 0)
  for (const y of [15, 32]) {
    box('m', 0, y, 44, 4)
    box('H', 1, y, 42)
    box('o', 1, y + 1, 42)
    box('b', 1, y + 2, 42)
    for (const x of [2, 40]) box('Y', x, y + 1, 2)
  }
}
