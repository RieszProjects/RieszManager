import type { Point } from './geometry'
import type { Plan } from './plan'

export type Animal = Point & { kind: 'cat' | 'rabbit' | 'bird'; moving: boolean; right: boolean; affection?: number }
export class Garden {
  private friend?: { at: number; pet: Animal }
  touch(pet: Animal, visitor: Point, at: number) {
    this.friend = { at, pet: { ...pet, moving: false, right: visitor.x > pet.x } }
  }
  visible(plan: Plan, t: number, camera: Point) {
    const pets: Animal[] = []
    for (const w of plan.wings) {
      if (Math.abs(w.x - camera.x) > 800 || Math.abs(w.bottom - camera.y) > 850) continue
      for (const [kind, u, v, range, k] of [
        ['cat', 51, 110, 33, 0],
        ['rabbit', -80, 134, 36, 1.7],
        ['bird', -20, 46, 25, 4],
      ] as const) {
        const friend = this.friend
        let time = t * 0.65 + k
        if (friend && kind === friend.pet.kind && Math.abs(friend.pet.x - w.x) < 225) {
          const since = t - friend.at
          if (since < 2.5) {
            pets.push({ ...friend.pet, affection: since })
            continue
          }
          time -= 2.5 * 0.65
        }
        const walk = Math.sin(time)
        pets.push({
          kind,
          x: w.x + u + range * Math.max(-1, Math.min(1, 1.8 * walk)),
          y: w.bottom + v + 3 * Math.cos(time * 2),
          moving: Math.abs(walk) < 0.55,
          right: Math.cos(time) > 0,
        })
      }
    }
    return pets
  }
}
