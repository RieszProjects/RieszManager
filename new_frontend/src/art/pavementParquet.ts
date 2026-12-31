import type { Decor } from './decor'
import type { Plot } from './gardenPixels'
import { noise } from './interiorFloor'
import type { Rect } from '../world/geometry'

// 沿两条木纹方向各走一步，屏幕上分别移动 (2, 1) 和 (-2, 1)。
// 两块板的短边交替抵住长边，横向每两块板长、纵向每两块板宽重复。
const length = 16, width = 6
const pitch = 4 * length, rise = 2 * width

function slat(p: Plot, x: number, y: number, side: number, theme: Decor) {
  const { tones } = theme.floor
  const n = noise(x + theme.variation, y)
  const face = tones[Math.floor((n + (side > 0 ? 0 : 1)) * tones.length / 2)]
  // 每条扫描线与四边相交，边缘留半步作拼缝。第二块板左右镜像。
  for (let j = 0; j < length + width - 1; j++) {
    const left = Math.max(-2 * j, 2 * j + 4 - 4 * width)
    const right = Math.min(2 * j, 4 * length - 4 - 2 * j)
    p(face, x + (side > 0 ? left : -right) - 1, y + j, right - left + 2)
  }
  const grain = noise(y - 7, x)
  if (grain < .3) return
  const start = 1 + Math.floor(grain * 7)
  const v = 2 + Math.floor(n * 3)
  for (let i = start; i < start + 4 + Math.floor(n * 4); i++) {
    p(grain > .67 ? '#88411e14' : '#fff3bf36', x + side * 2 * (i - v) - 1, y + i + v, 2)
  }
}

export function parquet(p: Plot, view: Rect, theme: Decor) {
  p(theme.floor.seam, view.x, view.y, view.w, view.h)
  // 以左板顶点定位整对木板，向左和向上各多取足以覆盖视口的板对。
  const firstX = Math.floor((view.x - pitch) / pitch) * pitch
  const firstY = Math.floor((view.y - length - rise) / rise) * rise
  for (let y = firstY; y < view.y + view.h; y += rise) {
    for (let x = firstX; x < view.x + view.w + 2 * width; x += pitch) {
      slat(p, x, y, 1, theme)
      slat(p, x + pitch - 2 * width, y + width, -1, theme)
    }
  }
}
