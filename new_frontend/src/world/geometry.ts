import TinyQueue from 'tinyqueue'

export type Point = { x: number; y: number }
export type Rect = Point & { w: number; h: number }
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const inside = (p: Point, b: Rect) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h
export const unit = 8
const key = (x: number, y: number) => x * 1e7 + y

// Clip the full movement segment against a footprint, including glancing corners.
// The lower/right edges are open, matching inside() and the grid-aligned seats.
export function crosses(a: Point, b: Point, r: Rect) {
  let start = 0,
    end = 1
  for (const axis of ['x', 'y'] as const) {
    const min = r[axis],
      max = min + (axis === 'x' ? r.w : r.h)
    const d = b[axis] - a[axis]
    if (!d) {
      if (a[axis] < min || a[axis] >= max) return false
      continue
    }
    const enter = ((d > 0 ? min : max) - a[axis]) / d
    const exit = ((d > 0 ? max : min) - a[axis]) / d
    start = Math.max(start, enter)
    end = Math.min(end, exit)
    if (start > end) return false
  }
  return start < 1 && end > 0
}

type Step = Point & { cost: number; score: number; from?: Step }
const moves = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
]
// All queries use the same final bounds for footsteps and swept segments.
export class Floor {
  constructor(private within: ((p: Point) => boolean) | Floor) {}
  private bins = new Map<number, Rect[]>()
  contains(p: Point): boolean {
    return this.within instanceof Floor ? this.within.contains(p) : this.within(p)
  }
  add(b: Rect) {
    this.block({ x: b.x - 5, y: b.y - 3, w: b.w + 10, h: b.h + 6 })
  }
  // Furniture can provide the final solid area directly. Adding another
  // shoe margin here would close the aisle between two adjacent bases.
  block(area: Rect) {
    for (let x = Math.floor(area.x / 32); x <= Math.floor((area.x + area.w) / 32); x++)
      for (let y = Math.floor(area.y / 32); y <= Math.floor((area.y + area.h) / 32); y++) {
        const id = key(x, y),
          list = this.bins.get(id) ?? []
        if (!list.length) this.bins.set(id, list)
        list.push(area)
      }
  }
  free(p: Point): boolean {
    return (
      (this.within instanceof Floor ? this.within.free(p) : this.within(p)) &&
      !this.bins.get(key(Math.floor(p.x / 32), Math.floor(p.y / 32)))?.some((b) => inside(p, b))
    )
  }
  clear(a: Point, b: Point, leaving = false): boolean {
    if (this.within instanceof Floor && !this.within.clear(a, b, leaving)) return false
    if (!this.free(b)) return false
    const right = Math.floor(Math.max(a.x, b.x) / 32),
      bottom = Math.floor(Math.max(a.y, b.y) / 32)
    for (let x = Math.floor(Math.min(a.x, b.x) / 32); x <= right; x++)
      for (let y = Math.floor(Math.min(a.y, b.y) / 32); y <= bottom; y++)
        if (this.bins.get(key(x, y))?.some((r) => !(leaving && inside(a, r)) && crosses(a, b, r))) return false
    return true
  }
  nearest(p: Point, visible = false, radius = 72) {
    let found: Point | undefined,
      best = Infinity
    for (let r = 0; r <= radius; r += unit) {
      for (let u = -r; u <= r; u += unit)
        for (let v = -r; v <= r; v += unit) {
          if (Math.max(Math.abs(u), Math.abs(v)) !== r) continue
          const q = { x: Math.round(p.x / unit) * unit + u, y: Math.round(p.y / unit) * unit + v }
          const d = distance(q, p)
          if (d < best && this.free(q) && (!visible || this.clear(p, q, true))) {
            found = q
            best = d
          }
        }
      if (best <= r + 3) break
    }
    return found
  }
  // A narrow gap can fit the actor without containing a grid node. Join it
  // with a single right-angle turn, checking both legs against the furniture.
  private access(p: Point): { node: Point; turn?: Point } | undefined {
    const direct = this.nearest(p, true)
    if (direct) return { node: direct }
    const node = this.nearest(p)
    if (node)
      for (const turn of [
        { x: p.x, y: node.y },
        { x: node.x, y: p.y },
      ])
        if (this.clear(p, turn) && this.clear(turn, node)) return { node, turn }
  }
  // A* checks swept segments too, so a route can never cut a corner through a desk.
  route(start: Point, dest: Point): Point[] {
    if (!this.contains(dest)) return []
    const goal = this.free(dest) ? { x: dest.x, y: dest.y } : this.nearest(dest)
    if (!goal) return []
    if (this.clear(start, goal)) return [goal]
    const entry = this.access(start),
      exit = this.access(goal)
    if (!entry || !exit) return []
    const a = entry.node,
      end = exit.node
    const score = (p: Point) =>
      Math.max(Math.abs(p.x - end.x), Math.abs(p.y - end.y)) +
      0.414 * Math.min(Math.abs(p.x - end.x), Math.abs(p.y - end.y))
    const q = new TinyQueue<Step>(
      [{ ...a, cost: 0, score: score(a) }],
      (u, v) => u.score - v.score || v.cost - u.cost,
    )
    const costs = new Map<number, number>([[key(a.x, a.y), 0]])
    while (q.length && costs.size < 120000) {
      const p = q.pop()!
      if (p.cost !== costs.get(key(p.x, p.y))) continue
      if (p.x === end.x && p.y === end.y) {
        const path: Point[] = distance(end, goal) ? [goal] : []
        if (exit.turn) path.push(exit.turn)
        for (let s: Step | undefined = p; s; s = s.from) path.push({ x: s.x, y: s.y })
        if (entry.turn) path.push(entry.turn)
        const steps: Point[] = []
        let prev = start
        for (let i = path.length - 1; i >= 0; i--) {
          // Cap line-of-sight probes so long halls cost linear time.
          const stop = Math.max(0, i - 32)
          while (i > stop && this.clear(prev, path[i - 1])) i--
          steps.push((prev = path[i]))
        }
        return steps
      }
      for (const [u, v] of moves) {
        const x = p.x + unit * u,
          y = p.y + unit * v,
          k = key(x, y)
        const cost = p.cost + unit * (u && v ? Math.SQRT2 : 1)
        if (cost >= (costs.get(k) ?? Infinity) || !this.clear(p, { x, y })) continue
        costs.set(k, cost)
        q.push({ x, y, cost, score: cost + 1.08 * score({ x, y }), from: p })
      }
    }
    return []
  }
}
