import { oak, type Brush, type Painter } from './furniturePixels'

function canopy({ box, sprite }: Brush) {
  box('m', 6, 0, 76, 4)
  box('h', 7, 1, 74)
  for (const x of [5, 79]) sprite(x, 0, ['.AA.', 'aYya', 'ayaa', '.AA.'])
  // 从后往前逐行放宽篷布，使条纹向两侧展开，末端与波浪边对齐。
  for (let row = 0; row < 10; row++) {
    const inset = Math.floor((10 - row) * 0.6)
    const edge = (i: number) => inset + Math.round((i * (88 - 2 * inset)) / 11)
    const y = 2 + row
    for (let i = 0; i < 11; i++) {
      const x = edge(i)
      const red = i % 2 === 0
      box(red ? 'r' : 'P', x, y, edge(i + 1) - x)
      box(red ? 'R' : 'W', x, y, row < 2 || row === 8 ? edge(i + 1) - x - 1 : 2)
      box(red ? 'u' : 'p', edge(i + 1) - 1, y)
    }
    box('u', inset, y)
  }
  for (let x = 0; x < 88; x += 8) {
    sprite(
      x,
      12,
      ['uRRRRRru', 'uRrrrrru', 'urrrrrru', 'urrrrruu', '.urruuu.', '..uuuu..'],
      x % 16 ? { u: 't', r: 'P', R: 'W' } : undefined,
    )
  }
}

function keeper({ sprite }: Brush, t: number, active: boolean) {
  const y = Math.sin(t * 2.7) > 0.65 ? 20 : 21
  sprite(36, 32, [
    '...aPPPPPPa...',
    '..aygPPPPgya..',
    '.aHPgfPPjgPya.',
    '.yWPgffjjgPHa.',
    'aHPWfLLLLfPyaa',
    'ayPfgffffgjhya',
    'ayPfgfYYfgjhya',
    '.aPfgfyyfgjya.',
    '..jjgffffgjj..',
    '..gffffffffj..',
    '..gffLlllffj..',
    '..gffllllffj..',
    '..jffllllffj..',
    '..jjjjjjjjjj..',
  ])
  sprite(36, y+2, [
    '.m..........m.',
    '.aym......aya.',
    '.yHyayaaayHha.',
    '.yRrHHyyhRrha.',
    'ayyyHHPWHhyyaa',
    'ayyHHPWWPHhyya',
    'ayHHPWWWWPHyya',
    'ayHPWWWWWWPHya',
    'bRRPPWruWPPRRb',
    '.PPWWmWWmWWPP.',
    'b..PWWrrWWP..b',
    '...abppppba...',
    '....rRYYru....',
    '.....aYya.....',
  ])
  for (const x of [39, 45]) {
    if (t % 4.3 > 4.14) sprite(x - 1, y + 8, ['.D.', 'D.D'])
    else sprite(x, y + 7, ['DW', 'DD', 'DD'])
  }
  // 静止时双爪搭在台面，迎客时右爪举到耳侧，露出肉垫。
  const wave = active || t % 6.4 > 5
  const paw = ['.bPPb.', 'bWWWPb', 'bWPWPb', '.tptt.', '..~~~.']
  sprite(34, 42, paw)
  if (!wave) sprite(46, 42, paw)
  else {
    const lift = Math.round(Math.sin(t * 10))
    sprite(49, 35, ['..yyaaa', '.ayyhha', 'aHyhyya', 'yhyyaa.', 'hyaa...', 'aa.....'])
    sprite(50 + lift, 30 - lift, ['.abbb.', 'bPWPWb', 'bRPRRb', 'bWrrPb', 'bPRRPb', '.bPPb.', '.ahya.'])
  }
}

function register({ sprite, box }: Brush, active: boolean) {
  sprite(63, 29, [
    '.....AAAAAAAAA..',
    '....aYYYYYYYyaA.',
    '....aWkkkkkkkaA.',
    '....aYklLkLLkaA.',
    '....aYkkkkkkkaA.',
    '....AayyyyyyaaA.',
    '...aYYaaaaaaaA..',
    '..aYyyyyyyyyyaA.',
    '..aYAHAHAHAHaaA.',
    '.aYyyyyyyyyyyaA.',
    '.aYmPmPmPmPmaaA.',
    'aYyAAAAAAAAAaaA.',
    'aYmPmPmPmPmPaaA.',
    'AYyyyyyyyyyyaaA.',
    'mAAAAAAAAAAAAAm.',
    'mohhhhhhhhhhobm.',
    'moooooYYyoooobm.',
    'mbbbbbAAAbbbbm~.',
    'mmmmmmmmmmmmmm~~',
  ])
  if (active) box('Y', 73, 32, 2)
}

function bread({ sprite }: Brush) {
  sprite(8, 30, [
    '...aa........aa......',
    '..aYya.....aYYya.....',
    '..yHhA...aYyahha.....',
    '..yyaa..aYhhHya...aa.',
    '..ayaa..ayYhya..aYYya',
    'aYyHya.ayhaya..aYhhya',
    'yHyyya.ayHYya.ayhHya.',
    'yaHHyaayhhyyaayhaya..',
    'yHyyyaayhyyaayHhya...',
    'aWWPPPPPPPPPPPPppa...',
    'aPphhhhhhhhhhooppa...',
    '.obboobboobboobbm....',
    '.bhoobhoobhoobobm....',
    '..bbbbbbbbbbbbbm.....',
  ])
  sprite(14, 44, ['.pWWWWWWWWWWWWWWWWp.', 'pPPPPPPPPPPPPPPPPppt', '.tttttttttttttttttt~'])
  for (const x of [15, 24])
    sprite(x, 39, ['..aYYYYa.', '.aYAAAAYa', 'aYAYHYAAa', 'ayAYAaAYa', 'ayhAAAYya', '.ayyHHyaA', '..aaaaaA.'])
}

function counter(pen: Brush) {
  const { sprite, box } = pen
  box('d', 3, 48, 82, 19)
  box('b', 4, 50, 80, 14)
  for (let x = 5; x < 83; x += 6) {
    box('o', x, 51, 5, 12)
    box('h', x, 52, 1, 10)
  }
  box('h', 4, 63, 80)
  box('o', 4, 64, 80)
  for (const x of [4, 77]) {
    box('m', x, 50, 7, 18)
    box('h', x + 1, 51, 4, 14)
    box('o', x + 2, 52, 3, 12)
    sprite(x, 63, ['aYYYYya', 'Ayyyyya', 'mobbobm', 'mmmmmmm'])
  }
  oak(pen, 88, 41, 7)
  // 柜门上的铜边绿漆招牌，中央嵌一枚麦穗。
  box('m', 25, 52, 38, 11)
  box('y', 26, 52, 36, 10)
  box('j', 27, 53, 34, 8)
  for (const x of [29, 51]) sprite(x, 55, ['.l......', 'lYl..gl.', '.l.llLLg', '......g.'])
  sprite(39, 51, [
    '...mmm...',
    '..mYYym..',
    '.jyYYyyj.',
    '.Yy.Y.yy.',
    '.yYyYyYy.',
    '..yyYyy..',
    '.Yy.Y.yY.',
    '..YyYyY..',
    '...yYy...',
    '....y....',
  ])
}

export const market: Painter = (pen, variant, time, active) => {
  const { box, sprite } = pen
  for (const x of [5, 77]) {
    box('m', x, 12, 6, 32)
    box('o', x + 1, 12, 3, 32)
    box('H', x + 1, 17, 1, 22)
    sprite(x, 37, ['aYYYya', 'Ayyyaa', 'mhoobd', 'mhoobd'])
  }
  // 背柜衬出浅色猫脸，木架两侧摆果酱罐。
  box('m', 11, 19, 66, 22)
  box('b', 12, 20, 64, 19)
  box('k', 28, 20, 32, 21)
  box('j', 29, 21, 30, 19)
  for (const x of [12, 60]) {
    sprite(x + 1, 30, ['.PPPP.', '.rrrr.', 'uRrrru', 'rWWPPu', 'rPPppu', 'uRRrru', '.uuuu.'])
    box('h', x, 37, 16)
    box('m', x, 38, 16)
  }
  box('m', 9, 13, 69, 6)
  box('b', 10, 19, 68)
  for (const x of [15, 65]) {
    sprite(x, 19, [
      '...a...',
      '...y...',
      '..aya..',
      '.aYYya.',
      '.yWWYa.',
      '.YWWYy.',
      'aYWWYya',
      'AyyyyyA',
      '...A...',
    ])
  }
  canopy(pen)
  counter(pen)
  keeper(pen, time + variant * 0.37, active)
  bread(pen)
  register(pen, active)
}
