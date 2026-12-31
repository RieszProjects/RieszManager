import type { Brush } from './furniturePixels'

// 黑胶唱片斜插在封套里，另一款是提梁收音机。两边共用一册摊开的乐谱。
export function music({ sprite }: Brush, x: number, side: number, y: number, radio: boolean, phase: number) {
  if (radio) {
    sprite(x, y - 15, [
      '.....mmmmmmmm......',
      '....mhhoooooom.....',
      '....bm......bm.....',
      '.ummmmmmmmmmmmmmmu.',
      'uRHHHHHHHHHHHHRRrru',
      'uRrrrrrrrrrrrrrrruu',
      'uRmYYYYYYYmmPPppuru',
      'uRmpppYpppmPpbtptru',
      'uRmmmmmmmmmmpttpuru',
      'uRrPPPPPPPrurrrruru',
      'uRrbbbbbbbrYymYymru',
      'uRrhhhhhhhrAAmAAmru',
      'urrrrrrrrrrrrrrrruu',
      '.uuuuuuuuuuuuuuuuu.',
      '..mm~~~~~~~~~~~mm~~',
    ])
  } else {
    sprite(x, y - 17, [
      '.......NNNNN.......',
      '.....NNnnsnnNN.....',
      '....NNnnsnNNnnN....',
      '...NnnnsnNNNNnnN...',
      '...NnnsNNrrrNNnN...',
      '..NnnsNNrRRYrNNnN..',
      '..NnnNNNrRWRrNNnN..',
      '..NnNNNNrRRrrNnnN..',
      '...NnnNNNrrrNnsN...',
      '..jILgNNNNNNnsnjj..',
      '..jIIIlgNNNnsjjfj..',
      '..jiLLLLlfjjffffj..',
      '..jilllYyyYfffffj..',
      '..jlllllyyffffjjj..',
      '..jlllfffffjjjjjj..',
      '..jjjjjjjjjjjjjjj..',
      '...~~~~~~~~~~~~~~~.',
    ])
  }
  sprite(side, y - 7, [
    '.WWWW..WWW..',
    'WWPPPWPWPPPt',
    'WPssPpPsssPt',
    'WPnPPpPPnPPt',
    'WnnPPpPnnPPt',
    'WPPPPpPPPPpt',
    'ppppptpppppt',
    'uuuuuuuuuuu~',
  ])
  if (phase >= 0)
    sprite(side + 3 + (phase % 2), y - 12 - phase, ['..NN.', '..NYN', '..N..', 'nNN..', 'NNn..'])
}

// 画架上的湖景和石膏兔分别搭配笔筒、调色盘。
export function gallery(
  { sprite }: Brush,
  x: number,
  side: number,
  y: number,
  plaster: boolean,
  phase: number,
) {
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
    const mark = ['.r.r.', 'rRrRr', 'rrrrr', '.rrr.', '..r..']
    sprite(side + 3, y - (plaster ? 12 : 17) - Math.floor(phase / 3), mark)
  }
}

// 模型车站与木制双翼机都留着未装配的轮组。
export function models(
  { sprite, box }: Brush,
  x: number,
  side: number,
  y: number,
  plane: boolean,
  phase: number,
) {
  if (plane) {
    sprite(x, y - 15, [
      '....uuuuuuuuuu.....',
      '...rRHHHHHHHRRu....',
      '..urRRRRRRRRrru....',
      '...uuuuuuuuuuu.....',
      '......m.....m......',
      '.uu...m..Nscm......',
      '.Rru..m..NICm......',
      '.RRruuuuuNNNuu.....',
      'urRRHHHHHHHRRr.....',
      '.uurRRRYRrrrru.....',
      '...uurrrrrrrru.....',
      '....uRHHHHRRru.....',
      '....uuuuuuuuu......',
      '.....nSn...nSn.....',
      '.....NNN~~~NNN~~...',
    ])
    const blade = phase < 0 ? 0 : phase % 3
    sprite(
      x + 14,
      y - 10,
      [
        ['...n.', '..ns.', '.y...', 'yYa..', '.y...', 'sn...', 'n....'],
        ['.n...', '.s...', '.y...', 'yYa..', '.y...', '.s...', '.n...'],
        ['n....', 'sn...', '.y...', 'yYa..', '.y...', '..ns.', '...n.'],
      ][blade],
    )
  } else {
    sprite(x, y - 17, [
      '............mmm....',
      '........u...ohm....',
      '.......uRu..obm....',
      '......uRHRu.omm....',
      '.....uRHRRruuum....',
      '....uRHRrrRrrrru...',
      '...uRHRWPPruuurru..',
      '..uRHRWmYmprrrrrru.',
      '.uRHRWPYmYprrrrrru.',
      'urruPPPPPPPuuuuuuuu',
      '..mWhhhhhhhoooobm..',
      '..mWCCChmmmoCCCbm..',
      '..mWiIChglgoiICbm..',
      '..mWCCChgGyocCCbm..',
      '..mWHHHhggghhhhom..',
      '.mbbbbbbbbbbbbbbbm.',
      '.mmmmmmmmmmmmmmmmm~',
    ])
    if (phase >= 0) box('Y', x + 12, y - 5, 2, 1 + (phase % 2))
  }
  sprite(side, y - 7, [
    '...bbb......',
    '..bhYhb..NN.',
    '..byayb.NsnN',
    '.Nnbbb..NyNN',
    'NsnN....~NN~',
    'NyNN.hhhoom.',
    '.NN~~bbbmm~~',
    '..~~~~~~~~..',
  ])
}
