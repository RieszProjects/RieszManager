import { stamp, type Plot } from './gardenPixels'

const oak = {
  k: '#3B2E2A', d: '#523622', s: '#734A2B', m: '#96603C',
  o: '#A16F43', h: '#C99763', g: '#5A7D56', l: '#87A878',
}
const greens = ['#2C3E32', '#38543A', '#466747', '#5A7D56', '#71945B', '#87A878', '#A7C789', '#CBD989']
const foliage = [0, 1, 2].map(i => ({
  d: greens[0], s: greens[i + 1], m: greens[i + 2], g: greens[i + 3],
  l: greens[i + 4], h: greens[i + 5],
}))
const flowers = [
  { d: '#8C3B31', s: '#BC5B4B', p: '#DF8A77', l: '#FFC7A7', w: '#FAF5EA' },
  { d: '#475C6B', s: '#577B97', p: '#85B4CC', l: '#BCE1EC', w: '#FAF5EA' },
  { d: '#82501B', s: '#B87A2E', p: '#E0A94F', l: '#F7DC88', w: '#FAF5EA' },
  { d: '#734A2B', s: '#BFA98A', p: '#DCCCB0', l: '#FAF5EA', w: '#FAF5EA' },
]

function trunk(p: Plot) {
  stamp(p, oak, -16, -38, [
    '..dsd........oosd..........sd...',
    '...sod.......soosd........dsd...',
    '...sood......soosd........msd..d',
    '....shod.....soosd......dosd.dsd',
    '.....smods...smosd.....doossssd.',
    '......smoos..smmsd....shossdd...',
    '.......dshoossmmsd...shoosd.....',
    '.d......dshoommssdd.shomsd......',
    '..smss....dsmomssssshomsk.......',
    '....sossd..dsoomsssoomsk........',
    '.....dshoosssmomssoomsk.........',
    '.......dssmoosomssomssk.........',
    '..........dsoommsomsdsk.........',
    '...........dsmomsomsdd..........',
    '............soommosddk..........',
    '............dhoosmsdd...........',
    '............shomsmsdd...........',
    '............shomsmssd...........',
    '...........shoomssmsd...........',
    '...........shommsdmsd...........',
    '...........shomsdsmsd...........',
    '..........shoosddsmsd...........',
    '..........shomsssmmsd...........',
    '..........shomssommsd...........',
    '..........somssoomssd...........',
    '..........soosommsdsdk..........',
    '..........shmommsdsssdk.........',
    '..........shoomsdssmsdk.........',
    '.........dhoommsdsmmsdk.........',
    '.........shoommsdsomssdk........',
    '........shoomomsdsomsssdd.......',
    '.......shoosmomsdsomssmssd......',
    '.....dshoosshomssdsmsssoosdd....',
    '...dshoomdshomsmdssmssddssosd...',
    '..dsmssddshomsdsmssmsdd..ddd....',
    '...ddd..somsdd..dsmmsdk.........',
    '.......dssd......dsmsd..........',
    '.......dd..........dd...........',
  ])
  stamp(p, oak, -9, -8, ['.ll...', 'g.lg.g', '.gggl.', '..g...'])
}

// 一簇叶的暗面、折面和向阳叶尖共用轮廓，越靠树顶色阶越亮。
const bough = [
  '.......ggl...g......',
  '....llghhlgglg...l..',
  '...ghhllllllggggl...',
  '.lggllggglgglllgm...',
  '..lhglgmlggghlgmggl.',
  '.ggglmgmggglgggmgm..',
  'gglgmmggglggmmmlmmg.',
  '.lmggglgmggmmmgggmms',
  'mgmglggmmmsmgggmmms.',
  '.ggmmmmmgggmmmsmsmsd',
  'smmsmglgggmmsggssds.',
  '.smsmggmmssmgmmsd...',
  '.dsdssmssmmsdssd.s..',
  '...s.ddssssd..d.....',
  '.......d..s.........',
]
const spray = [
  '....h..ll....',
  '..ghlglhlg..l',
  '.llgglhglggl.',
  'hlgglggmglgm.',
  '.ggmgmlggmmmg',
  'mmggglmmsmgs.',
  '.gmmlgmssmsd.',
  '.ssgmssdsd..s',
  '...dsd..d....',
]
const blossom = ['.wl.l.', 'lwplws', '.lhps.', 'lppls.', '.sds..']
const cluster = [
  '..llw.l..', '.lwlplwl.', 'lplpsllpp', 'wlplwlpsp', '.psllpsls', 'lsplsplp.', '.spdspsd.', '...dsd...',
]

// 坐标从冠顶起算。空隙露出分叉，前排细枝垂在大枝前面。
const crown = [
  [7, 20, 0], [22, 22, 0], [38, 21, 0], [49, 25, 0],
  [6, 29, 0], [16, 33, 0], [34, 23, 0], [46, 34, 0],
  [14, 11, 1], [28, 10, 1], [44, 10, 1], [51, 19, 1],
  [1, 25, 1], [13, 23, 1], [26, 24, 1], [41, 23, 1],
  [19, 3, 2], [32, 1, 2], [42, 10, 1], [5, 14, 2],
  [17, 14, 2], [33, 12, 1], [27, 7, 2],
]
const twigs = [
  [1, 35, 1], [13, 37, 0], [18, 42, 0], [38, 33, 0], [54, 39, 0],
  [59, 29, 1], [47, 31, 1], [28, 30, 1], [12, 28, 2], [4, 20, 2],
  [54, 15, 1], [41, 18, 2], [22, 18, 2], [17, 8, 2], [28, 0, 2],
]
const blooms = [
  [31, 3], [21, 9], [46, 12], [8, 17], [29, 16], [53, 21],
  [39, 22], [18, 27], [5, 34], [29, 32], [49, 34], [19, 40],
]
const buds = [
  [59, 29], [39, 6], [18, 15], [24, 13], [34, 20], [50, 15], [59, 24], [45, 25],
  [8, 25], [15, 31], [25, 27], [34, 36], [12, 38], [26, 42], [56, 39],
]

export function tree(p: Plot, v: number, time: number) {
  trunk(p)
  const t = time * 2 + v
  const petals = { ...flowers[v % 4], h: '#F7DC88' }
  for (const [x, y, shade] of crown) stamp(p, foliage[shade], x - 36, y - 76, bough)
  const sway = (x: number, y: number) => Math.round(.68 * Math.sin(t - x * .065 + y * .09))
  for (const [x, y, shade] of twigs) {
    const dx = x === 59 ? 0 : sway(x, y)
    stamp(p, foliage[shade], x - 36 + dx, y - 76, spray)
  }
  const leaves = foliage[2]
  stamp(p, leaves, -34, -61, ['..l..', 'h..gl', '.lg..', '...gm', '.l..g'])
  stamp(p, foliage[0], 24, -31, ['.mg.mg...', 'gsd..mms.', '.s...ds.g', 'g.....d..', '.....m...'])
  stamp(p, foliage[1], -28, -34, ['gglm...', '.ms.gl.', '.s...ms', 'm.....s', '.....m.'])
  stamp(p, leaves, 14, -70, ['....l..', '.lg..gh', '..glm..', 'l..mg..', '....m..'])
  for (const [x, y] of blooms) stamp(p, petals, x - 36 + sway(x, y), y - 76, blossom)
  for (const [x, y] of buds) stamp(p, petals, x - 36 + sway(x, y), y - 76, ['.l.', 'wps', '.d.'])
  for (const offset of [0, 3, 7]) {
    const fall = (time + v + offset) % 9
    if (fall < 4) {
      const x = Math.round(Math.sin(fall * 3) * 3 + fall * 2) + offset * 6 - 24
      const y = Math.floor(fall * 8) - 36
      p(petals.p, x, y, 2)
      p(petals.l, x + Math.round(Math.cos(fall * 6)), y - 1)
    }
  }
}

export function bush(p: Plot, v: number, time: number) {
  const ink = flowers[(v + 1) % 4]
  stamp(p, foliage[0], -12, -15, bough)
  stamp(p, foliage[0], -4, -15, bough)
  stamp(p, foliage[1], -16, -12, spray)
  stamp(p, foliage[1], 3, -11, spray)
  stamp(p, foliage[2], -10, -20, spray)
  stamp(p, foliage[1], 1, -19, spray)
  for (const [x, y] of [[-6, -22], [3, -20], [-13, -17], [6, -13], [-3, -14]]) {
    const dx = Math.round(.63 * Math.sin(time * 2 + v + x * .14))
    stamp(p, ink, x + dx, y, cluster)
  }
  stamp(p, foliage[1], -10, -8, ['...hh...ll', '.glhlg.glg', '..mggmlgm.', '...msgms..'])
}

export function tuft(p: Plot, v: number, time: number) {
  const dx = Math.round(.72 * Math.sin(time * 2.6 + v))
  stamp(p, foliage[0], -6, -6, [
    '.g.....l..g.', '.lg...lg.g..', '..gm.ggmgl.g', 'g.lmgmg.gmg.',
    '.gmgmgmgms..', '...s.sss....',
  ])
  stamp(p, foliage[1], -4 + dx, -9, ['..l......', '..g...lg.', '...g..g..', '...m.m...', '...m.m...'])
  if (v % 3 !== 0) {
    const ink = flowers[v % 4]
    stamp(p, ink, -3 + dx, -9, ['.w.', 'lpl', '.s.'])
    stamp(p, ink, 1 + dx, -8, ['.l.', 'wps', '.s.'])
  }
}
