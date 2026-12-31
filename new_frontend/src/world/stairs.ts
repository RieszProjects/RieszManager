import type { Point } from './geometry'
import type { Scene, Spot, Wing } from './plan'

export type Stair = Point & { kind: 'stairs'; width: number; project: string; level: number; to: number }
export type Waypoint = Spot & { expressLength?: number; stair?: boolean; otherLevel?: number }

const base = -216
const apex = base - 38
const lane = 18
// A 32px visitor should step far enough past the runner to reveal its arrow.
const approach = 24
const landingY = base + approach

export function atLanding(hero: Point, stair: Stair) {
  return Math.abs(hero.x - stair.x) <= 18 && hero.y > stair.y && hero.y <= stair.y + approach
}

export function installStairs(scene: Scene, wing: Wing) {
  const { x, level, project, total } = wing
  scene.floor.add({ x: x - 44, y: wing.y + wing.top, w: 88, h: base - wing.top })
  // At the exact centre of a double staircase, walking north continues up.
  for (const sign of [1, -1]) {
    const to = level + sign
    if (to >= 1 && to <= total)
      scene.stairs.push({
        kind: 'stairs',
        width: 34,
        x: x + lane * sign,
        y: wing.y + base,
        project: project.id,
        level,
        to,
      })
  }
}

export function landing(origin: Point, level: number, direction: number): Spot {
  return { x: origin.x + lane * direction, y: origin.y + landingY, level }
}

// The two scenes share the same half-landing. Change floors only at its centre,
// then finish the return flight before accepting another walking direction.
export function flight(origin: Point, level: number, direction: number): Waypoint[] {
  const to = level + direction
  const { x, y } = origin
  return [
    { x: x + lane * direction, y: y + apex, level, stair: true },
    { x, y: y + apex, level: to, stair: true, otherLevel: to },
    { x: x - lane * direction, y: y + apex, level: to, stair: true, otherLevel: level },
    { ...landing(origin, to, -direction), stair: true },
  ]
}

export function finishFlight(path: Waypoint[]) {
  let i = 0
  while (path[i]?.stair) i++
  return path.slice(0, i)
}

export function stairExit(stair: Stair) {
  const direction = stair.to - stair.level
  return landing({ x: stair.x - lane * direction, y: stair.y - base }, stair.to, -direction)
}

export function landingBlend(path: Waypoint[], dx: number) {
  const level = path[0]?.otherLevel
  if (!level) return
  return { level, alpha: 0.5 * (1 - Math.min(1, Math.abs(dx) / lane)) }
}
