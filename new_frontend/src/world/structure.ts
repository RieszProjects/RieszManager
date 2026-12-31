import type { Area, Scene, Wing } from './plan'

// Door trim, collision and sliding all use the same clear opening.
function opening(scene: Scene, x: number, y: number, project: string, area: Area) {
  const half = area === 'garden' ? 44 : 24
  scene.doors.push({ x, y, project, area, half })
  for (const side of [-1, 1]) scene.floor.add({ x: x + side * (half + 2) - 6, y: y - 6, w: 12, h: 12 })
}

export function walls(scene: Scene, wing: Wing) {
  const { x, top, east, west, level } = wing
  function wall(u: number, y: number, w: number, h: number, exterior = false) {
    const b = { wing, x: x + u, y: wing.y + y, w, h, outer: h === 12 && (level > 1 || exterior) }
    scene.walls.push(b)
    scene.floor.add(b)
  }
  function door(u: number, y: number, area: Area) {
    opening(scene, x + u, wing.y + y, wing.project.id, area)
  }
  wall(-288, west - 8, 136, 8)
  wall(-152, top - 8, 304, 8)
  wall(152, east - 8, 136, 8)
  wall(-288, west, 8, -west)
  wall(280, east, 8, -east)
  for (const u of [-152, 152]) {
    const roof = u < 0 ? west : east
    wall(u - 4, Math.min(roof, top), 8, -112 - Math.min(roof, top))
    wall(u - 4, -72, 8, 72)
  }
  if (level > 1) {
    wall(-288, -6, 576, 12)
    return
  }
  let start = -288
  for (const [u, area] of [
    [-224, 'archive'],
    [0, 'work'],
    [224, 'study'],
  ] as const) {
    wall(start, -6, u - 24 - start, 12)
    door(u, 0, area)
    start = u + 24
  }
  wall(start, -6, 288 - start, 12)
  for (const side of [-1, 1]) {
    const u = side * 168
    const bay = wing.bays.find((b) => b.x === x + u)
    if (!bay) {
      wall(u - 120, 90, 240, 12, true)
      continue
    }
    const left = u - 120
    for (const edge of [left, left + 232]) wall(edge, 96, 8, bay.bottom - 96)
    wall(left, 90, 96, 12)
    wall(u + 24, 90, 96, 12)
    door(u, 96, bay.kind)
    wall(left, bay.bottom - 6, 240, 12, true)
    if (bay.kind === 'lobby') {
      wall(left, 210, 96, 12)
      wall(u + 24, 210, 96, 12)
      door(u, 216, 'meeting')
    }
  }
  door(0, 96, 'garden')
  const row = scene.campus.rows[wing.lot.row - scene.campus.rows[0].index]
  for (const side of [-1, 1]) {
    if (row.wings.some((other) => other.x === wing.x + 576 * side)) continue
    const x = wing.x + 288 * side,
      y = wing.y + 40
    scene.portals.push({ x, y, side })
    scene.floor.add({ x: x - 6, y: wing.y, w: 12, h: 14 })
    scene.floor.add({ x: x - 6, y: y + 28, w: 12, h: 28 })
  }
}

export function shopWalls(scene: Scene) {
  const { x, y } = scene.shop
  function wall(u: number, v: number, w: number, h: number) {
    const b = { x: x + u, y: y + v, w, h, outer: v === 170 }
    scene.walls.push(b)
    scene.floor.add(b)
  }
  wall(-144, -6, 120, 12)
  wall(24, -6, 120, 12)
  wall(-144, 0, 8, 176)
  wall(136, 0, 8, 176)
  wall(-144, 170, 288, 12)
  opening(scene, x, y, '', 'shop')
}
