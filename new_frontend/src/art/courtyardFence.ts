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

export function boundary(p: Plot, left: number, right: number, south: number, view: Rect) {
  const r = view.x + view.w,
    b = view.y + view.h
  if (b < south - 242 || view.y > south + 5) return
  for (const x of [left + 10, right - 10]) {
    if (x + 8 < view.x || x - 5 > r) continue
    for (let y = south - 208; y <= south; y += 16) sideRail(p, x, y)
  }
  if (b < south - 23) return
  const mid = (left + right) / 2
  p('#38543a40', left, south - 4, mid - left - 24, 9)
  p('#38543a40', mid + 24, south - 4, right - mid - 24, 9)
  for (let x = Math.max(left, Math.floor(view.x / 16) * 16); x < Math.min(right, r); x += 16) {
    if (Math.abs(x + 8 - mid) <= 24) continue
    fence((ink, i, j, w, h) => p(ink, x + 8 + i, south + j, w, h), Math.abs(x / 16))
  }
  for (let x = left; x <= right; x += 96) {
    if (x === mid) continue
    if (x + 5 >= view.x && x - 5 <= r) finial(p, x, south)
  }
}
