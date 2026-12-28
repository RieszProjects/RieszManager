import { actor, advance, face, Life, walk } from './life'
import { areaAt, areas, wingAt, type Item } from './plan'
import { distance, type Point } from './geometry'
import { interactable, near, reach, type Target } from './targets'
import { available, pace, route, sitDown, slide, walkingFloor } from './travel'
import { Garden, type Animal } from './pets'
import type { Person, Project } from '../data'

export type Event =
  | { type: 'person'; id: string }
  | { type: 'files' | 'new'; project: string }
  | { type: 'journal' | 'home' | 'badge' }
  | { type: 'discover'; kind: string; label: string }
  | { type: 'area'; label: string; project: string }
  | { type: 'notice'; label: string }
  | { type: 'sound'; kind: 'step' | 'door' }
const finds: Record<string, string> = {
  cat: '橘猫蹭了蹭你的手',
  rabbit: '白兔抖了抖耳朵',
  fountain: '水池里闪过一枚硬币',
  coffee: '手冲咖啡',
  printer: '印出一张小猫照片',
  bird: '麻雀落在你肩上',
  water: '喝了杯凉水',
}
export class Play {
  readonly life = new Life()
  readonly hero = actor({ x: 0, y: -100 })
  readonly camera = { x: 0, y: -112 }
  keys = new Set<string>()
  stick = { x: 0, y: 0 }
  private zone = ''
  location = '事务所'
  private pending?: Target
  private chasing?: string
  private retry = 0
  private sitUntil = 0
  private props: Item[] = []
  private floor = walkingFloor(this.life)
  readonly garden = new Garden()
  animals: Animal[] = []
  focus?: Target
  constructor(readonly emit: (event: Event) => void) {}
  get plan() {
    return this.life.plan
  }
  sync(projects: Project[], people: Person[]) {
    const previous = wingAt(this.plan, this.hero.x)
    const changed = this.life.sync(projects, people)
    this.floor = walkingFloor(this.life)
    if (changed) {
      const here = this.plan.wings.find((w) => w.project.id === previous.project.id)
      // Keep the same local position if an earlier project is removed.
      const shift = (here ?? this.plan.wings[0]).x - previous.x
      if (shift) {
        this.hero.x += shift
        this.camera.x += shift
        this.cancel()
      }
      this.props = this.plan.items.filter(interactable)
      const f = this.plan.floor
      if (!f.free(this.hero)) Object.assign(this.hero, f.nearest(this.hero) ?? this.plan.wings[0].rooms.hall)
      if (this.pending && 'project' in this.pending) this.cancel()
    }
    if (!this.floor.free(this.hero)) {
      this.cancel()
      const vacant = this.floor.nearest(this.hero)
      if (vacant) this.hero.path = this.plan.floor.route(this.hero, vacant)
    } else if (this.hero.path.length)
      this.hero.path = route(this.plan, this.floor, this.hero, this.hero.path.at(-1)!)
  }
  reset() {
    this.keys.clear()
    this.stick = { x: 0, y: 0 }
    this.cancel()
  }
  private cancel() {
    this.hero.path = []
    this.pending = undefined
    this.chasing = undefined
    this.sitUntil = 0
  }
  private targets() {
    const targets: Target[] = []
    for (const a of this.life.staff.values())
      if (a.action !== 'leave' && a.entering <= this.life.time) targets.push(a)
    return targets.concat(this.animals, this.props)
  }
  pick(p: Point) {
    return near(p, this.targets(), true)
  }
  point(p: Point) {
    const target = this.pick(p)
    if (target) this.approach(target)
    else this.go(p)
  }
  go(p: Point | string) {
    this.cancel()
    if (typeof p === 'string') {
      const a = this.life.staff.get(p)
      if (a) this.approach(a)
    } else {
      this.hero.path = route(this.plan, this.floor, this.hero, p)
    }
  }
  interact() {
    if (this.focus) this.use(this.focus)
  }
  private approach(target: Target) {
    this.cancel()
    if (distance(this.hero, target) <= reach(target)) return this.use(target)
    const f = this.floor
    // Approach from the player's side, finishing outside the other person's silhouette.
    const choices: Point[] = []
    for (const x of [-24, -16, -8, 0, 8, 16, 24])
      for (const y of [-24, -16, -8, 0, 8, 16, 24]) {
        const p = { x: Math.round(target.x / 8) * 8 + x, y: Math.round(target.y / 8) * 8 + y }
        const d = distance(p, target)
        if (d >= 15 && d <= reach(target) && f.free(p) && ('width' in target || this.plan.floor.clear(p, target)))
          choices.push(p)
      }
    choices.sort((a, b) => distance(a, this.hero) - distance(b, this.hero))
    if ('person' in target && target.action === 'break' && !target.path.length) {
      const seat = this.plan.seats.get(target.person.id)
      if (seat && f.free(seat.visitor)) choices.unshift(seat.visitor)
    }
    for (const spot of choices) {
      const path = route(this.plan, this.floor, this.hero, spot)
      if (!path.length || distance(path.at(-1)!, target) > reach(target)) continue
      this.hero.path = path
      this.pending = target
      this.retry = 0.42
      if ('person' in target) this.chasing = target.person.id
      break
    }
  }
  private use(a: Target) {
    this.cancel()
    face(this.hero, a.x - this.hero.x, a.y - this.hero.y)
    if ('person' in a) {
      if (a.action !== 'leave') this.emit({ type: 'person', id: a.person.id })
      return
    }
    if ('project' in a) {
      if (a.kind === 'bookcase' && a.project) return this.emit({ type: 'files', project: a.project })
      if (a.kind === 'desk' || a.kind === 'bench') {
        if (a.owner) {
          const owner = this.life.staff.get(a.owner)
          if (owner && distance(owner, a) > 28) {
            const room = areaAt(wingAt(this.plan, owner.x), owner)
            this.emit({ type: 'notice', label: '前往' + areas[room] + '找同事' })
          }
          return this.go(a.owner)
        }
        return a.project ? this.emit({ type: 'new', project: a.project }) : this.emit({ type: 'home' })
      }
      if (a.kind === 'clock')
        return this.emit({
          type: 'notice',
          label: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        })
      if (a.kind === 'board') return this.emit({ type: 'journal' })
      if (a.kind === 'seat' || a.kind === 'sofa') {
        this.hero.path = sitDown(this.life, this.floor, this.hero, a)
        if (!this.hero.path.length) return this.emit({ type: 'notice', label: '座位有人了' })
        this.sitUntil = this.life.time + 9
        return
      }
    }
    if ('moving' in a) this.garden.touch(a, this.hero, this.life.time)
    if (finds[a.kind]) this.emit({ type: 'discover', kind: a.kind, label: finds[a.kind] })
  }
  private manual(dx: number, dy: number, dt: number) {
    this.cancel()
    const h = this.hero,
      f = this.floor,
      length = Math.max(1, Math.hypot(dx, dy))
    const steps = Math.ceil((dt * 120) / 2)
    const speed =
      ((this.keys.has('shift') || Math.hypot(this.stick.x, this.stick.y) > 0.9 ? 112 : 64) * dt) / length / steps
    const old = { x: h.x, y: h.y }
    for (let i = 0; i < steps; i++) {
      if (f.free({ x: h.x + dx * speed, y: h.y })) h.x += dx * speed
      if (f.free({ x: h.x, y: h.y + dy * speed })) h.y += dy * speed
      else if (!dx && dy) slide(this.plan, h, dy * speed)
    }
    const x = h.x - old.x,
      y = h.y - old.y
    h.x = old.x
    h.y = old.y
    if (x || y) walk(h, x, y)
    else {
      h.pose = 'stand'
      face(h, dx, dy)
    }
  }
  tick(dt: number, locked: boolean, offset: Point) {
    const h = this.hero,
      k = this.keys,
      t = this.life.time
    this.life.tick(dt)
    this.animals = this.garden.visible(this.plan, t, this.camera)
    const dir = (a: string, b: string) => Number(k.has(a) || k.has(b))
    const dx = dir('d', 'arrowright') - dir('a', 'arrowleft') + this.stick.x,
      dy = dir('s', 'arrowdown') - dir('w', 'arrowup') + this.stick.y
    const step = Math.floor(h.travel / 12)
    if (!locked && (dx || dy)) this.manual(dx, dy, dt)
    else if (!locked && h.path.length) {
      const budget = dt * pace(h, h.path)
      const toTurn = distance(h, h.path[0])
      if (toTurn) advance(h, Math.min(budget, toTurn))
      else h.path.shift()
      if (this.pending) {
        const wanted = this.pending
        const target = this.chasing
          ? this.life.staff.get(this.chasing)
          : 'moving' in wanted
            ? this.animals.find((a) => a.kind === wanted.kind && Math.abs(a.x - wanted.x) < 120)
            : wanted
        if (!target) this.cancel()
        else if (distance(target, h) <= reach(target) && !h.path.length) this.use(target)
        else if (!h.path.length || ((this.retry -= dt) <= 0 && distance(target, h.path.at(-1)!) > reach(target)))
          this.approach(target)
      }
    } else {
      if (this.sitUntil && (t >= this.sitUntil || !available(this.life, h))) this.sitUntil = 0
      h.pose = this.sitUntil ? 'sit' : 'stand'
      if (h.pose === 'sit') h.dir = 'down'
    }
    if (step !== Math.floor(h.travel / 12)) this.emit({ type: 'sound', kind: 'step' })
    const wing = wingAt(this.plan, h.x),
      area = areaAt(wing, h),
      label = areas[area]
    const zone = wing.project.id + '-' + area
    if (zone !== this.zone) {
      if (this.zone) this.emit({ type: 'sound', kind: 'door' })
      this.zone = zone
      this.location = wing.project.name + ' · ' + label
      this.emit({ type: 'area', label: this.location, project: wing.project.id })
    }
    this.focus = locked ? undefined : near(h, this.targets())
    const follow = 1 - Math.exp(-dt * 10)
    this.camera.x += (h.x + offset.x - this.camera.x) * follow
    this.camera.y += (h.y - 12 + offset.y - this.camera.y) * follow
  }
}
