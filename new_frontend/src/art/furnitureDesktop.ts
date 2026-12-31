import {drawDeskToy} from './curios'
import { mug, type Brush, type Painter } from './furniturePixels'

export function pens({ sprite }: Brush, x: number, y: number) {
  sprite(x, y, ['..n..r.', 'y.s.u..', '.aN.r..', 'pPPpN..', 'SsnnN..', 'ISsnN..', 'ISsnN~~', '.nnN~~~'])
}

export function succulent({ sprite }: Brush, x: number, y: number) {
  sprite(x, y, [
    '....G....',
    '.lg.Lg.gl',
    'gLlggGglG',
    '.GgGgGgG.',
    '...gGg...',
    '.phhhoo..',
    '.WRRrru..',
    '..Rrru~~.',
    '..ruuu~~~',
  ])
}

export function globe({ sprite }: Brush, x: number, y: number) {
  sprite(x, y, [
    '......aY.',
    '..CCCCa..',
    '.cIiiicC.',
    'cILllcciC',
    'ilggcLLcC',
    'icccliigC',
    '.ccgiccC.',
    '..CCCC.A.',
    '...yaAA..',
    '..aYYyA..',
  ])
}

export function photo({ sprite }: Brush, x: number, y: number) {
  sprite(x, y, [
    '..bmmmmmb.',
    '..bWPPWtd.',
    '..bIiictd.',
    '.mbiglgtd.',
    '.mbggGGtd.',
    '.mbhhhobd~',
    '~~~~~~~~~~',
  ])
}

function notebook({ sprite }: Brush, x: number, y: number) {
  sprite(x, y, ['mRRRRRru.', 'mRrYYrru~', 'mRrrrrru~', 'mPpppptu~', 'uuuuuuuu~'])
}

function sideScreen({ sprite, box }: Brush, x: number, on: boolean, frame: number) {
  sprite(x, 0, [
    '.SSSSSSSs.',
    'snnnnnnnnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snNNNNNNnN',
    'snnnnnnnnN',
    '.NNNNNNNN.',
    '....snN~~.',
    '..snnnnN~~',
  ])
  if (!on) return sprite(x + 2, 2, ['nnn..n', 'nn..n.', 'n..n..'])
  box('j', x + 2, 2, 6, 9)
  for (let i = 0; i < 4; i++) box(i === frame ? 'Y' : 'L', x + 3, 3 + i * 2, 4 - ((frame + i) % 3))
}

// 每组装饰为主屏、键盘和手腕留出桌面中央的位置。
type Display = 'laptop' | 18 | 20 | 24
type Arrangement = { display: Display; cream?: boolean; decorate: Painter }
export const arrangements: Arrangement[] = [
  {
    display: 20,
    decorate: (pen, v, time, on) => {
      pen.sprite(
        1,
        2,
        [
          '....yA.....',
          '..GggggG...',
          '.gLLlllgG..',
          'GLWllgggGF.',
          'GllgggggGF.',
          'FggGGGGGGF.',
          '.aYYYYWaA..',
          '..A.YA.....',
          '..a.YA.....',
          '..Y.ya.....',
          '..ayYYaA~~.',
          '.AYyaaAAA~~',
          '..AAAAA~~~~',
        ],
        on ? undefined : { Y: 'h', W: 'P' },
      )
      pen.sprite(3, 14, ['PPPPPpt..', 'WtttPPt~.', 'WPPPrrt~~', 'pPPpptb~~'])
      if(v%12===0)drawDeskToy(pen,41,12,Math.floor(v/6),time)
      else succulent(pen, 37, 3)
      pen.sprite(38, 12, ['.uRRRru.', '.rPPPPu~', 'CccccCC~', 'nWPPppC~', 'NNNNNNN~'])
    },
  },
  {
    display: 'laptop',
    decorate: (pen,v,time) => {
      pen.sprite(3, 1, [
        '....Rr...',
        '...gYug..',
        '...gLlG..',
        '.g.glgG..',
        'lLgglgG.g',
        'lggglgGlG',
        '.GGglgggG',
        '...ggGGG.',
        '.WPPPPpt.',
        '.pIIictn.',
        '..Iiccn~~',
        '..sCCnn~~',
      ])
      notebook(pen, 5, 13)
      if(v%12===7)drawDeskToy(pen,38,13,Math.floor(v/6),time)
      else photo(pen, 34, 5)
      mug(pen, 39, 13, true)
    },
  },
  {
    display: 18,
    decorate: (pen, v, time, on) => {
      pens(pen, 4, 5)
      mug(pen, 8, 13)
      sideScreen(pen, 36, on, Math.floor(time * 3 + v) % 4)
    },
  },
  {
    display: 20,
    cream: true,
    decorate: (pen, _v, _time, on) => {
      pen.sprite(
        35,
        1,
        [
          '.....nm....',
          '..urru.sn..',
          '.rRRrru.sn.',
          'uRrrrrru.sN',
          'urrruuuu.ns',
          'uYYYYYYu.sn',
          '..aWWa..sn.',
          '.......sn..',
          '......sn...',
          '.....aYn...',
          '.....ns....',
          '.....ns....',
          '...Rrrruu..',
          '..urrrruuu~',
        ],
        on ? undefined : { Y: 'o', W: 'h' },
      )
      pen.sprite(2, 6, [
        '..GGGGGGGG.',
        '..gWPPPPpg.',
        '..GGGGGGGG.',
        '.ccccccccCc',
        '.cWPPPPpppC',
        '.nnnnnnnnnn',
      ])
      notebook(pen, 3, 12)
      mug(pen, 39, 14)
    },
  },
  {
    display: 24,
    decorate: (pen) => {
      globe(pen, 2, 3)
      pen.sprite(4, 14, ['.PPPPPPpt', 'WsssPPspt', 'WPPPPPPpt', 'ptttttttt'])
      pens(pen, 39, 5)
      mug(pen, 39, 13, true)
    },
  },
  {
    display: 18,
    cream: true,
    decorate: (pen, v, time, on) => {
      sideScreen(pen, 2, on, Math.floor(time * 2 + v) % 4)
      pen.sprite(34, 0, [
        '....gLlG....',
        '...gLlggG...',
        '....GggG.ll.',
        '.llg.G..lLgG',
        'gLlggG.glggG',
        '.GggGG.GGG..',
        '.....GgG....',
        '..lggGgGlgg.',
        '.gLgG.G.glGG',
        '...Pppppt...',
        '...Wppppt...',
        '....Pppt~~..',
      ])
      pen.sprite(37, 13, ['.ggggggg.', 'gLllllllG', 'gpPPPpppG', 'GGGGGGGGG'])
    },
  },
]
