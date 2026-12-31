import { sharedRoom } from './commons'
import type { Register } from './register'
import { actor, advance, face, Life } from './life'
import { sceneAt, type Spot } from './plan'
import { distance, type Point } from './geometry'
import { alreadyHolding, nearbyTargets, near, reach, type Target } from './targets'
import {
  available,
  dashSpeed,
  dashStep,
  floorOn,
  pace,
  route,
  seatAt,
  sitDown,
  walkingFloors,
  walkSpeed,
} from './travel'
import { finishFlight, atLanding, stairExit } from './stairs'
import { direction, steer } from './controls'
import { approach, arrival, canUse, location, rebase, rendezvous, sameFloor, unobstructed } from './navigation'
import { addressOf, locate, subject, findTarget, tenant, type Address, type Subject } from './address'
import { PaperTrip } from './paperTrip'
import { Garden, type Animal } from './pets'
import type { Person, Project } from '../data'
import { encounter, hostFor, type Event } from './interactions'
export type { Event } from './interactions'

type Motion = 'walk' | 'dash'
type Press = Address | string | { hit: Subject } | { splash: Point } | undefined

export class Play {
  readonly life = new Life()
  readonly hero = { ...actor({ x: 0, y: -100 }), stride: 0 }
  readonly camera = { x: 0, y: -112 }
  landing?: Spot & { time: number }
  keys = new Set<string>()
  stick = { x: 0, y: 0 }
  private zone = ''
  private visiting?: string
  location = '事务所'
  private pending?: Subject
  private goal?: Address
  private dash = 0
  private retry = 0
  private sitUntil = 0
  private returnLevel?: number
  private floors = walkingFloors(this.life)
  private occupancy = 0
  readonly garden = new Garden()
  readonly paper = new PaperTrip()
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
  sync(projects: Project[], people: Person[], register?: Register) {
    const old = this.plan
    const changed = this.life.sync(projects, people, register)
    if (changed) {
      rebase(old, this.plan, this.hero, this.camera)
      if (this.visiting && !this.plan.byProject.has(this.visiting)) this.visiting = undefined
      if (this.sitUntil && !seatAt(this.scene, this.hero.path.at(-1) ?? this.hero)) {
        this.cancel()
        this.hero.pose = 'stand'
      }
      this.focus = undefined
      this.updateAnimals()
    }
    this.paper.finish(this.life, this.hero)
    this.refreshPath(changed)
  }
  private updateAnimals() {
    this.animals = this.hero.level === 1 ? this.garden.visible(this.plan, this.life.time) : []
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
      const goal = this.goal
      const motion = this.dash ? 'dash' : 'walk'
      this.cancel()
      if (next) this.point(goal, motion)
    } else if (this.pending) {
      const target = findTarget(this.life, this.pending, this.animals)
      if (!target) return this.cancel()
      const end = h.path.at(-1)
      const to = rendezvous(target)
      if (clear && end && sameFloor(to, end) && distance(end, to) <= reach(target)) return
      this.approach(target, this.dash ? 'dash' : 'walk')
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
    const at = location(this.plan, h)
    // A shared front desk follows the chosen office, even across the courtyard.
    this.visiting = at.garden || at.area === 'shop' ? undefined : tenant(this.plan, address)
    this.focus = undefined
    this.updateAnimals()
    return true
  }
  get position() {
    const stop = finishFlight(this.hero.path).at(-1) ?? this.hero
    const at = addressOf(this.plan, stop)
    // Keep the active team first so reopening a shared room restores the
    // same files and reception desk. The other team remains a fallback.
    if (at.neighbor && this.visiting === at.neighbor) return { ...at, project: at.neighbor, neighbor: at.project }
    return at
  }
  reset() {
    this.returnLevel = undefined
    this.keys.clear()
    this.stick = { x: 0, y: 0 }
    this.cancel()
  }
  private cancel(motion?: Motion) {
    // A mouse command supersedes directions already held. A fresh key
    // press can take control back, even before the button is released.
    if (motion === 'dash') for (const key of this.keys) if (key !== 'shift') this.keys.delete(key)
    const h = this.hero
    h.path = finishFlight(h.path)
    // A seat can be reserved while the player is standing there. Walk off it.
    if (!h.path.length && !this.floor.free(h)) {
      const spot = this.floor.nearest(h, true)
      if (spot) h.path.push({ ...spot, level: h.level })
    }
    this.dash = 0
    this.goal = undefined
    this.pending = undefined
    this.sitUntil = 0
  }
  private targets(p: Point) {
    return nearbyTargets(this.life, this.hero, this.floor, this.animals, p)
  }
  host(target: Target) {
    return hostFor(this.life, target, this.visiting)
  }
  pick(p: Point) {
    const target = near(p, this.targets(p), true)
    // An inactive counter still covers the ground underneath it.
    return target && alreadyHolding(this.hero, target) ? null : target
  }
  press(p: Point): Press {
    const target = this.pick(p)
    if (target === null) return
    if (target && 'person' in target) return target.person.id
    if (target) return { hit: subject(this.plan, target) }
    const splash = this.paper.water(this.plan, this.hero, p)
    if (splash) return { splash }
    if (!this.floor.contains(p)) return
    return addressOf(this.plan, { ...p, level: this.hero.level })
  }
  point(p: Point | Press, motion: Motion = 'walk'): void {
    if (!p) return
    if (typeof p === 'string') return this.go(p, motion)
    if ('splash' in p) return this.paper.splash(p.splash)
    if ('hit' in p) {
      const a = findTarget(this.life, p.hit, this.animals)
      if (a) this.approach(a, motion)
      return
    }
    if ('x' in p) return this.point(this.press(p), motion)
    const spot = locate(this.plan, p)
    if (!spot) return
    // Resolve a new click before replacing the live route. Preserve the
    // compulsory stair flight and the phase of the current stride.
    const from = finishFlight(this.hero.path).at(-1) ?? this.hero
    if (sameFloor(from, spot) && !distance(from, spot)) return this.cancel(motion)
    const path = route(this.plan, from, spot, this.floors)
    if (!path.length) return
    this.cancel(motion)
    this.hero.path.push(...path)
    this.goal = p
    if (motion === 'dash') this.dash = dashSpeed(from, path)
  }
  go(p: Spot | string, motion: Motion = 'walk') {
    if (typeof p !== 'string') return this.point(addressOf(this.plan, p), motion)
    const person = this.life.staff.get(p)
    if (person && person.action !== 'leave') this.approach(person, motion)
  }
  interact() {
    if (this.focus) this.use(this.focus)
  }
  private approach(target: Target, motion: Motion) {
    if ('kind' in target && target.kind === 'stairs') return this.go(stairExit(target), motion)
    this.cancel(motion)
    if (!this.hero.path.length && canUse(this.life, this.hero, target)) return this.use(target, motion)
    const from = this.hero.path.at(-1) ?? this.hero
    const path = approach(this.life, this.floors, from, target)
    if (!path.length && !('person' in target && (target.path.length || target.entering > this.life.time))) {
      this.emit({ type: 'notice', label: '这里走不过去' })
      return
    }
    this.hero.path.push(...path)
    if (motion === 'dash') this.dash = dashSpeed(from, path)
    this.pending = subject(this.plan, target)
    this.retry = 0.42
  }
  private use(a: Target, motion: Motion = 'walk') {
    this.cancel()
    face(this.hero, a.x - this.hero.x, a.y - this.hero.y)
    if ('project' in a) {
      if (a.kind === 'stairs') return this.go(stairExit(a))
      if ((a.kind === 'desk' || a.kind === 'bench') && a.owner) {
        return this.go(a.owner, motion)
      }
      if (a.kind === 'seat' || a.kind === 'sofa') {
        this.hero.path = sitDown(this.life, this.floor, this.hero, a)
        if (!this.hero.path.length) return this.emit({ type: 'notice', label: '座位有人了' })
        this.sitUntil = this.life.time + 9
        return
      }
    }
    if ('kind' in a && a.kind === 'printer') this.paper.print(this.plan, a, this.hero)
    const event = encounter(this.life, this.hero, this.garden, a, this.visiting)
    if (event) this.emit(event)
  }
  private follow(dt: number) {
    const h = this.hero
    if (h.path.length) {
      if (this.dash && !h.path[0].stair) advance(h, dashStep(this.floor, h, h.path, Math.min(28, dt * this.dash)))
      else advance(h, Math.min(18, dt * pace(h, h.path), distance(h, h.path[0])))
    } else h.pose = 'stand'
    if (!h.path.length) this.goal = undefined
    const wanted = this.pending
    if (!wanted) {
      if (!h.path.length) this.dash = 0
      return
    }
    if (h.path[0]?.stair) return
    const target = findTarget(this.life, wanted, this.animals)
    if (!target) return this.cancel()
    if (!h.path.length && canUse(this.life, h, target)) return this.use(target, this.dash ? 'dash' : 'walk')
    const end = h.path.at(-1)
    const to = rendezvous(target)
    if (
      !end &&
      'person' in target &&
      (target.entering > this.life.time ||
        (target.path[0]?.stair && sameFloor(h, to) && distance(h, to) <= reach(target)))
    )
      return
    this.retry -= dt
    if (this.retry <= 0 && (!end || !sameFloor(end, to) || distance(to, end) > reach(target)))
      this.approach(target, this.dash ? 'dash' : 'walk')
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
      before = h.travel,
      step = Math.floor(h.stride / 12)
    const fast = this.dash && !h.path[0]?.stair
    this.life.tick(dt, h)
    if (this.occupancy !== this.life.occupancy) this.refreshPath(false)
    this.move(dt, locked)
    if (dt > 0) this.paper.tick(this.plan, h, dt, locked)
    this.updateAnimals()
    // Keep both feet visible in a stride, even at dash speed or low frame rates.
    h.stride += Math.min(h.travel - before, dt * walkSpeed, 3)
    if (step !== Math.floor(h.stride / 12)) this.emit({ type: 'sound', kind: 'step' })
    const { wing, area, zone, garden, label, project } = location(this.plan, h, this.visiting)
    if (!garden && area !== 'hall' && !sharedRoom(area, h.level)) this.visiting = wing.project.id
    if (zone !== this.zone || label !== this.location) {
      if (this.zone && this.zone !== zone && !(garden && this.zone === 'garden'))
        this.emit({ type: 'sound', kind: 'door' })
      this.zone = zone
      this.location = label
      // A long path can enter the final garden well before it ends.
      // Suppress intermediate titles without retaining a stale room name.
      const end = h.path.at(-1)
      const passing = !!end && location(this.plan, end).zone !== zone
      this.emit({ type: 'area', label, project, passing })
    }
    this.focus =
      locked || h.path[0]?.stair
        ? undefined
        : near(
            h,
            this.targets(h).filter((a) => !alreadyHolding(h, a) && canUse(this.life, h, a)),
          )
    const follow = 1 - Math.exp(-dt * (fast ? 27 : h.path[0]?.expressLength ? 18 : 12))
    this.camera.x += (h.x + offset.x - this.camera.x) * follow
    this.camera.y += (h.y - 12 + offset.y - this.camera.y) * follow
  }
}
