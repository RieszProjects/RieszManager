import type { Assignments } from './register'
import type { Plan, Wing } from './plan'
import type { Project } from '../data'
import { hash } from './seed'

// The first pair face the door. Extra rows grow north of the reading nook
// instead of replacing furniture under a visitor when the roster expands.
export function internRow(slot: number) {
  const row = Math.floor(slot / 2)
  return row === 0 ? -68 : -180 - 72 * row
}

type Desk = [x: number, y: number, compact?: boolean]
type Studio = {
  exhibit: [number, number]
  stations: Desk[]
}
const row = (sign: number, y: number): Desk[] => [36, 78, 120].map((u) => [u * sign, y, true])

// The cross aisle and central staircase stay clear in every arrangement.
// The last two coordinates are the slots furthest from the entrance.
const studios: Studio[] = [
  {
    // Observatory: two wings around the star inlay.
    exhibit: [72, -244],
    stations: [
      [-108, -68],
      [-44, -58],
      [44, -58],
      [108, -68],
      [-108, -132],
      [-44, -158],
      [44, -158],
      [108, -132],
      [-90, -204],
      [100, -204],
    ],
  },
  {
    // Aquarium: paired study islands and a display by the entrance.
    exhibit: [80, -63],
    stations: [[-102, -68], [-40, -60], ...row(-1, -143), ...row(1, -152), [-94, -213], [98, -221]],
  },
  {
    // Conservatory: long potting tables face a quieter pair of desks.
    exhibit: [102, -158],
    stations: [...row(-1, -68), [53, -65], ...row(-1, -144), [42, -150], [-103, -221], [95, -218]],
  },
  {
    // Listening room: an open north-west alcove and a short writing bench.
    exhibit: [-86, -206],
    stations: [
      [-106, -68],
      [-43, -62],
      [43, -62],
      [106, -68],
      [-110, -133],
      [-46, -133],
      ...row(1, -149),
      [91, -221],
    ],
  },
  {
    // Sculpture gallery: a broad axial space with a pedestal set to one side.
    exhibit: [-53, -150],
    stations: [...row(-1, -68), ...row(1, -68), [-110, -140], [110, -140], [-104, -221], [104, -221]],
  },
  {
    // Model workshop: a long L-shaped workbench around the train.
    exhibit: [-86, -65],
    stations: [...row(1, -68), [-104, -144], [-44, -146], ...row(1, -136), [-90, -219], [104, -212]],
  },
]

export function studio(w: Wing) {
  const style = w.seed % studios.length
  const model = studios[style]
  const facing = ((w.seed >>> 10) + w.level) % 2 ? 1 : -1
  const [x, y] = model.exhibit
  return {
    style,
    display: { x: x * facing, y },
    stations: model.stations.map(([u, v, compact]) => ({ x: u * facing, y: v, compact })),
  }
}

// Distribute new projects across the least-used interiors. Resolve ties by ID,
// independently of server activity order, and keep existing rooms in place.
export function projectSeeds(projects: Project[], previous?: Plan, saved?: Assignments) {
  const counts = studios.map(() => 0)
  const seeds = new Map<string, number>()
  for (const { id } of projects) {
    const existing = previous?.byProject.get(id) ?? saved?.offices.get(id)
    if (existing) {
      seeds.set(id, existing.seed)
      counts[existing.seed % counts.length]++
    }
  }
  for (const id of projects.map((p) => p.id).sort()) {
    if (seeds.has(id)) continue
    const value = hash(id)
    const min = Math.min(...counts)
    let style = value % counts.length
    while (counts[style] !== min) style = (style + 1) % counts.length
    counts[style]++
    seeds.set(id, value - (value % counts.length) + style)
  }
  return seeds
}
