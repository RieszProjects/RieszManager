import type { Brush } from './furniturePixels'

// 铜制望远镜、圆形星图共用一颗带光环的行星模型。
export function astronomy(
  { sprite }: Brush,
  x: number,
  side: number,
  y: number,
  chart: boolean,
  phase: number,
) {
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
  if (phase >= 0)
    sprite(
      side + 3,
      y - 17,
      phase % 3 ? ['..Y..', '.YWY.', '..Y..'] : ['..Y..', '..W..', 'YWWWY', '..W..', '..Y..'],
    )
}

// 贝壳的螺旋和瓶中水草分别占据两款的视觉中心。
export function marine({ sprite }: Brush, x: number, side: number, y: number, kelp: boolean, phase: number) {
  if (kelp) {
    sprite(x + 2, y - 18, [
      '.....mbbbm.....',
      '.....ohhob.....',
      '....cIIIIcC....',
      '.....cIIiC.....',
      '....cIIWiic....',
      '...cIWIIiiic...',
      '..cIWiiiiiiiC..',
      '.cIWiifiiificC.',
      '.cIifiiLficgcC.',
      '.cIilLicgificC.',
      '.cIifgiiflgicC.',
      '.cIiiiglgjiccC.',
      '.cIiWigjgiccCC.',
      '.ciiiiijfRrcCC.',
      '.cWpHHpjprpPiC.',
      '..cIiiiiiccCC..',
      '...CCCCCCCCC~~.',
      '....~~~~~~~~~~.',
    ])
    sprite(side, y - 7, [
      '...rr.rr....',
      '.rRWWrWHr...',
      'rPWRHWHRPr..',
      'rRWHRWRHRr..',
      '.rRRHYRRr...',
      '..urRHRu....',
      '...rPPu~~...',
      '..~~~~~~~...',
    ])
  } else {
    sprite(x, y - 14, [
      '......rrrrrr.......',
      '....rrWWWPHHrr.....',
      '...rWRPPPHHRRHr....',
      '..rWWPRrrrrRHHHr...',
      '.rWPRrrWWPHrrRHr...',
      '.rWPrWWrrrPHuRPHr..',
      '.rPRrPHrHRrHuHPPr..',
      '.rHPrRHRrrrPrHPRr..',
      '..rRPrRRHHPrRPHr...',
      '..rHRPrrrrrRPPrrru.',
      '...rRHHPPPPHHRruUu.',
      '....urrRRRHHHRruu..',
      '......uurrRRrruu~~.',
      '......~~~~~~~~~~~..',
    ])
    sprite(side + 2, y - 11, [
      '..ohb...',
      '..bbb...',
      '.cIIic..',
      '..IiC...',
      '..IiC...',
      '.cIIiC..',
      'cIiiicC.',
      'cIffffC.',
      'cIillfC.',
      'ciiffjC.',
      '.CCCCCC~',
      '..~~~~~~',
    ])
  }
  if (phase >= 0) sprite(side + 4 + (phase % 2), y - (kelp ? 10 : 14) - phase, ['.I.', 'IiC', '.c.'])
}

export function botany({ sprite }: Brush, x: number, side: number, y: number, bloom: boolean, phase: number) {
  if (bloom) {
    sprite(x, y - 18, [
      '.......cicc........',
      '.....ciIIcIic......',
      '...cicIWiiiIcc.....',
      '..ciIicciWIiciic...',
      '..iWIicIicciIWIc...',
      '..ciiicWIiiiciiC...',
      '...cCIciiIccicC....',
      'Lg..CicciWicCC..gl.',
      'gLlggCCcccCC.glLlG.',
      '.gLLlgGgGG.glLlgG..',
      '..GgllggGGlgggG....',
      '....GGggGGGG.......',
    ])
  } else {
    sprite(x, y - 18, [
      '........ggG........',
      '...gg..gLLgG.......',
      '..gLlg.gLlgG.ggG...',
      '..glLlgGglgGgllgG..',
      '...glLlgggGglLlgG..',
      '....ggLlgGglLlgG...',
      '.gggg.GglGgggGG....',
      'gLLllggGgGggglllgG.',
      '.gllLLlgGGgllLLgG..',
      '..GgggggGGggggG....',
      '....glLgGglLg......',
      '...GlggGGGgglG.....',
    ])
  }
  sprite(x + 3, y - 6, [
    'rRHHHHHHRRru',
    'uRRRRRRRrrru',
    '.urrrrrrrru.',
    '.rRRYyyrrru.',
    '..rRRRrrru~~',
    '..uuuuuuu~~.',
  ])
  sprite(side, y - 8, [
    '......CCC...',
    '.....cI.ic..',
    'ic...c...C..',
    'CiC.cIIiiiC.',
    '.CiCiiccicCC',
    '..cIiccCcc.c',
    '...ciccCcCCC',
    '...CcccccC~~',
    '....CCCCC~~.',
  ])
  if (phase >= 0) {
    const wings = phase % 2 ? ['y...y', 'YYmYY', '.rmr.'] : ['.y.y.', '.YmY.', '..r..']
    sprite(side + phase, y - 15 + Math.abs(phase - 3), wings)
  }
}
