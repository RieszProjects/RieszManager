import { samples } from './archiveShelf'
import { globe, photo, succulent } from './furnitureDesktop'
import { drawer, oak, stained, workshopWood, type Brush, type Painter } from './furniturePixels'

function spines({ sprite }: Brush, x: number, base: number, blue = false) {
  sprite(
    x,
    base - 10,
    [
      '....GG..............',
      '.uu.glG...NN........',
      '.Rrulgg..snnN.......',
      '.YyuYYg..SSsnYhhb...',
      '.Rruglg..snnNhobm...',
      '.Rruglg..snnN.hobm..',
      '.RruGLg..snnN.hobm..',
      '.YyuYYg..SSsn..YYam.',
      '.Rruglg..snnN..hobm.',
      '.urugGG..nnNN...obmm',
    ],
    blue ? { r: 'C', u: 'N', R: 'c', s: 'R', n: 'r', N: 'u' } : undefined,
  )
}

function volumes({ sprite }: Brush, x: number, base: number) {
  sprite(x, base - 8, [
    '....bbbbbbbb...',
    '...hPPPPPPPpb..',
    '...mbbbbbbbbm..',
    '.glllllllllg...',
    '.gWPPPPppttG...',
    '.GGGGGGGGGGG...',
    '..uRRRRRRRRRu..',
    '..rPppppppptr..',
  ])
}

function files({ sprite }: Brush, x: number, base: number, count: number) {
  for (let i = 0; i < count; i++) {
    sprite(
      x + 4 * i,
      base - 10,
      ['.ss.', 'sSnN', 'sSnN', 'sWpN', 'sWpN', 'sWpN', 'sSnN', 'sNnN', 'sSnN', 'nnNN'],
      i === 2 ? { s: 'R', S: 'R', n: 'r', N: 'u' } : undefined,
    )
  }
}

function bin({ sprite }: Brush, x: number, base: number) {
  sprite(x, base - 9, [
    '..ppppp..',
    '.PPpppvt.',
    'htttttttm',
    'Hhhhhhhob',
    'ommmmmmob',
    'opPpptmob',
    'obbbbbbob',
    'ooooooobb',
    'bbbbbbbmm',
  ])
}

function upperShelf(pen: Brush, style: number) {
  if (style === 0) {
    spines(pen, 6, 18)
    volumes(pen, 27, 18)
  } else if (style === 1) {
    globe(pen, 8, 8)
    spines(pen, 21, 18, true)
  } else if (style === 2) {
    bin(pen, 7, 18)
    files(pen, 17, 18, 3)
    succulent(pen, 31, 9)
  } else if (style === 3) {
    volumes(pen, 6, 18)
    photo(pen, 21, 11)
    files(pen, 33, 18, 2)
  } else {
    files(pen, 7, 18, 4)
    bin(pen, 24, 18)
    bin(pen, 33, 18)
  }
}

function lowerShelf(pen: Brush, style: number) {
  if (style === 0) {
    files(pen, 7, 31, 4)
    bin(pen, 24, 31)
    bin(pen, 33, 31)
  } else if (style === 1) {
    volumes(pen, 6, 31)
    files(pen, 22, 31, 5)
  } else if (style === 2) {
    spines(pen, 6, 31, true)
    volumes(pen, 27, 31)
  } else if (style === 3) {
    bin(pen, 7, 31)
    spines(pen, 19, 31)
  } else {
    succulent(pen, 8, 22)
    spines(pen, 20, 31)
  }
}

export const bookcase: Painter = (pen, v, _t, _active, trade) => {
  const style = v % 5
  const wood =
    trade !== undefined
      ? workshopWood(pen, trade)
      : style % 2
        ? stained(pen, { H: 'h', h: 'o', o: 'b', b: 'm', m: 'd', d: 'D' })
        : pen
  const { box, sprite } = wood
  box('d', 2, 5, 44, 39)
  for (const x of [2, 42]) {
    box('m', x, 5, 4, 41)
    box('o', x, 8, 3, 34)
    box('h', x, 9, 1, 31)
    box('b', x + 2, 11, 1, 25)
    for (const y of [7, 39]) sprite(x - 1, y, ['bohhob', 'mobbmm', '.bbbm.'])
  }
  oak(wood, 48, 0, 4)
  box('h', 18, 2, 10)
  box('H', 30, 2, 5)
  for (const y of [18, 31]) {
    box('m', 6, y - 9, 36, 9)
    box('H', 6, y, 36)
    box('b', 6, y + 1, 36)
    box('d', 6, y + 2, 36)
  }

  if (style === 1 || style === 3) {
    sprite(4, 6, ['mhhhob', 'mobbm', 'mbbm', 'mbm'])
    sprite(38, 6, ['bohhhm', '.mbbom', '..mbbm', '...mbm'])
    sprite(19, 2, ['.aYYYYYYa.', 'ayPPPPPPya', '.AaaaaaaA.'])
  }
  if (trade !== undefined && style % 2 === 0) samples(pen, trade, v)
  else upperShelf(pen, style)
  lowerShelf(pen, style)
  const width = style % 2 ? 18 : 12
  for (let x = 6; x < 42; x += width) {
    drawer(wood, x, 34, width, 7)
    box('b', x + 2, 39, width - 5)
  }
  box('m', 1, 41, 46, 3)
  box('o', 1, 41, 46)
  box('b', 2, 42, 43)
}

export const board: Painter = ({ box, sprite }) => {
  for (const x of [3, 35]) {
    box('m', x, 3, 4, 35)
    box('o', x, 31, 2, 6)
    box('b', x, 31, 2, 2)
  }
  box('b', 6, 34, 29)
  box('m', 6, 35, 29)
  box('m', 1, 0, 40, 31)
  box('b', 2, 1, 38, 29)
  box('h', 2, 1, 37)
  box('o', 2, 2, 1, 27)
  box('k', 4, 3, 34, 25)
  box('j', 5, 5, 33, 23)
  sprite(6, 6, [
    '..L...LL....L.....',
    '.L.L.L..L..L.L....',
    '.L.L.L..L..LLL....',
    '..L...LL...L.L....',
    'fLLLLLLLLLLLLLLf..',
  ])
  for (let i = 0; i < 3; i++) {
    const y = 14 + i * 4
    sprite(7, y, ['LLL', 'L.L', 'LLL'])
    box('p', 12, y + 1, 7 + i * 2)
    if (i < 2) sprite(8, y - 1, ['...Y', 'Y.Y.', '.Y..'])
  }
  sprite(24, 5, [
    '..u.....a...',
    'PPrrppp.yy..',
    'WPPPPPt~hhho',
    'WcccPPt~aaao',
    'WPPPPPt~hhho',
    'WssssPt~oobb',
    'WssPPpt~~~~~',
    'Pppppp~~....',
    '.~~~~~~.....',
    '.....r......',
    '..LLLRrllg..',
    '..Lllllllg~.',
    '..LGGGlllg~.',
    '..Lllllllg~.',
    '..LGGGGllg~.',
    '..Llllllg~~.',
    '...~~~~~~...',
  ])
  box('H', 0, 28, 42)
  box('b', 0, 29, 42)
  box('m', 0, 30, 42)
  box('W', 7, 27, 4)
  box('Y', 12, 27, 3)
  sprite(28, 25, ['.hhhhho.', 'obbbbbbm', 'nnnnnnnN', '~~~~~~~~'])
}

export const lamp: Painter = ({ sprite, box }) => {
  box('A', 6, 10, 4, 24)
  box('Y', 6, 15, 1, 17)
  box('y', 7, 15, 1, 17)
  sprite(0, 0, [
    '.......ya.......',
    '......aYYA......',
    '....aYYYYYYa....',
    '...YWWPPHHHya...',
    '...YWWPPHHHya...',
    '..aWPWPPHHhyya..',
    '..YWPWPPHHyhya..',
    '..YWPWPPHHyhya..',
    '.aWWPPPPHHyhoya.',
    '.YWWPPPPHHyhoya.',
    'aWWPPWPPHHyyhoya',
    'yYYYYYYYYYYYYyya',
    '.AaaaayyyyaaaaA.',
    '...a..aYYA......',
    '...a..yaAA......',
    '...Y.ayYYaA.....',
    '...y..aYaA......',
  ])
  sprite(0, 29, [
    '.....aYYYyA.....',
    '.....AYyaaA.....',
    '......ayaA......',
    '....ayyYyaaA....',
    '..ayYYyaaaaaAA..',
    '.aYyyyaAAAAAaaA.',
    '.yYYYYyyyyyyaaA.',
    '.AayyyyaaaaaAAA.',
    '...AAAAAAAAAA...',
  ])
}

export const clock: Painter = ({ sprite, box }, _v, time) => {
  box('d', 3, 8, 16, 34)
  box('m', 4, 9, 14, 30)
  for (const x of [3, 16]) {
    box('o', x, 19, 2, 18)
    box('h', x, 20, 1, 16)
    box('b', x, 21, 2)
  }
  box('N', 7, 20, 8, 15)
  box('n', 8, 21, 6, 13)
  sprite(8, 21, ['SSs...', 'Ss....', 's...s.', '...s..', '..s...'])
  const swing = Math.round(Math.sin(time * Math.PI) * 2)
  for (let i = 0; i < 9; i++) box('y', 10 + Math.round((i * swing) / 8), 21 + i, 2)
  sprite(8 + swing, 28, ['.ayYa.', 'aYHYya', 'yWYyaa', 'yYyaaA', '.AaaA.'])
  sprite(0, 0, [
    '.........mmmm.........',
    '.......mbhhhobm.......',
    '.....mohhbbbbobmm.....',
    '.ya.mohbmddddmbobm.ya.',
    'aYYaohbdmaYYambbobayYa',
    '.aaohbdayYYYYyadoboaa.',
    'mhhobdayPPttPPyadboobm',
    'mbbbdayPWWbWWPPyadbbbm',
    '.mmdayPWWWWWWbPPyadmm.',
    '..mdyPbWNWWWbWPPtYdm..',
    '..mdyPWWWNWbWPPPPydm..',
    '..mdytWWWyNWWPPPbydm..',
    '..mdyPWWWWWWPPPPtydm..',
    '..mdaPbWWWWPPPPbtydm..',
    '..mmayPWWWPPPPptyamm..',
    '..mmbaypPPbPPptyabmm..',
    '..mobbdayppppyadbbbm..',
    '.mhhhhobbaaaabboooobm.',
    '.mbbbbbbbbbbbbbbbbmmm.',
    '..mmmmmmmmmmmmmmmmmm..',
  ])
  sprite(1, 35, [
    '..ohhhhhhhhhhhhobm..',
    '.mbbbbbbbbbbbbbbmmm.',
    '.ohobmmmmmmmmmmbobm.',
    '.ohobooooooooobbobm.',
    'bohhhhhhhhhhhhoooobm',
    'mbbbbbbbbbbbbbbbbmmm',
    'mmmd............dmmd',
  ])
}
