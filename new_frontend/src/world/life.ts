import type { Person, Project } from '../data'
import type { Identity, Profile } from '../cards/service'
import { makeLook, type drawHuman } from '../art/human'
import { distance, type Point } from './geometry'
import { layout, wingAt, type Plan } from './plan'

type Dir = Parameters<typeof drawHuman>[2]
type Pose = Parameters<typeof drawHuman>[3]
export type Actor = Point & { travel: number; dir: Dir; pose: Pose; path: Point[] }
export type Worker = Actor & {
  key: number
  person: Person
  action: 'work' | 'break' | 'leave' | 'errand'
  until: number
  seated: number
  entering: number
}
export function actor(p: Point): Actor {
  return { x: p.x, y: p.y, dir: 'down', pose: 'stand', travel: 0, path: [] }
}
function hash(s: string) {
  let n = 5381
  for (const c of s) n = (Math.imul(n, 33) ^ c.charCodeAt(0)) >>> 0
  return n
}
export function identity(p: Person, profile: Profile): Identity {
  const entry = profile.people?.[p.id]
  if (entry) return entry
  const seed = hash(p.id),
    look = makeLook(p.id)
  const name =
    '陈林苏叶夏周许乔陆程沈郑柳白宋韩顾万金杨'[seed % 20] +
    '安晓若清映星可小雨嘉怀亦以思'[Math.floor(seed / 20) % 14] +
    '远橙梨书禾川山野初竹白桥月然夏言'[Math.floor(seed / 280) % 16]
  return {
    name: p.intern ? name : p.title || '未命名会话',
    look: p.intern ? look.slice(0, 5) + '5' + look.slice(6) : look,
  }
}

export function face(a: Actor, dx: number, dy: number) {
  if (dx || dy) a.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
}
export function walk(a: Actor, dx: number, dy: number) {
  face(a, dx, dy)
  a.x += dx
  a.y += dy
  a.travel += Math.hypot(dx, dy)
  a.pose = 'walk'
}
export function advance(a: Actor, budget: number) {
  while (a.path.length && budget > 0) {
    const next = a.path[0],
      d = distance(a, next)
    if (d) {
      const f = Math.min(1, budget / d)
      walk(a, (next.x - a.x) * f, (next.y - a.y) * f)
    }
    budget -= d
    if (budget >= 0) a.path.shift()
  }
  if (!a.path.length) a.pose = 'stand'
}

export class Life {
  plan: Plan = layout([], [])
  staff = new Map<string, Worker>()
  time = 0
  private shape = ''
  private arrived = false
  private order = new Map<string, number>()
  private serial = 0
  private arrivals = new Map<string, number>()

  sync(projects: Project[], people: Person[]) {
    for (const p of people) if (!this.order.has(p.id)) this.order.set(p.id, this.serial++)
    const roster = [...people].sort((a, b) => this.order.get(a.id)! - this.order.get(b.id)!)
    const shape = JSON.stringify([
      projects.map((p) => [p.id, p.name]).sort(),
      roster.map((p) => [p.id, p.project, p.intern]),
    ])
    const changed = this.shape !== shape
    if (changed) {
      this.plan = layout(projects, roster, this.plan)
      this.shape = shape
    }
    const active = new Set(roster.map((p) => p.id))
    for (const [id, a] of this.staff)
      if (!active.has(id) && a.action !== 'leave') {
        this.order.delete(id)
        if (a.person.intern) this.move(a, 'leave')
        else this.staff.delete(id)
      }
    for (const p of roster) {
      const seat = this.plan.seats.get(p.id)
      if (!seat) continue
      const old = this.staff.get(p.id)
      const goal = p.state === 'idle' ? 'break' : 'work'
      if (old) {
        const update = old.person.state !== p.state || changed || old.action === 'leave'
        old.person = p
        if (update) this.move(old, goal)
        continue
      }
      const target = goal === 'work' ? seat.work : seat.tea
      const arriving = this.arrived && p.intern
      const start = arriving ? this.gate(target, p.id) : target
      const entering = arriving ? Math.max(this.time, this.arrivals.get(p.project) ?? 0) : 0
      if (arriving) this.arrivals.set(p.project, entering + 0.72)
      const a: Worker = {
        entering,
        ...actor(start),
        key: hash(p.id),
        person: p,
        action: goal,
        until: 0,
        seated: !arriving && goal === 'work' ? 1 : 0,
      }
      this.staff.set(p.id, a)
      this.move(a, goal)
    }
    this.arrived = true
    return changed
  }
  private gate(p: Point, id: string) {
    return { x: wingAt(this.plan, p.x).x + ((hash(id) % 3) - 1) * 8, y: 128 }
  }
  private move(a: Worker, action: Worker['action']) {
    const seat = this.plan.seats.get(a.person.id)
    const target =
      action === 'leave'
        ? this.gate(a, a.person.id)
        : action === 'errand'
          ? { x: wingAt(this.plan, a.x).x + (a.person.intern ? 216 : -88), y: a.person.intern ? -96 : -40 }
          : action === 'work'
            ? seat?.work
            : seat?.tea
    if (!target) return
    const f = this.plan.floor
    if (!f.free(a)) Object.assign(a, f.nearest(a))
    a.action = action
    const points: Point[] = []
    // Cross thresholds straight on. Turn in the hall, clear of the foreground wall.
    const source = wingAt(this.plan, a.x)
    const dest = wingAt(this.plan, target.x)
    if (a.y < 0 && target.y > 96) {
      const x = a.person.intern ? source.rooms.study.x : source.x
      if (a.y < -96) points.push({ x, y: a.y + 8 })
      points.push({ x, y: -40 }, { x, y: 40 })
    }
    if (a.y > 96 && a.x > source.x + 48 && target.y < 96) {
      const x = source.rooms.tea.x
      points.push({ x, y: 128 }, { x, y: 48 })
    }
    if (action === 'break' && (a.y < 96 || a.x < source.x + 48 || source !== dest)) {
      const x = dest.rooms.tea.x
      points.push({ x, y: 48 }, { x, y: 128 })
    }
    if (a.y > 96 && target.y < 0) {
      const x = a.person.intern ? dest.rooms.study.x : dest.x
      points.push({ x, y: 40 }, { x, y: -40 })
    }
    if (action === 'work' && distance(a, target) > 10) points.push({ x: target.x, y: target.y + 8 })
    points.push(target)
    a.path = []
    for (const point of points) {
      const from = a.path.at(-1) ?? a
      if (distance(from, point) > 0) a.path.push(...f.route(from, point))
    }
    a.until = this.time + (action === 'errand' ? 5 : 14 + (a.key % 31))
    this.rest(a)
  }
  private rest(a: Worker) {
    if (a.path.length) return
    if (a.action === 'work') {
      a.dir = 'up'
      a.pose = a.person.state === 'waiting' ? 'sit' : 'type'
    } else if (a.action === 'break') {
      a.dir = 'down'
      const period = (this.time + (a.key % 20)) % 18
      a.pose = period < 5 ? 'drink' : period < 12 ? 'sit' : 'read'
    } else {
      a.pose = 'carry'
      a.dir = 'down'
    }
  }
  tick(dt: number) {
    this.time += dt
    for (const [id, a] of this.staff) {
      if (a.entering > this.time) continue
      if (a.path.length) {
        if (a.seated > 0) {
          a.seated = Math.max(0, a.seated - dt * 5)
          continue
        }
        advance(a, dt * 52)
      }
      if (!a.path.length && a.action === 'work') a.seated = Math.min(1, a.seated + dt * 5)
      if (a.path.length) continue
      if (a.action === 'leave') {
        this.staff.delete(id)
        continue
      }
      if (a.until < this.time) {
        if (a.action === 'errand') this.move(a, 'work')
        else if (a.action === 'work' && a.person.state === 'busy' && a.key % 3 === 0) this.move(a, 'errand')
      }
      this.rest(a)
    }
  }
}
