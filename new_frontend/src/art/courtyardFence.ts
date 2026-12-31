import type { Campus } from '../world/campus'
import type { Rect } from '../world/geometry'
import { stamp, type Plot } from './gardenPixels'
import { fence } from './gardenWood'

const post = { d: '#734a2b', m: '#a16f43', b: '#c99763', l: '#e4bc80', h: '#f7dc88', g: '#58725a' }

// 侧栏的横木沿纵深缩窄，柱顶保留南栏向阳面的金色。
function sideRail(p: Plot, x: number, y: number) {
  p('#38543a38', x - 2, y - 16, 10, 16)
  p(post.d, x - 2, y - 27, 4, 24)
  p(post.b, x - 1, y - 27, 2, 22)
  p(post.l, x - 2, y - 27, 1, 22)
  stamp(p, post, x - 3, y - 17, [
    '..ll..',
    '.lhhbd',
    'lhhbbd',
    'bbbmmd',
    'lbbbmd',
    'lbdbmd',
    'lbmmmd',
    'lbbmmd',
    'lbbmmd',
    'lbmbmd',
    'lbbmmd',
    'lbdbmd',
    'bbbmmd',
    'bbbmmd',
    'mbbmmd',
    'mmmmdd',
    'dddddd',
  ])
}

function finial(p: Plot, x: number, y: number) {
  p(post.d, x - 4, y - 17, 8, 17)
  p(post.m, x - 3, y - 16, 6, 15)
  p(post.b, x - 3, y - 16, 4, 14)
  p(post.l, x - 3, y - 16, 1, 13)
  stamp(p, post, x - 5, y - 23, [
    '....hh....',
    '...lhhb...',
    '..lhhhbm..',
    '...lbmm...',
    '...gggg...',
    '.glllllgg.',
    'glhhhhhbbg',
    'ggbbbbbmgg',
    '.gggggggg.',
    '..lbbbbm..',
  ])
}

export function boundary(p: Plot, { left, right, north, south }: Campus, view: Rect) {
  const r = view.x + view.w,
    b = view.y + view.h
  for (const x of [left, right]) {
    if (x + 8 < view.x || x - 5 > r) continue
    for (let y = north + 16; y <= south + 8; y += 16) if (y >= view.y - 6 && y < b + 32) sideRail(p, x, y)
  }
  for (const y of [north, south]) {
    if (b < y - 26 || view.y > y + 6) continue
    p('#38543a40', left, y - 4, right - left, 9)
    for (let x = left; x < right; x += 16) {
      if (x + 22 < view.x || x > r + 6) continue
      fence((ink, i, j, w, h) => p(ink, x + 8 + i, y + j, w, h), Math.abs(x / 16))
    }
    for (let x = left; x <= right; x += 96) if (x + 5 >= view.x && x - 5 <= r) finial(p, x, y)
  }
}
