import type { Rect } from '../world/geometry'
import type { Plan, Wing } from '../world/plan'
import { pixels, type Plot } from './gardenPixels'
import { landscape } from './interiorGarden'
import { boards, rug } from './interiorFloor'
import { alcove, painting, partition, portico, sconce, sunlight, wall, wallShade, windowBay } from './interiorWalls'

export { noise } from './interiorFloor'

function furnishings(p: Plot, wing: Wing, view: Rect) {
  const { x, top, bottom } = wing
  const b = view.y + view.h
  rug(p, x - 274, 19, 548, 36, true, view)
  rug(p, x - 21, top + 25, 42, -top - 32, false, view)
  rug(p, x - 260, 134, 186, 92, false, view)
  rug(p, x + 64, 142, 208, bottom - 184, true, view)
  if (top - 50 <= b && top + 64 >= view.y) {
    for (const u of [-218, -70, 70, 218]) {
      windowBay(p, x + u, top, true)
      sunlight(p, x + u, top)
    }
    for (const u of [-158, 158]) sconce(p, x + u, top - 26)
  }
  if (view.y < 16 && b >= -32) {
    alcove(p, x - 149, -12)
    painting(p, x + 87, -12, false)
    for (const u of [-270, 146, 265]) sconce(p, x + u, -12)
  }
  if (view.y <= 166 && b >= 64) {
    painting(p, x - 222, 84, true)
    alcove(p, x - 124, 84)
    for (const u of [83, 245]) {
      windowBay(p, x + u, 102, false)
      sunlight(p, x + u, 102)
    }
    for (const u of [-267, -67, 126, 209]) sconce(p, x + u, 84)
  }
  if (view.y <= bottom + 12 && b >= bottom - 32) {
    for (const side of [-1, 1]) {
      windowBay(p, x + 126 * side, bottom + 6, false)
      for (const u of [73, 211]) sconce(p, x + u * side, bottom - 12)
    }
  }
}

// 地板从连续的室内轮廓裁切。墙面、光照与阴影可以越过缓存边界。
export function ground(ctx: CanvasRenderingContext2D, plan: Plan, view: Rect) {
  const { x: l, y: t, w, h } = view
  const b = t + h, r = l + w
  const plot = pixels(ctx, false)
  const p: Plot = (ink, x, y, width = 1, height = 1) => {
    if (x < r && y < b && x + width > l && y + height > t) plot(ink, x, y, width, height)
  }
  const indoor = plan.wings.some(a => l >= a.x - 288 && r <= a.x + 288 && t >= a.top && b <= 96)
  if (!indoor) landscape(p, plan, view)
  const wings = plan.wings.filter(a => a.x + 304 >= l && a.x - 304 <= r && a.top - 52 <= b && a.bottom + 20 >= t)
  if (wings.length) {
    ctx.save()
    ctx.beginPath()
    for (const { x, top, bottom } of wings) {
      ctx.rect(x - 288, top, 576, 96 - top)
      ctx.rect(x - 288, 96, 240, bottom - 96)
      ctx.rect(x + 48, 96, 240, bottom - 96)
    }
    ctx.clip()
    boards(pixels(ctx, false), view)
    ctx.restore()
  }

  const walls = plan.walls.filter(a => a.x <= r + 14 && a.x + a.w >= l - 14 && a.y <= b + 50 && a.y + a.h >= t - 14)
  for (const a of walls) if (a.w === 8 || a.h === 12) wallShade(p, a)
  for (const a of walls) if (a.w === 8) partition(p, a)
  for (const a of walls) if (a.h === 12 || a.w === 576 && a.y < 0) wall(p, a, a.h === 8)
  for (const wing of wings) furnishings(p, wing, view)
  for (const d of plan.doors) {
    if (d.y >= t - 10 && d.y <= b + 36 && d.x >= l - 60 && d.x <= r + 60)
      portico(p, d.x, d.y, d.area === 'garden' ? 44 : 24)
  }
}
