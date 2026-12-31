import { pixels, type Plot } from '../art/gardenPixels'
import type { Point } from '../world/geometry'
import type { Plan, Wing } from '../world/plan'
import { noise } from '../art/interiorFloor'

export function courtSpan(plan: Plan, w: Wing) {
  const { projects, tea, lobby } = w.common
  const left = plan.byProject.get(projects[0])!.x
  const right = plan.byProject.get(projects.at(-1)!)!.x
  return {
    left: left - 276,
    right: right + 276,
    top: w.y - 285,
    bottom: w.y + Math.max(tea.bottom, lobby.bottom) + 8,
  }
}

// A continuous strip of coloured paving joins the doors served by the
// same reception desk. A break in the strip marks the next courtyard.
export function gallery(p: Plot, plan: Plan, origin: Point, k: number) {
  for (const w of plan.wings) {
    if (w.common.projects[0] !== w.project.id) continue
    const { left, right } = courtSpan(plan, w)
    const x = Math.round((left - origin.x) * k),
      y = Math.round((w.y + 44 - origin.y) * k)
    const length = Math.round((right - left) * k),
      height = Math.max(1, Math.round(22 * k))
    const ink = ['#9e5c43', '#487568', '#85627b', '#486584'][
      Math.abs(Math.floor(w.lot.column / 2) + w.lot.row) % 4
    ]
    p(ink, x, y, length, height)
    for (const bay of [w.common.lobby, w.common.tea]) {
      const u = Math.round((bay.x - origin.x) * k)
      p(ink, u - height, y, height * 2, Math.ceil(62 * k))
      if (height > 1) p('#ffdc89', u - 1, y + 1, 2, 2)
    }
    if (height > 1)
      for (const id of w.common.projects) {
        const u = Math.round((plan.byProject.get(id)!.x - origin.x) * k)
        p(ink, u - height, y - Math.round(41 * k), height * 2, Math.round(41 * k))
        p('#ffdc89', u - 1, y + 1, 2, 2)
      }
  }
}

// At a few pixels per roof, resampling windows and tiles produces
// speckles. Paint the courtyards directly at the overview resolution.
export function distantCourts(canvas: HTMLCanvasElement, plan: Plan, origin: Point, k: number) {
  const p = pixels(canvas.getContext('2d')!, false)
  const X = (x: number) => Math.round((x - origin.x) * k),
    Y = (y: number) => Math.round((y - origin.y) * k)
  const { campus, shop, court } = plan
  const { width, height } = canvas
  p('#436553', 0, 0, width, height)
  p('#a7bf84', 2, 2, width - 4, height - 4)
  for (let i = 2; i < width - 3; i += 4)
    for (const v of [1, height - 3]) p(i % 3 ? '#63804f' : '#8c9c57', i, v, 3, 2)
  const road = Math.max(1, Math.round(40 * k))
  for (const row of campus.rows) {
    p('#f7ebbf', 2, Y(row.path), width - 4, road)
    p('#fff0c6', 2, Y(row.y + 40), width - 4, road)
  }
  for (const x of campus.lanes)
    p('#f7ebbf', X(x), Y(campus.rows[0].y + 40), road, Y(campus.rows.at(-1)!.path) - Y(campus.rows[0].y + 40))
  for (const w of plan.wings) {
    if (w.common.projects[0] !== w.project.id) continue
    const { left, right, top, bottom } = courtSpan(plan, w)
    const x = X(left),
      y = Y(top),
      span = X(right) - x,
      h = Y(bottom) - y
    p('#7d885a', x, y + 1, span, h)
    p('#f3dfad', x, y, span, h)
    p('#d4d696', x + 1, Y(w.y + 94), span - 2, Math.max(1, Y(bottom) - Y(w.y + 94) - 1))
  }
  for (const pool of plan.pools) {
    const x = X(pool.x),
      y = Y(pool.y)
    const rx = Math.max(1, Math.round(pool.width * k)),
      ry = Math.max(1, Math.round(pool.depth * k))
    p('#72aba2', x - rx, y - ry + 1, 2 * rx, 2 * ry - 1)
    p('#72aba2', x - rx + 1, y - ry, 2 * rx - 1, 2 * ry + 1)
    p('#a7d5af', x - 1, y - ry + 1, 2)
  }
  for (const a of plan.items)
    if (a.kind === 'tree' && noise(a.x, a.y) > 0.32) {
      const x = X(a.x),
        y = Y(a.y)
      p('#55794b', x - 1, y, 3, 2)
      p('#85a456', x - 1, y - 1, 2, 2)
      p('#d6d67c', x - 1, y - 1)
    }
  for (const w of plan.wings) {
    const x = X(w.x),
      y = Y(w.y),
      r = Math.floor(224 * k),
      h = Math.round(240 * k)
    const fill = ['#8676a2', '#599996', '#c58252', '#ba6461', '#648599', '#a37749', '#789b57'][w.theme]
    p('#70442a', x - r, y - h + 2, r * 2 + 1, h)
    p('#ffefc6', x - r + 1, y - 1, r * 2 - 1, 2)
    p(fill, x - r, y - h + 1, r * 2 + 1, h - 2)
    p('#ffdda3', x - r + 2, y - h, r * 2 - 3)
    p('#603b2a', x - r, y - 2, r * 2 + 1)
    for (const b of w.bays) {
      const u = X(b.x),
        half = Math.max(3, Math.round(106 * k)),
        h = Y(w.y + b.bottom) - Y(w.y + 106)
      p('#845d3a', u - half, Y(w.y + 106) + 1, 2 * half, h)
      p('#feeac6', u - half + 1, Y(w.y + 106), 2 * half - 2, h)
      p(b.kind === 'tea' ? '#527447' : '#405675', u - half, Y(w.y + 106), 2 * half, Math.max(h - 2, 2))
    }
  }
  gallery(p, plan, origin, k)
  const cx = X(court.x),
    cy = Y(court.y + 58),
    r = Math.max(2, Math.round(60 * k))
  p('#fefada', cx - r, cy - r + 1, r * 2 + 1, r * 2 - 1)
  p('#429995', cx - r + 1, cy - r, r * 2 - 1, r * 2)
  p('#fefada', cx, cy - r - 1, 1, r + 1)
  const top = Y(shop.y + 20),
    half = Math.round(131 * k)
  p('#75411e', cx - half, top, 2 * half + 1, Math.round(142 * k))
  p('#ffc777', cx - half + 1, top + 1, 2 * half - 1, Math.round(142 * k) - 2)
  for (let i = 0; i < 7; i++)
    p(
      i % 2 ? '#fff0bb' : '#bd4531',
      cx - half + Math.floor((i * half * 2) / 7),
      top,
      Math.ceil((half * 2) / 7),
      Math.max(2, Math.floor(65 * k)),
    )
}
