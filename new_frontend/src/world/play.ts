import { actor, advance, face, Life } from './life'
import { areaAt, areas, sceneAt, wingAt, type Spot } from './plan'
import { distance, type Point } from './geometry'
import { interactable, near, reach, type Target } from './targets'
import { available, floorOn, pace, route, seatAt, sitDown, walkingFloors } from './travel'
import { finishFlight, atLanding, stairExit } from './stairs'
import { direction, steer } from './controls'
import { approach, arrival, canUse, location, rebase, rendezvous, sameFloor, unobstructed } from './navigation'
import { addressOf, locate, subject, findTarget, type Address, type Subject } from './address'
import { Garden, type Animal } from './pets'
import type { Person, Project } from '../data'
import { encounter, type Event } from './interactions'
export type { Event } from './interactions'

type Press = Address | string | { hit: Subject } | undefined

export class Play {
  readonly life = new Life()
  readonly hero = actor({ x: 0, y: -100 })
  readonly camera = { x: 0, y: -112 }
  landing?: Spot & { time: number }
  keys = new Set<string>()
  stick = { x: 0, y: 0 }
  private zone = ''
  location = '事务所'
  private pending?: Subject
  private goal?: Address
  private retry = 0
  private sitUntil = 0
  private returnLevel?: number
  private floors = walkingFloors(this.life)
  private occupancy = 0
  readonly garden = new Garden()
  animals: Animal[] = []
  focus?: Target
  constructor(readonly emit: (event: Event) => void) {}
  get plan() {
    return this.life.plan
  }
  get scene() {
    return sceneAt(this.plan, this.hero)
  }
  private get floor() {
    return floorOn(this.scene, this.floors)
  }
  sync(projects: Project[], people: Person[]) {
    const old = this.plan
    const changed = this.life.sync(projects, people)
    if (changed) {
      rebase(old, this.plan, this.hero, this.camera)
      if (this.sitUntil && !seatAt(this.scene, this.hero.path.at(-1) ?? this.hero)) {
        this.cancel()
        this.hero.pose = 'stand'
      }
      this.focus = undefined
      this.updateAnimals()
    }
    this.refreshPath(changed)
  }
  private updateAnimals() {
    const chasing = this.pending && 'animal' in this.pending
    this.animals =
      this.hero.level === 1
        ? this.garden.visible(this.plan, this.life.time, chasing ? this.plan.court : this.camera)
        : []
  }
  private refreshPath(changed: boolean) {
    this.occupancy = this.life.occupancy
    this.floors = walkingFloors(this.life)
    const h = this.hero
    const clear = unobstructed(this.plan, this.floors, h, h.path)
    if (!changed && clear) return
    if (this.goal) {
      const next = locate(this.plan, this.goal)
      const end = h.path.at(-1)
      if (next && clear && end && sameFloor(next, end) && distance(next, end) < 0.001) return
      if (next) this.point(this.goal)
      else this.cancel()
    } else if (this.pending) {
      const target = findTarget(this.life, this.pending, this.animals)
      if (!target) return this.cancel()
      const end = h.path.at(-1)
      const to = rendezvous(target)
      if (clear && end && sameFloor(to, end) && distance(end, to) <= reach(target)) return
      this.approach(target)
    } else if (!clear) this.cancel()
  }
  // Map travel and a resumed visit are explicit relocations. Reserve moving
  // people too, and move the camera in the same frame as the player.
  arrive(address: Address, animate = false) {
    const point = arrival(this.life, this.floors, address)
    if (!point) return false
    const h = this.hero
    Object.assign(h, actor(point))
    this.landing = animate ? { ...point, time: this.life.time } : undefined
    this.reset()
    this.camera.x = h.x
    this.camera.y = h.y - 12
    this.zone = ''
    this.focus = undefined
    this.updateAnimals()
    return true
  }
  reset() {
    this.returnLevel = undefined
    this.keys.clear()
    this.stick = { x: 0, y: 0 }
    this.cancel()
  }
  private cancel() {
    const h = this.hero
    h.path = finishFlight(h.path)
    // A seat can be reserved while the player is standing there. Walk off it.
    if (!h.path.length && !this.floor.free(h)) {
      const spot = this.floor.nearest(h, true)
      if (spot) h.path.push({ ...spot, level: h.level })
    }
    this.goal = undefined
    this.pending = undefined
    this.sitUntil = 0
  }
  private targets(p: Point) {
    const scene = this.scene
    const targets: Target[] = []
    const local = (a: Point) => Math.abs(p.x - a.x) <= 52 && Math.abs(p.y - a.y) <= 72
    for (const a of this.life.staff.values())
      if (local(a) && a.action !== 'leave' && a.entering <= this.life.time && sceneAt(this.plan, a) === scene)
        targets.push(a)
    return targets.concat(
      this.animals,
      scene.stairs,
      scene.items.filter((a) => {
        if (!local(a) || !interactable(a)) return false
        if (a.kind !== 'seat' && a.kind !== 'sofa') return true
        const offset = a.kind === 'sofa' ? 8 : 0
        const empty = (x: number) => this.floor.free({ x, y: a.y + 3 })
        return empty(a.x - offset) || empty(a.x + offset)
      }),
    )
  }
  pick(p: Point) {
    return near(p, this.targets(p), true)
  }
  press(p: Point): Press {
    this.cancel()
    const target = this.pick(p)
    if (target && 'person' in target) return target.person.id
    if (target) return { hit: subject(this.plan, target) }
    if (!this.floor.contains(p)) return
    return addressOf(this.plan, { ...p, level: this.hero.level })
  }
  point(p: Point | Press): void {
    if (!p) return
    if (typeof p === 'string') return this.go(p)
    if ('hit' in p) {
      const a = findTarget(this.life, p.hit, this.animals)
      if (a) this.approach(a)
      return
    }
    if ('x' in p) return this.point(this.press(p))
    this.cancel()
    const spot = locate(this.plan, p)
    if (!spot) return
    const path = route(this.plan, this.hero.path.at(-1) ?? this.hero, spot, this.floors)
    if (path.length) {
      this.hero.path.push(...path)
      this.goal = p
    }
  }
  go(p: Spot | string) {
    if (typeof p !== 'string') return this.point(addressOf(this.plan, p))
    this.cancel()
    const person = this.life.staff.get(p)
    if (person && person.action !== 'leave') this.approach(person)
  }
  interact() {
    if (this.focus) this.use(this.focus)
  }
  private approach(target: Target) {
    if ('kind' in target && target.kind === 'stairs') return this.go(stairExit(target))
    this.cancel()
    if (!this.hero.path.length && canUse(this.life, this.hero, target)) return this.use(target)
    const path = approach(this.life, this.floors, this.hero.path.at(-1) ?? this.hero, target)
    if (!path.length && !('person' in target && (target.path.length || target.entering > this.life.time))) {
      this.emit({ type: 'notice', label: '这里走不过去' })
      return
    }
    this.hero.path.push(...path)
    this.pending = subject(this.plan, target)
    this.retry = 0.42
  }
  private use(a: Target) {
    this.cancel()
    face(this.hero, a.x - this.hero.x, a.y - this.hero.y)
    if ('project' in a) {
      if (a.kind === 'stairs') return this.go(stairExit(a))
      if ((a.kind === 'desk' || a.kind === 'bench') && a.owner) {
        const owner = this.life.staff.get(a.owner)
        if (owner && (!sameFloor(owner, a) || distance(owner, a) > 28)) {
          const room = areaAt(wingAt(sceneAt(this.plan, owner), owner), owner)
          this.emit({ type: 'notice', label: '前往' + areas[room] + '找同事' })
        }
        return this.go(a.owner)
      }
      if (a.kind === 'seat' || a.kind === 'sofa') {
        this.hero.path = sitDown(this.life, this.floor, this.hero, a)
        if (!this.hero.path.length) return this.emit({ type: 'notice', label: '座位有人了' })
        this.sitUntil = this.life.time + 9
        return
      }
    }
    const event = encounter(this.life, this.hero, this.garden, a)
    if (event) this.emit(event)
  }
  private follow(dt: number) {
    const h = this.hero
    if (h.path.length) {
      const budget = Math.min(18, dt * pace(h, h.path))
      const toTurn = distance(h, h.path[0])
      advance(h, Math.min(budget, toTurn))
    } else h.pose = 'stand'
    if (!h.path.length) this.goal = undefined
    const wanted = this.pending
    if (!wanted || h.path[0]?.stair) return
    const target = findTarget(this.life, wanted, this.animals)
    if (!target) return this.cancel()
    if (!h.path.length && canUse(this.life, h, target)) return this.use(target)
    const end = h.path.at(-1)
    const to = rendezvous(target)
    if (!end && 'person' in target && target.entering > this.life.time) return
    this.retry -= dt
    if (this.retry <= 0 && (!end || !sameFloor(end, to) || distance(to, end) > reach(target)))
      this.approach(target)
  }
  private move(dt: number, locked: boolean) {
    const h = this.hero
    const control = direction(this.keys, this.stick)
    if (!control || control.y >= 0) this.returnLevel = undefined
    const forced = h.path[0]?.stair || !this.floor.free(h)
    if (!locked && control && !forced) {
      this.cancel()
      steer(h, this.scene, this.floor, control, dt)
      if (control.y < 0) {
        // Keep the exit clear while W is held, but let a sideways step onto
        // the other flight continue in the same direction.
        const stairs = this.scene.stairs.find((s) => s.to !== this.returnLevel && atLanding(h, s))
        if (stairs) {
          this.go(stairExit(stairs))
          if (h.path[0]) h.path[0].stair = true
          this.returnLevel = h.level
        }
      }
    } else if (!locked && (h.path.length || this.pending)) this.follow(dt)
    else {
      if (this.sitUntil && (this.life.time >= this.sitUntil || !available(this.life, h))) this.sitUntil = 0
      h.pose = this.sitUntil ? 'sit' : 'stand'
      if (h.pose === 'sit') h.dir = 'down'
    }
  }
  tick(dt: number, locked: boolean, offset: Point) {
    // One tick per painted frame. Never replay an entire pause in one image.
    dt = Math.min(dt, 1 / 20)
    const h = this.hero,
      step = Math.floor(h.travel / 12)
    this.life.tick(dt, h)
    if (this.occupancy !== this.life.occupancy) this.refreshPath(false)
    this.move(dt, locked)
    this.updateAnimals()
    if (step !== Math.floor(h.travel / 12)) this.emit({ type: 'sound', kind: 'step' })
    const { wing, area, zone, garden, inCourt } = location(this.plan, h)
    if (zone !== this.zone) {
      if (this.zone && !(garden && this.zone === 'garden')) this.emit({ type: 'sound', kind: 'door' })
      this.zone = zone
      const floor = wing.total > 1 ? wing.level + ' 楼 · ' : ''
      this.location = garden
        ? inCourt
          ? '中央庭院'
          : '花园'
        : area === 'shop'
          ? '小卖部'
          : wing.project.name + ' · ' + floor + areas[area]
      this.emit({ type: 'area', label: this.location, project: wing.project.id })
    }
    this.focus =
      locked || h.path[0]?.stair
        ? undefined
        : near(
            h,
            this.targets(h).filter((a) => canUse(this.life, h, a)),
          )
    const follow = 1 - Math.exp(-dt * (h.path[0]?.expressLength ? 18 : 10))
    this.camera.x += (h.x + offset.x - this.camera.x) * follow
    this.camera.y += (h.y - 12 + offset.y - this.camera.y) * follow
  }
}
