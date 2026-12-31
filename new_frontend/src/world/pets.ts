import type { Point } from './geometry'
import type { Plan } from './plan'

export type Animal = Point & {
  kind: 'cat' | 'rabbit' | 'bird'
  moving: boolean
  right: boolean
  affection?: number
}
const meal = 7
export class Garden {
  private friends = new Map<Animal['kind'], { at: number; pet: Animal; fed: boolean }>()
  touch(pet: Animal, visitor: Point, at: number, fed = false) {
    const prior = this.friends.get(pet.kind)
    if (prior?.fed && !fed && at - prior.at < meal) return
    this.friends.set(pet.kind, {
      at,
      fed,
      pet: { ...pet, affection: undefined, moving: false, right: visitor.x > pet.x },
    })
  }
  visible(plan: Plan, t: number) {
    const pets: Animal[] = []
    const { x, y } = plan.court
    for (const [kind, u, v, range, k] of [
      ['cat', 56, 95, 31, 0],
      ['rabbit', -55, 104, 29, 1.7],
      ['bird', -34, -5, 25, 4],
    ] as const) {
      const friend = this.friends.get(kind)
      let time = t * 0.65 + k
      if (friend && Math.abs(friend.pet.x - x) < 225 && Math.abs(friend.pet.y - y) < 165) {
        const since = t - friend.at
        const duration = friend.fed ? meal : 2.5
        if (since < duration) {
          pets.push({ ...friend.pet, affection: since })
          if (friend.fed && kind === 'bird') {
            for (let i = 0; i < 4; i++) {
              const dir = i % 2 ? 1 : -1
              const fly = Math.max(0, 1 + i * 0.17 - since, since - 6 + i * 0.07)
              pets.push({
                kind,
                x: friend.pet.x + dir * (15 + 9 * Math.floor(i / 2) + fly * 110),
                y: friend.pet.y + (i < 2 ? 7 : -8) - fly * 82,
                moving: fly > 0 || Math.sin(t * 4 + i) > 0.45,
                right: dir < 0,
              })
            }
          }
          continue
        }
        time -= duration * 0.65
      }
      const walk = Math.sin(time)
      pets.push({
        kind,
        x: x + u + range * Math.max(-1, Math.min(1, 1.8 * walk)),
        y: y + v + 3 * Math.cos(time * 2),
        moving: Math.abs(walk) < 0.55,
        right: Math.cos(time) > 0,
      })
    }
    return pets
  }
}
