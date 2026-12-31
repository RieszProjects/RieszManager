import { arcade } from './arcade'
import type { Rect } from '../world/geometry'
import { wallHeight, type Wall, type Scene, type Wing } from '../world/plan'
import { pixels, type Plot } from './gardenPixels'
import { banner, inlay } from './insignia'
import { exterior, awning, facade } from './exterior'
import { landscape, meadow } from './interiorGarden'
import { boards, rug } from './interiorFloor'
import {
  alcove,
  painting,
  partition,
  portico,
  sconce,
  sunlight,
  wall,
  wallShade,
  windowBay,
} from './interiorWalls'
import { decor, type Decor } from './decor'
import { drawStairs } from './stairs'
import { drawPortrait } from './curios'
import { pavement } from './pavement'
import { studioRugs } from './studioRugs'

export { noise } from './interiorFloor'

function furnishings(p: Plot, w: Wing, view: Rect, theme: Decor) {
  const { x, top, bottom, level } = w
  const b = view.y + view.h
  const stairs = w.total > 1
  studioRugs(p, w, view, theme)
  if (level === 1) {
    rug(p, x - 274, 19, 548, 36, true, view, theme)
    rug(p, x - 260, 132, 186, 46, false, view, theme)
    rug(p, x - 250, 262, 164, 106, true, view, theme)
    rug(p, x + 64, 142, 208, bottom - 184, true, view, theme)
  } else {
    rug(p, x - 270, w.west + 32, 103, -w.west - 54, true, view, theme)
  }
  for (const [u, roof] of [
    [-218, w.west],
    [-78, top],
    [78, top],
    [218, w.east],
  ]) {
    if (roof - 50 > b || roof + 64 < view.y) continue
    windowBay(p, x + u, roof, true, theme)
    sunlight(p, x + u, roof)
  }
  if (top - 50 <= b && top + 72 >= view.y) {
    if (stairs) drawStairs(p, x, top + 64, level, w.total)
    else banner(p, x, top, w.seed, theme)
    for (const u of [-135, 135]) sconce(p, x + u, top - 26)
  }
  if (view.y < 16 && b >= -32) {
    if (level === 1) {
      inlay(p, x, -13, w.seed)
      alcove(p, x - 169, -12)
      if (w.seed % 2) painting(p, x + 78, -12, false, theme)
      else drawPortrait(p, x + 80, -12, w.seed >>> 12)
      for (const u of [-47, 141]) sconce(p, x + u, -12)
    } else {
      for (const u of [-215, -58, 58, 215]) windowBay(p, x + u, 6, false, theme)
    }
  }
  if (level > 1) return
  if (view.y < 226 && b > 186) {
    painting(p, x - 112, 205, false, theme)
    sconce(p, x - 67, 205)
  }
  if (view.y <= 166 && b >= 64) {
    painting(p, x - 218, 84, true, theme)
    alcove(p, x - 124, 84)
    for (const u of [83, 245]) {
      windowBay(p, x + u, 102, false, theme, true)
    }
    for (const u of [-67, 126, 209]) sconce(p, x + u, 84)
  }
  if (view.y <= bottom + 12 && b >= bottom - 32) {
    for (const side of [-1, 1]) {
      windowBay(p, x + 126 * side, bottom + 6, false, theme)
    }
  }
}

const hall = decor(0, 1)

function roomFloor(ctx: CanvasRenderingContext2D, w: Wing, view: Rect, theme: Decor) {
  const { x, west, top, east, bottom } = w
  ctx.save()
  ctx.beginPath()
  ctx.rect(x - 288, west, 136, -west)
  ctx.rect(x + 152, east, 136, -east)
  if (w.level === 1) {
    ctx.rect(x - 288, 96, 240, bottom - 96)
    ctx.rect(x + 48, 96, 240, bottom - 96)
  }
  ctx.clip()
  boards(pixels(ctx, false), view, theme)
  ctx.restore()
  // All connected galleries share the same planks, including grain and joints.
  if (w.level === 1 && view.y < 96 && view.y + view.h > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x - 288, 0, 576, 96)
    ctx.clip()
    boards(pixels(ctx, false), view, hall)
    ctx.restore()
  }
  if (view.y < 0 && view.x < x + 152 && view.x + view.w > x - 152) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x - 152, top, 304, -top)
    ctx.clip()
    pavement(pixels(ctx, false), view, theme, w.seed % 6)
    ctx.restore()
  }
}

// Vertical posts meeting a transverse wall on its near side rise from the
// floor to the cornice. The far ends of the same posts stay behind the wall.
function join(p: Plot, a: Rect, walls: Rect[], theme: Decor) {
  const beam = walls.find((b) => b.h === 12 && b.y <= a.y && b.y + b.h > a.y && a.x < b.x + b.w && a.x + a.w > b.x)
  if (!beam) return
  const top = beam.y + beam.h - wallHeight
  partition(p, { ...a, y: top, h: a.y - top + 12 }, theme, false)
}

function store(p: Plot, scene: Scene, view: Rect) {
  const { x, y } = scene.shop
  if (x + 156 < view.x || x - 156 > view.x + view.w || y - 44 > view.y + view.h || y + 188 < view.y) return
  const theme = decor(2, 1)
  const paint: Plot = (ink, u, v, w = 1, h = 1) => {
    const l = Math.max(x - 144, u),
      t = Math.max(y - 20, v)
    if (l < x + 144 && t < y + 176 && u + w > l && v + h > t)
      p(ink, l, t, Math.min(x + 144, u + w) - l, Math.min(y + 176, v + h) - t)
  }
  boards(paint, { x: x - 144, y: y - 20, w: 288, h: 196 }, theme)
  rug(p, x - 42, y + 10, 85, 75, false, view, theme)
  rug(p, x + 6, y + 95, 117, 45, true, view, theme)
}

export function ground(ctx: CanvasRenderingContext2D, plan: Scene, view: Rect) {
  const { x: l, y: t, w, h } = view,
    b = t + h,
    r = l + w
  const plot = pixels(ctx, false)
  const p: Plot = (ink, x, y, width = 1, height = 1) => {
    if (x < r && y < b && x + width > l && y + height > t) plot(ink, x, y, width, height)
  }
  const wings = plan.wings.filter(
    (a) =>
      a.x + 304 >= l && a.x - 304 <= r && a.y + Math.min(a.west, a.east) - 52 <= b && a.y + a.bottom + 20 >= t,
  )
  const themes = new Map<Wing, Decor>()
  function style(wing: Wing) {
    let theme = themes.get(wing)
    if (!theme) themes.set(wing, (theme = decor(wing.seed, wing.level)))
    return theme
  }
  const shopTheme = decor(2, 1)
  const forWall = (a: Wall) => (a.wing ? style(a.wing) : shopTheme)
  const indoor = wings.some(
    (a) => l >= a.x - 288 && r <= a.x + 288 && t >= a.y + a.top && b <= a.y + (a.level === 1 ? 96 : 0),
  )
  if (!indoor) {
    if (plan.level === 1) landscape(p, plan, view)
    else {
      meadow(p, view, [], 0)
      const { y } = plan.wings[0]
      exterior((ink, u, v, w, h) => p(ink, u, v + y, w, h), plan, { ...view, y: t - y })
    }
  }
  for (const a of wings) {
    ctx.save()
    ctx.translate(0, a.y)
    roomFloor(ctx, a, { ...view, y: t - a.y }, style(a))
    ctx.restore()
  }
  if (plan.level === 1) store(p, plan, view)
  const walls = plan.walls.filter(
    (a) => a.x <= r + 14 && a.x + a.w >= l - 14 && a.y <= b + 50 && a.y + a.h >= t - 14,
  )
  for (const a of walls) if (a.w === 8 || a.h === 12) wallShade(p, a)
  for (const a of walls) if (a.w === 8) partition(p, a, forWall(a))
  for (const a of walls)
    if (a.h === 12 || a.h === 8) {
      if (a.outer) facade(p, a, wallHeight)
      else wall(p, a, a.h === 8, forWall(a))
    }
  for (const a of walls) if (a.w === 8) join(p, a, walls, forWall(a))
  for (const a of wings)
    furnishings((ink, u, v, w, h) => p(ink, u, v + a.y, w, h), a, { ...view, y: t - a.y }, style(a))
  for (const d of plan.doors)
    if (d.y >= t - 10 && d.y <= b + 36 && d.x >= l - 60 && d.x <= r + 60)
      portico(p, d.x, d.y, d.area === 'garden' ? 44 : 24)
  for (const door of plan.portals)
    if (door.x >= l - 18 && door.x <= r + 18 && door.y >= t - 64 && door.y <= b + 74) arcade(p, door)
  if (plan.level === 1 && plan.shop.y - 42 < b && plan.shop.y + 180 > t) {
    const { x, y } = plan.shop
    for (const side of [-1, 1]) {
      sconce(p, x + side * 48, y - 12)
      windowBay(p, x + side * 85, y + 176, false, decor(2, 1))
    }
    awning(p, x, y)
  }
}
