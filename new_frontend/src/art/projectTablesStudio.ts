import type { Brush, Tint } from './furniturePixels'

// 画架上的湖景和石膏兔分别搭配笔筒、调色盘。
export function gallery({ sprite }: Brush, x: number, side: number, y: number, plaster: boolean, phase: number) {
  if (plaster) {
    sprite(x + 1, y - 19, [
      '....ee.....ee....',
      '...eWPe...eWPe...',
      '...eWppe.eWPpe...',
      '...eWppe.eWPpe...',
      '....eWpe.ePpe....',
      '....eWWPPPPpe....',
      '...eWWWWPPPPpe...',
      '..eWWWWPPPPPPpe..',
      '..eWWnWPPPPnPpe..',
      '..eWWWPpepPPppe..',
      '...eWPPPPPPppe...',
      '....etpppptte....',
      '...eWWPPPPPppe...',
      '...eWPPeWPPepe...',
      '...epPPepPPete...',
      '..ettttttttttte..',
      '.eWWWWPPPPPPpppe.',
      '.ePPppppppptttte.',
      '.eeeeeeeeeeeeeee~',
    ])
    sprite(side, y - 6, [
      '...pppppp...',
      '.pWrWWYYPp..',
      'pWrrPPYYPpt.',
      'pWPPPtPPccpt',
      'pPggPptPCCpt',
      '.pPPpttpppt~',
      '..ttt~~ttt~~',
    ])
  } else {
    sprite(x, y - 19, [
      '........bm.........',
      '.......moym........',
      '..ePPPPPPPPPPPPPe..',
      '..eWiiiiiiiiiiPPe..',
      '..eWiiIIIiiiYYiPe..',
      '..eWiiiiiiiYYYYPe..',
      '..eWiiicCiiiYYiPe..',
      '..eWiccCCCcicccPe..',
      '..eWgggcccCCCccPe..',
      '..eWlllgiiiiiiiPe..',
      '..eWgggggcIIcccPe..',
      '..eWGgggGGccIccPe..',
      '..eWPPPPPPPPPPPpe..',
      '.mhhhhhhhhhhhoooom.',
      '.mbbbbbbbbbbbbbbbd.',
      '....om..bm...mo....',
      '...bh...md....ob...',
      '...om...~~....mb...',
      '..mm~~~~~~~~~~~mm..',
    ])
    sprite(side + 1, y - 12, [
      '.r...n....',
      '.Rr..s..g.',
      '..p..p.lg.',
      '..s..o.p..',
      '...b.b.s..',
      '...o.b.b..',
      '.cIIIIiic.',
      '.CIiiiicC.',
      '.CiIYyicC.',
      '.CiiiyccC.',
      '.CiiicccC.',
      '..CCCCCC~~',
      '...~~~~~~.',
    ])
  }
  if (phase >= 0) {
    if (!plaster) {
      const marks = ['.r.r.', 'rrrRr', 'rYRrr', 'rr.Rr']
      sprite(x + 4, y - 12, marks.slice(0, 1 + Math.floor((phase * 2) / 3)))
    }
    sprite(side + 3 + (phase % 3), y - (plaster ? 10 : 14), ['...m.', '..m..', '.y...', 'r....'])
  }
}
export function library(
  { sprite, box }: Brush,
  x: number,
  side: number,
  y: number,
  codex: boolean,
  phase: number,
) {
  sprite(
    x,
    y - 15,
    [
      '...dddddd.dddddd...',
      '.dmWWWWWpmpWWWWWmd.',
      'dmWPWPPPWpWPPPPPWmd',
      'umWPPPWPWpWPPtPPWmu',
      'umWbtttPWpWttttpWmu',
      'umWPHPtPWpWttPtPWmu',
      'umWtttPPWpWttttPWmu',
      'umWttttPWpWtPttPWmu',
      'umWPPPPPWpWPPPPPWmu',
      'umWPPPPpWpWpPPPPWmu',
      'upptpppppmpptpppppu',
      'urruuuururuuruuurru',
      'mHHhhhhhhhhhhhhooom',
      '.mbbbbbbbbbbbbbbbm.',
      '..mmd~~~~~r~~~dmm..',
    ],
    codex ? { u: 'k', r: 'j' } : undefined,
  )
  if (codex) {
    sprite(side, y - 14, [
      '......ttppp.',
      '.....tWWWpt.',
      '....tWWWPtt.',
      '....WWPPtt..',
      '...WWPPtt...',
      '...WPtpt....',
      '..tPtt......',
      '..bb........',
      '.bbbb.......',
      '..nN........',
      '.nsSsn......',
      'nSNnNNn.....',
      'nNNNNNn.....',
      '.NNNNn~~....',
    ])
  } else {
    for (let i = 0; i < 4; i++)
      sprite(
        side + (i % 2),
        y - i * 3 - 3,
        ['rrrrrrrrrrr', 'rWPPPPPPPPr', 'uuuuuuuuuuu'],
        [{}, { r: 'g', u: 'G' }, { r: 'y', u: 'A' }, { r: 'n', u: 'N' }][i] as Tint,
      )
  }
  if (phase >= 0) {
    if (phase < 4) {
      const left = x + 15 - phase * 4
      const width = [2, 4, 3, 7][phase]
      box('p', left - 1, y - 15, width + 1, 10)
      box('W', left, y - 16, width, 10)
      for (let v = 0; v < 3; v++) box('p', left, y - 14 + v * 2, width - 1)
    } else sprite(x + 11, y - 9, ['.rr.', 'rYYr', 'rRrr', '.rr.'])
  }
}

export function robotics(
  { sprite, box }: Brush,
  x: number,
  side: number,
  y: number,
  round: boolean,
  phase: number,
) {
  const tint = round ? ({ y: 'R', a: 'r', Y: 'H', A: 'u' } as const) : undefined
  const move = phase < 0 ? 0 : [0, -1, -1, 0, 0, 0][phase]
  sprite(
    x,
    y - 20 + move,
    [
      '.........r.........',
      '........rYr........',
      '.........n.........',
      '....nnnnnnnnnnn....',
      '...nSWWWWWWWWWsn...',
      '..nIPPPPPPPPPPpsn..',
      '.nnPPnnnnnnnnnppnn.',
      'aySPnNNNNNNNNNnpSya',
      'aySpnNNNNNNNNNnpSya',
      'aaspnNNNNNNNNNnpsaa',
      '..nsSnnnnnnnnnssn..',
      '...nnSSSSSSSSSnn...',
      '.....nnnnnnnnn.....',
    ],
    tint,
  )
  for (const u of [6, 11]) {
    box(phase < 0 ? 's' : 'i', x + u, y - 13 + move, 2, phase === 3 ? 1 : 3)
    if (phase >= 0) box('W', x + u, y - 13 + move)
  }
  sprite(
    x + 1,
    y - 8,
    [
      '..nnnnnnnnnnnnn..',
      '.nSSnYYYYyyyanSn.',
      'nSnnayyyyyaaanSSn',
      'nsnnayNNNNNaanNsn',
      'nnnnayyyyyyaannnn',
      '.NNnnnnnnnnnnnNN.',
      '...nssn...nssn...',
      '..nnNNNn.nNNNNn..',
    ],
    tint,
  )
  sprite(side, y - 13, [
    '.......nnn..',
    '......nyayn.',
    '.......nnn..',
    '.......nSn..',
    '.......nSn..',
    '.......nSn..',
    '......nyayn.',
    '.......nnn..',
    '.......nSn..',
    '.......nsn..',
    '.....nsSSsn.',
    '....nssssssn',
    '....nnnnnnnn',
  ])
  const reach = phase < 0 ? 1 : Math.abs(3 - phase)
  sprite(side + reach, y - 13, ['.nnnnnn.', 'nySSSSSn', '.nnnnnn.', '.nn.....', 'n..n....'])
  if (phase === 2 || phase === 3) sprite(side, y - 9, ['Y..Y.', '..W..', '.Y.Y.'])
}
