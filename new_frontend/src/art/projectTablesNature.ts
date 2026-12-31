import type { Brush } from './furniturePixels'

// 铜制望远镜、圆形星图共用一颗带光环的行星模型。
export function astronomy({ sprite }: Brush, x: number, side: number, y: number, chart: boolean, phase: number) {
  if (chart) {
    sprite(x, y - 18, [
      '........aYa........',
      '.....aayyyyyaa.....',
      '....aYYNNNNNyya....',
      '...aYnNNNNNNNNya...',
      '..aYnNYYNNNiNNNya..',
      '..ayNYYNNNNNNYNya..',
      '..ayNYYNNYNNncNya..',
      '..ayNNYYYNNNcnNya..',
      '..ayNNNNNNNIiNNya..',
      '..ayNiNNNncNNNNya..',
      '..AaNNIncINNNiNam..',
      '...AaNNNNNNNNNam...',
      '....AaaNNYNNaaA....',
      '.....AaaaaaaaA.....',
      '......bhm.mom......',
      '.....bhm...mom.....',
      '....myam...myam....',
      '....mmm~~~~~mmm~~..',
    ])
  } else {
    sprite(x, y - 18, [
      '...AA..............',
      '..aiYa.............',
      '.aIIyYa............',
      '.aIicyaAA..........',
      '.aicCyaYYaa........',
      '..ACCyaYyyyAnN.....',
      '...AaaayyyaSsnN....',
      '.....AAaaaSsnNyA...',
      '.......mYaNNNayAAN.',
      '.......ayaA..AANNN.',
      '.......momb....NN..',
      '......bhmdom.......',
      '......ommmbm.......',
      '.....bh.mm.ob......',
      '.....om.md.mb......',
      '....bh..dd..ob.....',
      '....am..~~..am.....',
      '...mm~~~~~~~mm~~...',
    ])
  }
  sprite(side, y - 10, [
    '....CCCC....',
    '...cIiiic..a',
    '..cIIiicCaya',
    '.aicccayYYa.',
    'ayYYYYaaC...',
    'AaaaCccCn...',
    '...nCCCn....',
    '.....ya.....',
    '....ayaA....',
    '..aYYYYya...',
    '..AAAAAAA~~.',
  ])
  if (phase >= 0) {
    const orbit = [
      [-6, 2],
      [-4, -2],
      [2, -3],
      [6, 0],
      [5, 3],
      [-1, 4],
    ][phase]
    sprite(x + 8 + orbit[0], y - 13 + orbit[1], ['.y.', 'yWy', '.y.'])
  }
  if (phase >= 0)
    sprite(
      side + 3,
      y - 17,
      phase % 3 ? ['..Y..', '.YWY.', '..Y..'] : ['..Y..', '..W..', 'YWWWY', '..W..', '..Y..'],
    )
}

// 蒸馏瓶、试剂架。液面和气泡分开画，待机时玻璃反光仍可辨认。
export function chemistry(
  { sprite, box }: Brush,
  x: number,
  side: number,
  y: number,
  retort: boolean,
  phase: number,
) {
  const liquid = retort ? ({ l: 'R', g: 'r', j: 'u', L: 'H' } as const) : undefined
  sprite(
    x,
    y - 19,
    [
      '....nSSn...........',
      '....sIis...........',
      '....sIis..nnnnnn...',
      '....sIis.nsSSSSsn..',
      '....sIis.nSnnnnSn..',
      '....sIisnsn...nSn..',
      '...sIWiinS....nSn..',
      '..sIWIiiis....nSn..',
      '.sIWIiiIiis...nSn..',
      '.sWIILLLLis...nSn..',
      'sIILLLLLLlgs..nSn..',
      'sWIlgllgllgs..nSn..',
      'sIllgLgggljs..nSn..',
      'sILLllgggjjs..nSn..',
      '.nllgggjjjs...nSn..',
      '..nnnnnnnn....nSn..',
      '..nryYyrnn....nSn..',
      '.nSayyyASnnnnnnSsn.',
      '.NNNNNNNNNNNNNNNNN~',
    ],
    liquid,
  )
  sprite(side, y - 12, [
    '.mm..m..mm..',
    '.YY..r..YY..',
    '.II..I..Ii..',
    '.Si..i..iS..',
    '.Ic..i..ci..',
    '.YY..R..ll..',
    'mhhhhhhhhhhm',
    'mYybbrrbllbm',
    'mYybburbggbm',
    'mYabbuubjjbm',
    'mhhhooooooom',
    'mmmmmmmmmmmm',
  ])
  if (phase >= 0) {
    const b = phase % 3
    sprite(x + 5 + b, y - 19 - phase, ['.I.', 'I.i', '.c.'])
    box('W', x + 4 + (phase % 4), y - 6 - b)
    box('Y', x + 4, y - 3, 1 + (phase % 3))
  }
}

// 半成品模型与可旋转的微型吊杆共用一卷蓝图。
export function construction(
  { sprite, box }: Brush,
  x: number,
  side: number,
  y: number,
  crane: boolean,
  phase: number,
) {
  if (crane) {
    sprite(x, y - 19, [
      '.....aa............',
      '....ayyA...........',
      '...ayayaAA.........',
      '..ayyyyyyyaaaa.....',
      'ayYYYYYYYYYYYYYYya.',
      'ayaaaayaaayaayaaAA.',
      'AAAAaYYaAAAAAAAAA..',
      '....aaya...........',
      '...aaaaaaa.........',
      '...aYIIiya.........',
      '...aYicyya.........',
      '...AaaaaaA.........',
      '....ayaa...........',
      '....aaya...........',
      '....ayaa...........',
      '....aaya...........',
      '..aYYYYyya.........',
      '.annnnnnnna........',
      '.NNNNNNNNNN~~~~....',
    ])
    const drop = phase < 0 ? 4 : 4 + Math.abs(phase - 3)
    box('n', x + 15, y - 12, 1, drop)
    sprite(x + 12, y - 12 + drop, ['...n...', '..n.n..', 'mmmmmmm', 'hHooobh', 'hybooom', 'mmmmmmm'])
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
  sprite(side, y - 9, [
    'ncccccccccn.',
    'sIIIIIIIIcc.',
    'sciccIIciCc.',
    'sciciicciCc.',
    'sciccccIiCc.',
    'scIIiiIIiCc.',
    'scccccCcccC.',
    'PIIIIIIIIWWs',
    'pSSSSSSSSSSs',
  ])
  if (phase >= 0) box('Y', side + 2 + phase, y - 5)
}
