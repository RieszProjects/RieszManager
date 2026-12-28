import { stamp, type Plot } from './gardenPixels'

const stone = {
  k: '#475C6B', d: '#6F8796', a: '#9B9790', m: '#BFA98A', b: '#DCCCB0',
  c: '#EFE5D1', w: '#FAF5EA', s: '#82501B', g: '#E0A94F', h: '#F7DC88',
}
const water = ['#477487', '#6CA4B5', '#88C3CB', '#A7D3DE', '#DFF2F5']
const pool = [10, 16, 20, 23, 26, 28, 29, 30, 31, 32, 32, 32, 32, 31, 30, 29, 28, 26, 23, 20, 16, 10]
const bowl = [6, 10, 13, 15, 16, 16, 15, 13, 10, 6]
const cup = [4, 7, 8, 8, 7, 4]

// 每行半宽决定椭圆轮廓。侧壁自下向上收拢，压住下层的水柱。
function basin(p: Plot, rim: number[], top: number, depth: number, t: number) {
  const size = rim.length
  const r = rim[Math.floor(size / 2)]
  for (let i = 0; i < size; i++) {
    const x = rim[i]
    p(stone.k, -x, top + i, 2 * x, depth + 1)
  }
  // 先铺完整轮廓，再画石壁。曲面上的光带沿竖直方向连续。
  for (let i = 0; i < size; i++) {
    const x = rim[i]
    const y = top + i
    p(stone.a, 1 - x, y, 2 * x - 2, depth)
    p(stone.m, 1 - x, y, x + Math.floor(x / 2), depth - 1)
    if (x > 6) p(stone.b, 2 - x, y, Math.ceil(x / 2), depth - 1)
  }
  p(stone.c, 1 - rim[0], top, rim[0] * 2 - 2)
  for (let i = 1; i < size; i++) {
    const x = rim[i]
    const y = top + i
    p(stone.b, 1 - x, y, 2 * x - 2)
    p(stone.c, 1 - x, y, x + Math.floor(x / 2))
    if (i > size / 2) p(stone.w, 1 - x, y, x - 2)
  }
  const edge = r === 32 ? 3 : r === 16 ? 2 : 1
  for (let i = edge; i < size - edge; i++) {
    const x = Math.min(rim[i - edge + 1], rim[i + edge - 1]) - edge - 1
    const y = top + i
    p(water[0], -x, y, x * 2)
    if (i > edge) {
      p(water[1], 1 - x, y, x * 2 - 2)
      if (i >= size / 2) p(water[2], 1 - x, y, x * 2 - 3)
      const glint = Math.round(Math.sin(i * 4 + t * 3) * (x - 3))
      p(water[3], glint - 2, y, 4)
    }
  }
}

function arc(p: Plot, t: number, x: number, y: number, dx: number, dy: number, rise: number) {
  const n = dy + 2 * rise + Math.abs(dx)
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const px = x + Math.round(dx * u)
    const py = y + Math.round(dy * u * u - 4 * rise * u * (1 - u))
    const light = Math.cos(u * 21 - t * 16 + x) // 水珠的亮边随水流下落
    p(water[2], px, py, 2)
    if (light > -.55) p(water[light > .23 ? 4 : 3], px, py)
  }
  const phase = (t * 2 + Math.abs(dx) * .3) % 1
  const ripple = 1 + Math.floor(phase * 3)
  p(water[4], x + dx - ripple, y + dy, 2)
  p(water[3], x + dx + ripple, y + dy, 2)
  p(water[4], x + dx + Math.round(phase * 3), y + dy - Math.round(9 * phase * (1 - phase)))
}

export function fountain(p: Plot, _v: number, t: number) {
  basin(p, pool, -26, 4, t)
  for (const [x, y] of [[-23, -7], [-12, -5], [0, -4], [12, -5], [23, -7]]) {
    p(stone.d, x, y, 1, 3)
    p(stone.c, x + 1, y + 1, 1, 2)
    p(stone.m, x + Math.sign(x), y - 1)
  }
  stamp(p, stone, -10, -31, [
    '......kccccadk......', '.....dcbmbbmadk.....', '......awmcmadk......',
    '.......wmcmak.......', '.......cmcmak.......', '.......cbmbak.......',
    '.......cmbmak.......', '......dcbmbmad......', '.....acwcbmmbad.....',
    '....acwwcbmbbaad....', '...amcccbmbbmaadd...', '..acmbbbmbmmaadaad..',
    '.dcwwccccbbbbbbmaad.', 'dcwcbbbbbbbbbbbmmaad', 'dmbmcccbbbbbbmmmaadk',
    '.daabmmmmmmmaaaaddk.', '...ddaaaaaaaaaddk...', '......dddddddk......',
  ])
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (12 + i * 3)
      const y = -18 + Math.round(Math.sin(t * 3 + i) * 2)
      p(water[3], x, y, 3)
      p(water[4], x - 2, y + 1)
    }
  }
  p(water[3], -7, -14, 5)
  p(water[4], -3, -13, 7)
  basin(p, bowl, -38, 4, t)
  stamp(p, stone, -5, -45, [
    '.dbbbbaad.', '..ambmad..', '..acbmmd..', '...cbad...', '...cbad...',
    '...cbad...', '...cbad...', '..acbbad..', '.acwcbmad.', 'dcbwcbmmad',
    '.ammbbaad.', '...ddad...',
  ])
  basin(p, cup, -48, 3, t)
  stamp(p, stone, -3, -52, ['..hs..', '.whgs.', 'whgggs', 'ghggss', '.sgss.', '.hggs.', 'ggggss'])
  for (const dir of [-1, 1]) {
    arc(p, t, -1, -52, dir * 5, 7, 8 + Math.round(Math.sin(t * 6)))
    arc(p, t, dir * 6 - 1, -45, dir * 5, 12, 1)
    arc(p, t, dir * 14 - 1, -33, dir * 9, 18, 3)
    arc(p, t, dir * 9 - 1, -30, dir * 5, 18, 1)
    arc(p, t, dir * 4 - 1, -29, dir * 2, 19, 0)
  }
  const height = 6 + Math.round(2 * Math.cos(t * 7))
  p(water[3], -1, -52 - height, 2, height)
  p(water[4], -1, -52 - height, 1, height - 2)
}
