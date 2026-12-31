import type { Point } from '../world/geometry'
import { wallHeight, type Item, type Scene, type Wall } from '../world/plan'
import { isCounter, targetHeight } from '../world/targets'
import { skylineHeight } from './workshopRoofs'
import { ground } from './interior'
import { pixels } from './gardenPixels'

// Lower the entire bay, including the trim that projects into a door.
// Its new sill lies exactly on the solid footprint, below the visitor's feet.
const strips = new WeakMap<Wall, { canvas: HTMLCanvasElement; x: number; y: number }>()

function lowWall(scene: Scene, wall: Wall, height: number) {
  const found = strips.get(wall)
  if (found) return found
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const { x, y, w, h } = wall
  const arch = 16
  const edge = (u: number, side: number) => {
    const d = scene.doors.find((d) => d.y === y + 6 && Math.abs(d.x + side * d.half - u) <= 4)
    if (!d) return 0
    const extra = Math.abs(d.x + side * d.half - u)
    return extra + (d.y === wall.wing?.y && wall.wing.theme !== 6 ? arch : 1)
  }
  const left = edge(x, 1),
    right = edge(x + w, -1)
  const view = { x: x - left, y: y - height, w: w + left + right, h: height + h }
  canvas.width = view.w
  canvas.height = view.h
  ctx.translate(-view.x, -view.y)
  ground(ctx, scene, view, true)
  // Only the curves at the top of a door project into the opening.
  // Leave the flush threshold and its woven emblem on the floor.
  if (left === arch) ctx.clearRect(x - left, y - 12, left - 2, 12 + h)
  if (right === arch) ctx.clearRect(x + w + 2, y - 12, right - 2, 12 + h)
  const p = pixels(ctx, false)
  const stone = wall.outer || h === 8
  const dark = stone ? '#394347' : '#553521'
  const rim = stone ? '#788e83' : '#a36b41'
  const light = stone ? '#c8cbb4' : '#efc283'
  p('#37281b22', x, y - 2, w, 2)
  p(dark, x, y, w, h)
  p(rim, x + 1, y + 1, w - 2, h - 2)
  p(light, x + 1, y + 1, w - 2, 2)
  p('#3e271f5c', x + 1, y + h - 4, w - 2, 3)
  for (const u of [x, x + w - 10]) {
    p(dark, u, y, 10, h)
    p(rim, u + 1, y + 1, 8, h - 3)
    p(light, u + 1, y + 1, 8, 2)
    p('#ffde94', u + 4, y + 3, 2, 2)
  }
  const strip = { canvas, x: view.x, y: view.y }
  strips.set(wall, strip)
  return strip
}

export function revealPassage(
  c: CanvasRenderingContext2D,
  scene: Scene,
  hero: Point | undefined,
  people: Point[],
  companion?: Point,
) {
  const bodies = hero ? [hero, ...people] : [...people]
  if (companion) bodies.push(companion)
  c.save()
  for (const wall of scene.walls) {
    if (wall.h !== 12 && wall.h !== 8) continue
    const roof = wall.h === 8 && wall.wing?.x === wall.x + wall.w / 2 && wall.wing.theme !== 6
    const height = roof ? skylineHeight : wall.h === 8 ? 42 : 36
    let amount = 0
    for (const a of bodies) {
      const gap = wall.y - a.y
      if (gap >= height + 6 || gap < -6) continue
      const offset = Math.max(wall.x - a.x, a.x - wall.x - wall.w, 0)
      // Trigger against the face of the wall, not the tallest finial
      // in the cached strip. A passer-by in the next aisle stays clear.
      const high = roof && Math.abs(wall.x + wall.w / 2 - a.x) < 110
      const rise = wall.h === 12 ? wallHeight - wall.h : high ? height - wall.h : 41
      const reach = !wall.wing && Math.abs(a.x - scene.shop.x) > 144 ? 9 : 20
      const top = a === companion ? height : rise
      const fade = Math.min(1, (top + 6 - gap) / 11, (reach - offset) / 11, (gap + 6) / 7)
      amount = Math.max(amount, fade)
    }
    if (!amount) continue
    const strip = lowWall(scene, wall, height)
    c.globalAlpha = amount
    c.drawImage(strip.canvas, strip.x, strip.y)
  }
  c.restore()
}

// Items are depth sorted. Only fade an object in front if its silhouette
// extends up into the player. Keep the rim opaque until they pass behind it.
export function foregroundAlpha(a: Item, hero: Point) {
  const gap = a.y - hero.y
  if (gap <= 0 || Math.abs(a.x - hero.x) >= a.width / 2 + 8) return 1
  if (
    !isCounter(a) &&
    ![
      'tree',
      'bamboo',
      'bookcase',
      'board',
      'presentation',
      'curio',
      'clock',
      'lamp',
      'plant',
      'fountain',
      'sofa',
    ].includes(a.kind)
  )
    return 1
  const height = a.kind === 'tree' ? 65 : a.kind === 'bamboo' ? 51 : targetHeight(a)
  const depth = Math.min(1, (height - gap + 3) / 13, (a.width / 2 + 8 - Math.abs(a.x - hero.x)) / 11)
  return 1 - Math.max(0, depth) * 0.65
}
