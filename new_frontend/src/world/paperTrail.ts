import { distance, type Floor, type Point } from './geometry'
import type { Actor } from './life'

export type Fold = Point & {
  age: number
  lift: number
  still: number
  right: boolean
  color: string
}

// Follow the last few steps around a door instead of cutting straight through
// its jamb. Interpolate the tail so the spacing also holds during a dash.
function behind(track: Point[], hero: Point) {
  let left = 21
  let end = hero
  for (let i = track.length - 1; i >= 0; i--) {
    const p = track[i]
    const length = distance(p, end)
    if (length >= left) {
      track.splice(0, i)
      return { x: end.x + ((p.x - end.x) * left) / length, y: end.y + ((p.y - end.y) * left) / length }
    }
    left -= length
    end = p
  }
  return end
}

// A companion directly north of the player disappears behind their coat.
// Stagger the footsteps only when there is room on that side of the door.
function stagger(floor: Floor, hero: Point, tail: Point, duck: Point) {
  if (tail.y >= hero.y - 6 || Math.abs(tail.x - hero.x) >= 15) return tail
  const x = hero.x + (duck.x < hero.x ? -15 : 15)
  const side = { x, y: tail.y }
  return floor.clear(tail, side) && floor.clear(duck, side) ? side : tail
}

// Prefer a spot beside the shoes where the duck's head is visible. In
// narrow passages it can tuck in closer to the player.
function beside(floor: Floor, hero: Point, duck: Point, lead: boolean) {
  const sign = lead || duck.x < hero.x ? -1 : 1
  for (const [x, y] of [
    [18, 7],
    [-18, 7],
    [17, -5],
    [-17, -5],
    [8, 16],
    [-8, 16],
    [13, 0],
    [-13, 0],
    [0, 12],
    [0, -14],
  ]) {
    const spot = { x: hero.x + x * sign, y: hero.y + y }
    if (floor.clear(hero, spot) && floor.clear(spot, { x: spot.x, y: spot.y + 12 })) return spot
  }
  return { x: hero.x, y: hero.y }
}

export class PaperTrail {
  private track: Point[] = []
  private rest?: Point
  private pause = 0
  private last: Point & { level: number }

  constructor(hero: Actor) {
    this.last = { x: hero.x, y: hero.y, level: hero.level }
  }

  follow(d: Fold, hero: Actor, floor: Floor, lead: boolean, dt: number) {
    const moved = distance(this.last, hero)
    // A direct visit or an office relocation has no intervening footsteps.
    if (moved > 64 || (this.last.level !== hero.level && !hero.path[0]?.stair)) {
      this.track.length = 0
      this.rest = undefined
      this.pause = 0
      Object.assign(d, { x: hero.x, y: hero.y + 4, lift: 14, age: 2, still: 0 })
    } else if (moved && (!this.track.length || distance(this.track.at(-1)!, this.last) > 0.5)) {
      this.track.push(this.last)
    }
    this.last = { x: hero.x, y: hero.y, level: hero.level }
    const tail = behind(this.track, hero)
    this.pause = moved ? 0 : this.pause + dt
    if (moved) this.rest = undefined
    if (d.age < 1.55 && distance(d, hero) < 100) return
    d.age = Math.max(d.age, 1.55)
    if (this.pause > 0.15 && (!this.rest || !floor.free(this.rest))) this.rest = beside(floor, hero, d, lead)
    const goal = this.rest ?? stagger(floor, hero, tail, d)
    const gap = distance(d, goal)
    const flight = d.age < 1.88 || gap > 26 || moved > dt * 200 || !floor.clear(d, goal)
    const step = Math.min(gap, Math.max(dt * 72, moved + dt * 32, gap * dt * (d.age < 2.2 ? 3 : 7)))
    if (step > 0) {
      d.x += ((goal.x - d.x) * step) / gap
      d.y += ((goal.y - d.y) * step) / gap
    }
    const face = gap > 4 ? goal.x - d.x : lead ? -5 : hero.x - d.x
    if (Math.abs(face) > 3) d.right = face > 0
    const lift = flight ? 18 : 0
    d.lift += Math.sign(lift - d.lift) * Math.min(Math.abs(lift - d.lift), dt * 74)
    d.still = step > 0.01 || d.lift > 0 || moved ? 0 : d.still + dt
  }
}
