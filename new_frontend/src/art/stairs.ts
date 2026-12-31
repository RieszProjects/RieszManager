import { stamp, type Plot } from './gardenPixels'

const dark = '#523729', nut = '#734a2b', oak = '#986441', trim = '#c99763', lip = '#ebc48c'
const brass = { k: dark, s: '#985b27', m: '#cf8c36', h: '#f7dc88', l: '#fff6cf' }
const stud = ['..s..', '.mlm.', 'shlhs', '.mhs.', '..s..']

function moulding(p: Plot, x: number, y: number, width: number) {
  p(dark, x, y, width, 4)
  p(trim, x + 1, y + 1, width - 2, 2)
  p(lip, x + 1, y + 1, width - 3)
}

// 每行三位，数字直接刻在黄铜上，避免使用依赖设备字体的文字。
const digits = [
  [7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1],
  [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 2, 2, 2], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7],
]

function crest(p: Plot, level: number) {
  const label = String(level)
  const radius = 6 + label.length * 2
  for (let j = -9; j <= 9; j++) {
    const edge = Math.abs(j)
    const w = radius - Math.max(0, edge - 5)
    p(dark, -w, j - 90, w * 2 + 1)
    if (edge < 9) p(j < 0 ? lip : oak, 1 - w, j - 90, w * 2 - 1)
    if (edge < 8) p(brass.s, 2 - w, j - 90, w * 2 - 3)
    if (edge < 7) p(j < -4 ? brass.l : j < 4 ? brass.h : '#eab354', 3 - w, j - 90, w * 2 - 5)
  }
  for (const side of [-1, 1]) p(brass.s, side * (radius - 4), -90)
  for (let i = 0; i < label.length; i++) {
    const x = 4 * i - label.length * 2 + 1
    digits[Number(label[i])].forEach((bits, row) => {
      for (let col = 0; col < 3; col++) if (bits & (4 >> col)) p('#563421', x + col, row - 92)
    })
  }
}

function lantern(p: Plot, x: number) {
  for (const r of [14, 10, 7]) {
    for (let j = -r; j <= r; j++) {
      const w = Math.round(Math.sqrt(r * r - j * j))
      p('#ffde7038', x - w, -81 + j, w * 2 + 1)
    }
  }
  stamp(p, brass, x - 5, -90, [
    '.....s.....', '....mhs....', '...ssmss...', '..smhhhms..', '.shhlllhhs.',
    '.mhlllllhm.', 'shlllllllhk', 'shlllllllhk', '.mhlllllhm.', '.smhhhhhms.',
    '..ssmmmss..', '....sms....', '..s.mhm.s..', '...mshsm...', '....sms....', '.....s.....',
  ])
}

function surround(p: Plot, level: number) {
  p('#51301e29', -42, -103, 86, 42)
  p(dark, -39, -103, 79, 40)
  p('#426454', -37, -101, 75, 36)
  p('#90a17b', -34, -99, 69)
  // 拱券的下缘向两侧逐段下落，弧下留一段受灯光照亮的灰泥墙。
  for (let i = 0; i <= 33; i++) {
    const y = -95 + Math.round((i / 33) ** 3 * 10)
    for (const x of i ? [-i, i] : [0]) {
      p(brass.h, x, y - 2)
      p(nut, x, y - 1, 1, 3)
      p(trim, x, y, 1, 2)
      p('#d9b68a', x, y + 2, 1, 2)
      p('#f4dfb6', x, y + 4, 1, -71 - y)
    }
  }
  moulding(p, -41, -105, 83)
  p(oak, -34, -71, 69, 8)
  for (let x = -33; x < 33; x += 11) {
    p(nut, x, -70, 10, 6)
    p(trim, x + 1, -69, 8, 5)
    p(oak, x + 1, -69, 8, 4)
  }
  moulding(p, -34, -74, 69)
  for (const side of [-1, 1]) {
    const x = side * 37
    lantern(p, side * 23)
    p(dark, x - 3, -101, 7, 39)
    p(oak, x - 2, -100, 5, 37)
    p(trim, x - 2, -100, 3, 35)
    p(lip, x - 2, -100, 1, 35)
    for (const y of [-100, -68]) moulding(p, x - 4, y, 9)
    stamp(p, brass, x - 2, -94, stud)
    stamp(p, brass, side * 29 - 2, -99, stud)
  }
  crest(p, level)
}

function landing(p: Plot) {
  p(dark, -37, -64, 75, 35)
  for (let i = 0; i < 5; i++) {
    const y = -63 + i * 6
    const joint = (i * 19) % 47 - 25
    p('#af7548', -36, y, 73, 6)
    p(i % 2 ? '#d9a167' : '#dca974', -36, y, 73, 5)
    p(lip, -36, y, 73)
    p(trim, joint, y, 1, 5)
    p(trim, joint + 4, y + 3, 8)
    p('#efbf82', joint + 6, y + 2, 4)
  }
  p('#522d2145', -36, -63, 73, 3)
  p('#522d2125', -36, -60, 73, 3)
  for (const y of [-55, -39]) {
    p(oak, -30, y, 61)
    p('#f8d899', -30, y + 1, 61)
  }
  for (const x of [-30, 30]) p(oak, x, -55, 1, 17)
  for (const x of [-13, 0, 13]) {
    stamp(p, { a: oak, b: lip, c: '#69816a' }, x - 4, -49, [
      '....a....', '..aabaa..', 'aabbcbbaa', '..aabaa..', '....a....',
    ])
  }
  moulding(p, -36, -34, 73)
}

// 上行可见踏板和踢面，下行只露出踏板，越靠井底越窄、越暗。
function flight(p: Plot, x: number, up: boolean) {
  const edges = up ? [-31, -26, -21, -16, -11, -6, 0] : [-31, -28, -24, -19, -13, -7, 0]
  for (let i = 0; i < edges.length - 1; i++) {
    const y = edges[i], h = edges[i + 1] - y
    const face = up ? h - 2 : h - 1
    p(nut, x - 18, y, 37, h)
    p(up ? '#dfab71' : trim, x - 18, y, 37, face)
    p(lip, x - 17, y + face - 1, 35)
    p(trim, x - 15 + i % 2, y + 1, 3)
    p(trim, x + 11 + i % 3, y + 1, 3)
    p('#923e36', x - 10, y, 21, h)
    p('#c36751', x - 9, y, 19, face)
    p('#df8768', x - 9, y + face - 1, 19)
    for (const u of [x - 8, x + 8]) {
      p('#c58550', u, y, 1, h)
      p('#f8cc80', u, y, 1, face)
    }
    if (!up) p(['#282234d9', '#30263cbb', '#33294296', '#3c2b4370', '#43293e45', '#43293e24'][i], x - 18, y, 37, h)
  }
  const arrow = [
    '.....h.....', '....hlh....', '...hlllh...', '..hllhllh..', '.hllhlhllh.',
    'hll.hlh.llh', '.h..hlh..h.', '....hlh....', '....hlh....', '....hhh....',
  ]
  if (!up) arrow.reverse()
  for (const y of [-17, -18]) {
    stamp(p, y === -17 ? { h: dark, l: dark } : brass, x - 5, y, arrow)
  }
}

function bookcase(p: Plot, x: number) {
  p(dark, x - 16, -33, 33, 33)
  p(oak, x - 15, -32, 31, 31)
  p('#483025', x - 13, -30, 27, 26)
  const cloth = ['#769983', '#c3654c', '#d49b56', '#677f91', '#b78065']
  for (const row of [0, 1]) {
    const y = -18 + row * 13
    for (let i = 0; i < 8; i++) {
      const u = x - 12 + i * 3, h = 6 + (i * 3 + row) % 4
      p(cloth[(i + row * 3) % 5], u, y - h, 2, h)
      p(lip, u, y - h + 1, 2)
      p('#ffdea14d', u, y - 2, 2)
    }
    moulding(p, x - 15, y, 31)
  }
  moulding(p, x - 16, -33, 33)
  const leaf = { d: '#395441', g: '#60825b', m: '#94b778', l: '#d3db89' }
  for (const side of [-1, 1]) {
    const u = x + side * 9
    p(nut, u - 4, -38, 9, 5)
    p('#bd674d', u - 3, -37, 7, 4)
    p(lip, u - 3, -37, 3)
    for (const [dx, dy] of [[-4, -42], [0, -45], [4, -42], [2, -39], [6, -36], [5, -32], [7, -29]]) {
      stamp(p, leaf, u + dx * side - 3, dy, [
        '.dggd..', 'dmlmggd', 'glmgggd', 'gmgddg.', 'ggd..d.', '.d.....',
      ])
    }
  }
}

function post(p: Plot, x: number, foot: number) {
  p(dark, x - 3, foot - 16, 7, 16)
  p(oak, x - 2, foot - 14, 5, 13)
  p(trim, x - 2, foot - 14, 3, 11)
  p(lip, x - 2, foot - 14, 1, 11)
  moulding(p, x - 4, foot - 4, 9)
  moulding(p, x - 4, foot - 17, 9)
  stamp(p, brass, x - 3, foot - 24, [
    '..sss..', '.shhms.', 'shllhmk', 'shhhmmk', 'smmmmsk', '.skkks.', '.shhms.',
  ])
}

function rail(p: Plot, side: number) {
  // 外扶手从平台两侧向外展开。中间一段较短，给横向过道留出空隙。
  const start = side ? -64 : -19
  const at = (y: number) => side * (34 + Math.floor((y + 64) / 12))
  for (let y = start; y < 0; y++) {
    const x = at(y)
    p('#47292440', x - 4, y, 10)
    p(dark, x - 2, y, 5)
    p(oak, x - 1, y, 3)
  }
  for (let y = start; y < -10; y += 8) {
    const x = at(y)
    p(nut, x - 3, y - 1, 7, 2)
    p(trim, x - 2, y - 1, 5)
  }
  for (let y = start; y < 0; y++) {
    const x = at(y)
    p(dark, x - 2, y - 12, 5)
    p(trim, x - 1, y - 12, 3)
    p(lip, x - 1, y - 12)
  }
  if (side) {
    post(p, at(start), start + 4)
    moulding(p, at(-33) - 3, -45, 7)
    stamp(p, brass, at(-33) - 2, -45, stud)
  } else {
    moulding(p, -3, -32, 7)
  }
  post(p, at(0), 2)
}

/** 局部原点在最下一级的正中，楼层从 1 起算。平台通行线为 y = -38。 */
export function drawStairs(p: Plot, x: number, y: number, level: number, total: number) {
  const local: Plot = (ink, u, v, w, h) => p(ink, x + u, y + v, w, h)
  for (const u of [-39, 0, 39]) {
    local('#3b2e2a24', u - 5, 1, 12, 4)
    local('#3b2e2a24', u - 4, 2, 10, 2)
  }
  local('#3b2e2a14', -44, -64, 91, 68)
  local('#3b2e2a23', -42, -64, 87, 67)
  local('#3b2e2a42', -40, -64, 82, 65)
  surround(local, level)
  landing(local)
  if (level > 1) flight(local, -18, false)
  else bookcase(local, -18)
  if (level < total) flight(local, 18, true)
  else bookcase(local, 18)
  for (const side of [-1, 0, 1]) rail(local, side)
}
