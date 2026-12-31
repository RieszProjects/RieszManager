import type { Register } from './register'
import { hash } from './seed'
import type { Person, Project } from '../data'
import type { drawHuman } from '../art/human'
import { distance, type Point } from './geometry'
import { layout, wingAt, sceneAt, type Plan, type Spot } from './plan'
import { locate } from './address'
import { rebase } from './navigation'
import { type Waypoint } from './stairs'
import { commute, passVisitor } from './staffRoutes'
import { Outings, assemble, pause, type Visit } from './outings'

type Dir = Parameters<typeof drawHuman>[2]
type Pose = Parameters<typeof drawHuman>[3]
export type Actor = Point & {
  level: number
  travel: number
  dir: Dir
  pose: Pose
  path: Waypoint[]
  holding?: 'bun' | 'berry' | 'seed'
}
export type Worker = Actor & {
  key: number
  person: Person
  action: 'work' | 'break' | 'leave' | 'errand' | 'visit'
  visit?: Visit
  finished?: number
  foldUntil?: number
  snackUntil?: number
  thanksUntil?: number
  until: number
  seated: number
  entering: number
}
export function actor(p: Spot): Actor {
  return { x: p.x, y: p.y, level: p.level ?? 1, dir: 'down', pose: 'stand', travel: 0, path: [] }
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
  while (a.path.length && budget >= 0) {
    const next = a.path[0],
      d = distance(a, next)
    if (d) {
      if (!budget) break
      const f = d - budget < 1e-8 ? 1 : budget / d
      walk(a, (next.x - a.x) * f, (next.y - a.y) * f)
    }
    budget -= d
    if (budget >= -1e-8) {
      if (next.level !== undefined) a.level = next.level
      a.path.shift()
    }
  }
}

export class Life {
  plan: Plan = layout([], [])
  staff = new Map<string, Worker>()
  time = 0
  occupancy = 0
  private outings = new Outings()
  private invite = (a: Worker, v: Visit) => this.move(a, 'visit', v)
  meet(project: string) {
    return assemble(this, project, this.invite)
  }
  private shape = ''
  private arrived = false
  private order = new Map<string, number>()
  private serial = 0
  private arrivals = new Map<string, number>()

  sync(projects: Project[], people: Person[], register?: Register) {
    for (const p of people) if (!this.order.has(p.id)) this.order.set(p.id, this.serial++)
    const roster = [...people].sort((a, b) => this.order.get(a.id)! - this.order.get(b.id)!)
    const shape = JSON.stringify([
      projects.map((p) => [p.id, p.name, p.path]).sort(),
      roster.map((p) => [p.id, p.project, p.intern, p.mentor]),
    ])
    const changed = this.shape !== shape
    const reroute = new Set<string>()
    if (changed) {
      const old = this.plan
      this.plan = layout(projects, roster, old, register?.saved)
      if (projects.length) register?.save(this.plan)
      this.shape = shape
      for (const [id, a] of this.staff) {
        if (!this.plan.byProject.has(a.person.project) && !this.plan.seats.has(id)) {
          this.staff.delete(id)
          this.order.delete(id)
          continue
        }
        rebase(old, this.plan, a)
        const dest = this.destination(a.person, a.action, a.visit)
        const end = a.path.at(-1) ?? a
        if (
          !dest ||
          distance(end, dest) > 0.01 ||
          (end.level ?? 1) !== (dest.level ?? 1) ||
          !a.path.every((p, i) => p.stair || sceneAt(this.plan, p).floor.clear(a.path[i - 1] ?? a, p))
        ) {
          if (a.action === 'leave') this.move(a, 'leave')
          else reroute.add(id)
        }
      }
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
        const update =
          old.person.state !== p.state ||
          reroute.has(p.id) ||
          old.action === 'leave' ||
          old.person.project !== p.project
        const stay = old.visit && old.person.state === p.state && old.person.project === p.project
        if (old.person.state === 'busy' && p.state === 'idle' && old.seated > 0) old.finished = this.time
        else if (p.state !== 'idle') old.finished = undefined
        old.person = p
        if (update) {
          if (stay) this.move(old, 'visit', old.visit)
          else this.move(old, goal)
        }
        continue
      }
      const target = goal === 'work' ? seat.work : seat.tea
      const arriving = this.arrived && p.intern
      const start = arriving ? this.gate(p) : target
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
  private gate(p: Person): Spot {
    const wing = this.plan.byProject.get(p.project) ?? this.plan.wings[0]
    return { x: wing.x + ((hash(p.id) % 3) - 1) * 8, y: wing.y + 128, level: 1 }
  }
  private destination(person: Person, action: Worker['action'], visit?: Visit): Spot | undefined {
    if (visit) return locate(this.plan, visit.goal)
    if (action === 'leave') return this.gate(person)
    const seat = this.plan.seats.get(person.id)
    if (!seat) return
    if (action === 'errand') {
      const { x, y } = wingAt(this.plan, seat.work)
      return { x: x + (person.intern ? 216 : -88), y: y + (person.intern ? -96 : -40), level: seat.level }
    }
    return action === 'work' ? seat.work : seat.tea
  }
  private move(a: Worker, action: Worker['action'], visit?: Visit) {
    const target = this.destination(a.person, action, visit)
    if (!target) {
      if (visit) this.move(a, a.person.state === 'idle' ? 'break' : 'work')
      return
    }
    if (a.visit?.kind === 'shop' && action === 'break') a.snackUntil = this.time + 52
    if (a.visit !== visit) this.occupancy++
    const continuing = visit && a.visit === visit
    a.visit = visit
    a.action = action
    if (action !== 'break') a.foldUntil = undefined
    commute(this.plan, a, target)
    if (visit && !a.path.length && (distance(a, target) > 0.01 || a.level !== (target.level ?? 1))) {
      this.move(a, a.person.state === 'idle' ? 'break' : 'work')
      return
    }
    if (visit) {
      // Start the visit on arrival. An unrelated roster change must not
      // keep extending the meeting or turn a long walk into a zero-length stop.
      if (!continuing) a.until = Infinity
      if (!a.path.length && !Number.isFinite(a.until)) a.until = this.time + visit.duration
    } else a.until = this.time + (action === 'errand' ? 5 : 14 + (a.key % 31))
    this.rest(a)
  }
  private rest(a: Worker) {
    if (a.path.length) return
    if (a.visit) pause(a, a.visit, this.time)
    else if (a.action === 'work') {
      a.dir = 'up'
      a.pose = a.person.state === 'waiting' ? 'sit' : 'type'
    } else if (a.action === 'break') {
      const period = (this.time + (a.key % 20)) % 18
      a.pose = period < 4 ? 'drink' : period < 13 ? 'sit' : 'read'
      const seat = this.plan.seats.get(a.person.id)
      a.dir = a.pose === 'sit' && period < 10 && seat ? seat.loungeDir : 'down'
    } else {
      a.pose = 'carry'
      a.dir = 'down'
    }
  }
  tick(dt: number, visitor?: Actor) {
    this.time += dt
    this.outings.tick(this, this.invite)
    for (const [id, a] of this.staff) {
      if (a.entering > this.time || (a.visit && a.visit.depart > this.time)) continue
      // Let the worker finish folding the page before leaving the chair.
      if (a.foldUntil && a.action === 'break' && a.foldUntil > this.time) continue
      if (a.path.length) {
        if (a.seated > 0) {
          a.seated = Math.max(0, a.seated - dt * 5)
          continue
        }
        if (visitor && visitor.pose !== 'walk') passVisitor(this.plan, a, visitor)
        const road = a.path[0].expressLength
        advance(a, dt * (road ? 78 : 52))
        if (!a.path.length && a.visit) {
          this.occupancy++
          a.until = this.time + a.visit.duration
        }
      }
      if (!a.path.length && a.action === 'work') a.seated = Math.min(1, a.seated + dt * 5)
      if (a.path.length) continue
      if (a.action === 'leave') {
        this.staff.delete(id)
        continue
      }
      if (a.until < this.time) {
        if (a.visit) this.move(a, a.person.state === 'idle' ? 'break' : 'work')
        else if (a.action === 'errand') this.move(a, 'work')
        else if (a.action === 'work' && a.person.state === 'busy' && a.key % 3 === 0) this.move(a, 'errand')
      }
      this.rest(a)
    }
  }
}
