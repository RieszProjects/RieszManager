import type { Brush } from './furniturePixels'

export function orrery({ sprite, box }: Brush, time: number, active: boolean) {
  sprite(7, 0, [
    '.........aYYa.........',
    '........Aayyam........',
    '.......ayYYYYya.......',
    '.....ayYyaaaayyam.....',
    '....yYa..aYYa..yam....',
    '...yya....ya....yam...',
    '..yya.....ya.....yam..',
    '.aYa......ya......yam.',
    '.yA.......ya.......am.',
    'aYa.......ya.......yam',
    'yya.......ya.......yam',
    'yA........ya........am',
    'yA........ya........am',
    'yA........ya........am',
    'yA........ya........am',
    'ya........ya........am',
    'aya.......ya.......yam',
    'aya.......ya.......yam',
    '.ya.......ya.......am.',
    '.aya......ya......yam.',
    '..aya.....ya.....yam..',
    '...aya....ya....yam...',
    '....aya..aYYa..yam....',
    '.....aayyyaaayaam.....',
    '.......AaaaaaaA.......',
    '.........yYam.........',
    '........ayYyaa........',
    '......aYYyyyyyam......',
    '...ayYYYYyyyyyaaam....',
    '..aYyyyyyyaaaaaaaam...',
    '...AAAAAAAAAAAAAAm....',
  ])
  // 赤道环倾斜，前后半圈分别在星球两侧绘制，行星经过背面时被遮住。
  const phase = time * (active ? 3.8 : 0.46)
  function orbit(front: boolean) {
    for (let i = -14; i <= 14; i++) {
      const y = 13 - Math.round(i * 0.36) + (front ? 1 : -1) * Math.round(4 * Math.sqrt(1 - (i / 14) ** 2))
      box('A', i + 18, y + 1)
      box(front ? 'Y' : 'a', i + 18, y)
    }
    for (let i = 0; i < 2; i++) {
      const angle = phase + i * Math.PI
      const depth = Math.sin(angle)
      const near = depth >= 0
      if (near !== front) continue
      const dx = Math.cos(angle) * 14
      sprite(
        16 + Math.round(dx),
        11 + Math.round(depth * 4 - dx * 0.36),
        i ? ['.jjj.', 'jiicj', 'jIccj', '.jjj.'] : ['.uuu.', 'uYRru', 'uRrru', '.uuu.'],
      )
    }
  }
  orbit(false)
  sprite(10, 5, [
    '......NNNN......',
    '....NNccccNN....',
    '...NciiccccCN...',
    '..NciIcCcCCnCN..',
    '.NciicCCCCnnnnN.',
    '.NccCCCCCCnYnnN.',
    'NcCCCYCCCnYYYnnN',
    'NcCCYYYnnnnYnnnN',
    'NCCnnYnnnnnnnNNN',
    'NCnnnnnnnnnnnNNN',
    '.NnnnnnnnYnnNNN.',
    '.NnnYnnnnnnNNNN.',
    '..NnnnnnnnNNNN..',
    '...NnnnnNNNNN...',
    '....NNNNNNNN....',
  ])
  orbit(true)
  if (active) sprite(3, 3 + Math.round(Math.sin(time * 5)), ['..Y..', '..W..', 'YWWWY', '..W..', '..Y..'])
}

const fish = [
  '....ruu....',
  'r..rRRRru..',
  'RurYWPYYRu.',
  '.rrYWPYDYu.',
  'RurRWPYYYr.',
  'r..uRrrru..',
  '....ur.....',
]
const fishLeft = fish.map((row) => row.split('').reverse().join(''))

export function aquarium({ box, sprite }: Brush, time: number, active: boolean) {
  box('C', 2, 6, 32, 23)
  box('i', 3, 7, 29, 19)
  box('I', 3, 7, 28, 3)
  box('c', 3, 18, 29, 9)
  box('c', 3, 14, 6, 4)
  box('c', 26, 16, 6, 3)
  box('i', 13, 18, 9)
  box('C', 4, 24, 28, 3)
  box('H', 3, 26, 29, 2)
  box('o', 3, 27, 29)
  sprite(4, 16, [
    '...l.......',
    '...Ll..g...',
    '....lg.lg..',
    '.Ll.lg.lg..',
    '..lg.g.g..l',
    '..lg.g.g.lg',
    '...g.g.g.g.',
    '.l.gggg.g..',
    '.gG.gGgg...',
    's.gGGG..Sn.',
    'nnsGGGSssnn',
  ])
  sprite(22, 19, [
    '......l...',
    '...l.Lg...',
    '...Lg.g.Lg',
    '.rr.ggg.g.',
    '..Rr.ggg..',
    'r.r.Gggg..',
    '.rur.GG..S',
    'ssuSsnnsnn',
  ])
  sprite(15, 25, ['.SSs..', 'Assnno', '..oo..'])
  const angle = time * 0.86
  const x = 18 + Math.round(Math.sin(angle) * 8)
  const right = Math.cos(angle) > 0
  const y = 12 + Math.round(Math.sin(time * 2) * 2)
  for (let i = 0; i < (active ? 8 : 2); i++) {
    const rise = Math.floor((time * (active ? 14 : 4) + i * 7) % 19)
    const bx = 6 + ((i * 13) % 22) + Math.round(Math.sin(time * 4 + i))
    if (i % 2) sprite(bx, 22 - rise, ['.I.', 'W.c', '.c.'])
    else box('W', bx, 22 - rise)
  }
  sprite(x - 5, y, right ? fish : fishLeft)
  box('W', 4, 9, 1, 8)
  box('W', 4, 19, 1, 2)
  box('i', 31, 12, 1, 11)
  box('I', 7, 10, 6)
  box('I', 22, 10, 4)
  for (const y of [4, 28]) {
    box('m', 2, y, 32, 3)
    box('y', 3, y, 29)
    box('b', 3, y + 1, 30)
    box('Y', 4, y, 7)
  }
  sprite(12, 1, ['...mmmmmm...', '.mbhhhhhhbm.', 'mboooooooobm'])
}

export function greenhouse({ sprite, box }: Brush, time: number, active: boolean) {
  sprite(15, 0, ['..aa..', '.aYYa.', '..ya..', '.jyyj.'])
  for (let i = 0; i < 7; i++) {
    const x = 15 - i * 2
    box('j', x, i + 4, 36 - 2 * x)
    box('i', x + 2, i + 4, 32 - 2 * x)
    box('f', 17 - i, i + 4, 2)
    box('f', 18 + i, i + 4, 2)
  }
  box('j', 3, 11, 30, 18)
  box('I', 5, 12, 26, 14)
  box('i', 5, 12, 5, 14)
  box('i', 26, 12, 5, 14)
  box('f', 4, 12, 1, 14)
  box('f', 10, 12, 1, 14)
  box('f', 25, 12, 1, 14)
  box('W', 6, 13, 1, 5)
  box('W', 12, 13, 1, 3)
  box('j', 2, 11, 32)
  box('f', 3, 10, 30)
  box('L', 4, 10, 9)
  for (const [x, y] of [
    [6, 19],
    [21, 16],
    [11, 21],
  ]) {
    box('g', x + 4, y + 4, 1, 24 - y)
    sprite(
      x,
      y,
      ['...Rr....', '..RRYr...', '..rYWr...', '...rr..L.', '.Ll...llg', '..lg.ggg.', '...ggg...'],
      x === 21 ? { R: 'Y', r: 'y', Y: 'a' } : undefined,
    )
  }
  sprite(5, 24, ['lgg..Llg.lgg....LgLgg.gglg', 'glgLglgggglglLggglggglglgg', 'GggggGGgggGggGGgggGGggggGG'])
  box('k', 2, 27, 32, 4)
  box('f', 3, 27, 29)
  box('j', 3, 28, 29, 2)
  box('y', 4, 29, 27)
  sprite(16, 27, ['.aa.', 'aYYa', 'ayya', '.AA.'])
  const x = 18 + Math.round(Math.sin(time * 2.6) * (active ? 9 : 1))
  const y = active ? 8 + Math.round(Math.cos(time * 4.1) * 4) : 18
  const open = Math.cos(time * (active ? 23 : 5)) > -0.4
  sprite(
    x - 3,
    y - 2,
    open
      ? ['ur...ru', 'rYuduYr', 'uRrdrRu', '.urdru.', '.r...r.']
      : ['.r...r.', '..YdY..', '..rdr..', '..udu..'],
  )
}
