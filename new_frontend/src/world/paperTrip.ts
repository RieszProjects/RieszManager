import { distance, type Point } from './geometry'
import { areaAt, sceneAt, wingAt, type Item, type Plan } from './plan'
import type { Actor, Life } from './life'
import { bank, duckPond } from './courtyard'
import { PaperTrail, type Fold } from './paperTrail'

type Landing = { started: number; age: number; from: Point; lift: number; color: string; right: boolean }
const edges = ['#9568d5', '#118375', '#cf4c29', '#a33751', '#338bc1', '#bd6b1d', '#397042']

// A single sheet follows the player. Only the colour of its corner
// survives the journey. It holds no task content or inventory slot.
export class PaperTrip {
  duck?: Fold
  boat?: Landing
  time = 0
  awake = 0
  startled = 0
  right = true
  ring?: Point & { age: number }
  drift = { x: 0, y: 0 }
  watching?: Actor['dir']
  private close = false
  private nextLook = 0
  private trail?: PaperTrail

  private fold(at: Point, theme: number, lift: number, hero: Actor) {
    this.duck = {
      x: at.x,
      y: at.y,
      age: 0,
      lift,
      right: hero.x > at.x,
      still: 0,
      color: edges[theme],
    }
    this.trail = new PaperTrail(hero)
  }

  print(plan: Plan, printer: Item, hero: Actor) {
    const wing = plan.byProject.get(printer.project)
    if (wing && !this.duck && (!this.boat || this.boat.age > 9)) {
      this.boat = undefined
      this.fold(printer, wing.theme, 10, hero)
    }
  }

  finish(life: Life, hero: Actor) {
    if (this.duck || this.boat) return
    const room = sceneAt(life.plan, hero)
    const wing = wingAt(room, hero)
    for (const worker of life.staff.values()) {
      if (worker.finished !== life.time || worker.level !== hero.level || distance(worker, hero) > 145) continue
      if (worker.person.project !== wing.project.id || areaAt(wing, worker) !== areaAt(wing, hero)) continue
      const side = hero.x > worker.x ? 1 : -1
      this.fold({ x: worker.x + side * 11, y: worker.y }, wing.theme, 16, hero)
      worker.finished = undefined
      worker.foldUntil = life.time + 1.55
      worker.dir = side > 0 ? 'right' : 'left'
      worker.pose = 'sit'
      return
    }
  }

  // Only still water by the visitor responds. Footpaths, a moving player
  // and taps inside the shop keep their ordinary movement behaviour.
  water(plan: Plan, hero: Actor, point: Point) {
    if (hero.level !== 1 || hero.path.length) return
    const pond = duckPond(plan.shop)
    const y = point.y - pond.y
    if (Math.abs(y) >= pond.depth || distance(hero, pond) > 114 || areaAt(wingAt(plan, hero), hero) !== 'garden')
      return
    const [left, right] = bank(pond, y)
    if (point.x >= left && point.x < right) return { x: point.x - pond.x, y }
  }

  splash(spot: Point) {
    this.ring = { ...spot, age: 0 }
    if (this.boat && this.boat.age > 5) this.wake()
  }

  get gesture() {
    const wave = this.ring?.age ?? (this.startled ? 0.75 - this.startled : this.duck?.age)
    if (wave === undefined || wave > 0.86) return 0
    return Math.sin((wave * Math.PI) / 0.86) * (0.82 + 0.17 * Math.sin(wave * 17))
  }

  private wake() {
    this.awake = 4
    this.startled = 0.75
  }

  tick(plan: Plan, hero: Actor, dt: number, locked: boolean) {
    // An employee still gets up while a card is open. Finish that handoff
    // in step with the employee but wait for the player before launching.
    if (locked && (!this.duck || this.duck.still > 0)) return
    this.time += dt
    const pond = duckPond(plan.shop)
    this.watching = undefined
    if (this.ring && (this.ring.age += dt) > 1.5) this.ring = undefined
    const current = this.ring && (!this.boat || this.boat.age > 5) ? this.ring : undefined
    const factor = 1 - Math.exp(-dt * (current ? 2 : 1.3))
    this.drift.x += ((current?.x ?? 0) * 0.26 - this.drift.x) * factor
    this.drift.y += ((current?.y ?? 0) * 0.26 - this.drift.y) * factor
    if (this.boat) {
      const range =
        hero.level === 1 && areaAt(wingAt(plan, hero), hero) === 'garden' ? distance(pond, hero) : Infinity
      // A missed landing resumes when the visitor returns to the bank.
      if (range < 124 || this.boat.age >= 5) this.boat.age += dt
      const near = range < (this.close ? 110 : 89)
      if (near && !this.close && this.boat.age > 9) this.wake()
      if (near) {
        this.right = hero.x > pond.x
        if (hero.pose === 'stand' && (this.boat.age < 6 || this.awake > 0))
          this.watching = this.right ? 'left' : 'right'
      }
      this.close = near
      this.awake = Math.max(0, this.awake - dt)
      this.startled = Math.max(0, this.startled - dt)
      return
    }
    const d = this.duck
    if (!d) {
      // A passing visitor can be a whole desk away from the printer.
      // Only start a page automatically when they pause beside the tray.
      if (hero.pose !== 'stand' || hero.path.length) {
        this.nextLook = this.time + 0.35
        return
      }
      if (this.time < this.nextLook) return
      this.nextLook = this.time + 0.25
      const scene = sceneAt(plan, hero)
      const w = wingAt(scene, hero)
      if (areaAt(w, hero) !== 'work') return
      const printer = scene.items.find((a) => a.project === w.project.id && a.kind === 'printer')
      if (printer && distance(hero, printer) < 36 && scene.floor.clear(printer, hero, true))
        this.print(plan, printer, hero)
      return
    }
    d.age += dt
    if (d.age < 3 && d.still < 0.6 && hero.pose === 'stand') {
      const dx = d.x - hero.x,
        dy = d.y - hero.y
      this.watching = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
    }
    const outdoors = hero.level === 1 && areaAt(wingAt(plan, hero), hero) === 'garden'
    const lead =
      outdoors &&
      hero.x > pond.x &&
      hero.x <= plan.shop.x + 10 &&
      hero.y > plan.shop.y - 100 &&
      hero.y < pond.y + 95
    this.trail!.follow(d, hero, sceneAt(plan, hero).floor, lead, dt)
    if (
      !locked &&
      outdoors &&
      !this.ring &&
      d.still > 0.32 &&
      distance(pond, hero) < 92 &&
      Math.abs(hero.x - pond.x) < 78
    ) {
      this.boat = {
        started: this.time,
        age: 0,
        from: { x: d.x - pond.x, y: d.y - pond.y },
        lift: d.lift,
        color: d.color,
        right: d.right,
      }
      this.duck = undefined
      this.trail = undefined
      this.close = true
    }
  }
}
