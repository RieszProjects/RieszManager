import type { Point } from './geometry'
import type { Scene, Spot, Wing } from './plan'

export type Stair = Point & { kind: 'stairs'; width: number; project: string; level: number; to: number }
export type Waypoint = Spot & { expressLength?: number; stair?: boolean; otherLevel?: number }

const base = -216
const apex = base - 38
const lane = 18
// A 32px visitor should step far enough past the runner to reveal its arrow.
export const landingY = base + 24

export function installStairs(scene: Scene, wing: Wing) {
  const { x, level, project, total } = wing
  scene.floor.add({ x: x - 44, y: wing.top, w: 88, h: base - wing.top })
  // At the exact centre of a double staircase, walking north continues up.
  for (const sign of [1, -1]) {
    const to = level + sign
    if (to >= 1 && to <= total)
      scene.stairs.push({
        kind: 'stairs',
        width: 34,
        x: x + lane * sign,
        y: base,
        project: project.id,
        level,
        to,
      })
  }
}

export function landing(x: number, level: number, direction: number): Spot {
  return { x: x + lane * direction, y: landingY, level }
}

// The two scenes share the same half-landing. Change floors only at its centre,
// then finish the return flight before accepting another walking direction.
export function flight(x: number, level: number, direction: number): Waypoint[] {
  const to = level + direction
  return [
    { x: x + lane * direction, y: apex, level, stair: true },
    { x, y: apex, level: to, stair: true, otherLevel: to },
    { x: x - lane * direction, y: apex, level: to, stair: true, otherLevel: level },
    { ...landing(x, to, -direction), stair: true },
  ]
}

export function finishFlight(path: Waypoint[]) {
  let i = 0
  while (path[i]?.stair) i++
  return path.slice(0, i)
}

export function stairExit(stair: Stair) {
  const direction = stair.to - stair.level
  return landing(stair.x - lane * direction, stair.to, -direction)
}

export function landingBlend(path: Waypoint[], dx: number) {
  const level = path[0]?.otherLevel
  if (!level) return
  return { level, alpha: 0.5 * (1 - Math.min(1, Math.abs(dx) / lane)) }
}
