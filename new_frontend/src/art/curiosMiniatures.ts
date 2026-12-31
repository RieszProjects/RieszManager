import type { Brush } from './furniturePixels'
import { stamp, type Plot } from './gardenPixels'

const gilt = {
  d: '#4d311e',
  m: '#734a2b',
  a: '#b87a2e',
  y: '#e0a94f',
  Y: '#f7dc88',
  W: '#fff9df',
  h: '#e4af6a',
  b: '#ac6841',
  p: '#eddcc2',
  r: '#cd7566',
  n: '#283948',
  s: '#456178',
}

const sitters = [
  {
    ground: '#7b9c8c',
    rows: [
      '...m........m...',
      '...mbm....mbm...',
      '..mhrhmmmmhrbm..',
      '..mhbhhbbhhbbm..',
      '..mhhbhbbhbhbm..',
      '..mhhhbhhbhhbm..',
      '..mhhhhhhhhhbm..',
      '..mhddhhhhddbm..',
      '..mhddhWWhddbm..',
      '..mhhWWmmWWpbm..',
      '...mbWWWWWWpm...',
      '....mbppppbm....',
    ],
  },
  {
    ground: '#a47b86',
    rows: [
      '....m.....m.....',
      '...mWm...mWm....',
      '...mWpm..mWpm...',
      '...mWrpmmWrpm...',
      '...mWWWWWWWpm...',
      '..mWWWWWWWWWpm..',
      '..mWWWWWWWWWpm..',
      '..mWddWWWWddpm..',
      '..mWddWWWWddpm..',
      '..mWrWWmmWWrpm..',
      '...mpWWWWWWpm...',
      '....mppppppm....',
    ],
  },
  {
    ground: '#7596a3',
    rows: [
      '...m........m...',
      '..mbm......mbm..',
      '..mbhm....mhbm..',
      '..mbbbmmmmbbbm..',
      '...mbbhhhhbbm...',
      '..mbhhbWWbhhbm..',
      '..mbhhbWWbhhbm..',
      '..mbddhWWhddbm..',
      '.mhhddhWWhddhbm.',
      '.mhppWWddWWppbm.',
      '..mppWWWpWWWpm..',
      '...mmppppppmm...',
    ],
  },
]

const coat = [
  gilt,
  { ...gilt, s: '#577f68', n: '#314e46' },
  { ...gilt, s: '#aa5542', n: '#713639', r: gilt.y },
]

const jacket = [
  '....mWpppWm....',
  '..nnssWrWssnn..',
  '.nsnsrrYrrsnsn.',
  '.nssnsrWrnssnn.',
  '..nssnWpsnsyn..',
  '...nssnynnnn...',
  '....nnnynnn....',
]

// 半行宽度由画框顶端排到中线，反射到下半部。各层轮廓单独描边。
const frame = [4, 6, 8, 9, 9, 10, 11, 11, 11, 12, 12, 12, 12]

export function drawPortrait(p: Plot, x: number, y: number, variant: number) {
  const index = Math.abs(variant) % sitters.length
  const sitter = sitters[index]
  const layers = [gilt.m, gilt.a, gilt.Y, gilt.m, sitter.ground]
  layers.forEach((color, inset) => {
    for (let i = inset; i < frame.length; i++) {
      const width = Math.min(frame[i - inset], frame[i] - inset)
      p(color, x - width, y - 13 + i, width * 2)
      p(inset === 2 ? gilt.y : color, x - width, y + 12 - i, width * 2)
    }
  })
  stamp(p, gilt, x - 8, y - 10, sitter.rows)
  stamp(p, coat[index], x - 7, y + 2, jacket)
  for (const u of [-12, 9]) stamp(p, gilt, x + u, y - 2, ['.y.', 'YWy', 'aya', '.m.'])
  stamp(p, gilt, x - 3, y - 13, ['.aaaa.', 'aYWYya', '.ayya.'])
  stamp(p, gilt, x - 3, y + 10, ['..YY..', 'ayYYya', '.mmmm.'])
}

// 透明行给玩具的活动部件留位，所有底边均对齐桌面。
const toys = [
  ['........', '....aa..', '...aYYa.', '...aYDa.', 'y..aYYrr', 'yYYYya..', 'aYyyya..', '.aaaa...'], // 小鸭
  ['...y....', '...n....', '.nnnnnn.', '.SIISSn.', 'nSININnn', '.nsssn..', '.cIrrC..', '.nn.nn..'], // 机器人
  ['....b...', '...Wb...', '..WWbP..', '.WWWbPP.', 'WPPPbPPp', 'uRRrrrru', '.rrrrru.', '..uuuu..'], // 帆船
  ['..cccc..', '.cIiiic.', 'cIiiLicC', 'cIilglcC', 'ciLggglC', '.cWPppC.', '.ayyyya.', 'mbbbbbbm'], // 雪景球
  ['.m....m.', '.mrmmrm.', '.WPPPPm.', '.WDPDPm.', '.WPmPpm.', '..ryru..', '.mWPppm.', '.mPPmpm.'], // 招财猫
  ['........', '........', '...CCC..', '..ciiccC', 'c.ccccNC', 'CcccccCC', '.CiIIPpC', '..CCCCC.'], // 鲸鱼
]

export function drawDeskToy(pen:Brush, x:number,y:number,variant:number,time:number) {
  const sprite:Brush['sprite']=(u,v,rows,tint)=>pen.sprite(x+u,y+v,rows,tint)
  const box:Brush['box']=(ink,u,v,w,h)=>pen.box(ink,x+u,y+v,w,h)
  const index = Math.abs(variant) % toys.length
  const tick = Math.sin(time * 3 + index) > 0
  sprite(-4, -8, toys[index])
  switch (index) {
    case 0:
      sprite(-3, tick ? -4 : -3, ['YY', 'ya'])
      break
    case 1:
      box(tick ? 'R' : 'Y', -1, -8)
      break
    case 2:
      box('r', 1, -8, tick ? 2 : 1)
      break
    case 3:
      box('W', -1, -7 + (Math.floor(time * 3) % 4))
      break
    case 4:
      sprite(-4, tick ? -5 : -4, ['Wp', 'Pp', 'pm'])
      break
    case 5:
      sprite(0, tick ? -9 : -8, ['i.i', '.c.', '.i.'])
      break
  }
}
