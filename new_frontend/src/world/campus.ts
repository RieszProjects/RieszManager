import type { Commons } from './commons'
import type { Assignments } from './register'
import type { Project } from '../data'
import type { Plan, Spot, Wing } from './plan'
import type { Team } from './levels'
import { internRow } from './studios'

export const span = 576
export const laneWidth = 112
export const columnX = (column: number) => span * column + Math.floor(column / 2) * laneWidth

export type Lot = { index: number; column: number; row: number }
export type Row = {
  index: number
  y: number
  north: number
  bottom: number
  path: number
  wings: Wing[]
}
export type Campus = {
  rows: Row[]
  lanes: number[]
  firstColumn: number
  lastColumn: number
  left: number
  right: number
  north: number
  south: number
  court: Spot
  shop: Spot
}

// Start either side of the fountain. Add opposing wings in pairs before
// opening another street. The order is independent of project activity.
function* sites(): Generator<Omit<Lot, 'index'>, never> {
  yield { column: 0, row: 0 }
  yield { column: 1, row: 0 }
  yield { column: 1, row: 1 }
  yield { column: 0, row: 1 }
  let depth = 0
  for (let radius = 1; ; radius++) {
    for (let j = 0; j <= depth; j++) {
      for (const row of [-j, 1 + j]) {
        yield { column: -radius, row }
        yield { column: 1 + radius, row: 1 - row }
      }
    }
    if (depth >= Math.round(radius * 0.6)) continue
    depth++
    for (let i = 0; i <= radius; i++) {
      for (const column of [1 + i, -i]) {
        yield { column, row: -depth }
        yield { column: 1 - column, row: 1 + depth }
      }
    }
  }
}

// A live building takes precedence over a stale reservation. Sorting only
// new tenants keeps the directory order independent of the physical lots.
const order = new Intl.Collator('zh-Hans', { numeric: true })
export function allot(projects: Project[], previous?: Plan, saved?: Assignments) {
  const ids = projects.map((p) => p.id).sort((a, b) => order.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0))
  const claims = new Map<string, number>()
  const used = new Set<number>()
  function reserve(id: string, site?: number) {
    if (site === undefined || used.has(site) || claims.has(id)) return
    claims.set(id, site)
    used.add(site)
  }
  for (const id of ids) reserve(id, previous?.byProject.get(id)?.lot.index)
  for (const id of ids) reserve(id, saved?.offices.get(id)?.site)
  let next = 0
  for (const id of ids) {
    if (claims.has(id)) continue
    while (used.has(next)) next++
    reserve(id, next++)
  }
  const lots: Lot[] = []
  const free = sites()
  return projects.map(({ id }) => {
    const index = claims.get(id)!
    while (lots.length <= index) lots.push({ ...free.next().value, index: lots.length })
    return lots[index]
  })
}

export function depth(interns: number, upper: boolean, seed: number) {
  return {
    top: -280,
    east: Math.min(
      upper ? -280 : [-160, -248, -320, -200][(seed >>> 5) % 4],
      internRow(Math.max(0, interns - 1)) - 70,
    ),
    west: upper
      ? Math.min(-280, -72 - Math.ceil((10 + interns) / 4) * 80)
      : [-168, -320, -208, -264, -144, -344][seed % 6],
  }
}

// Only rooms on the same street share a setback. Reserve space for all
// storeys so even a long upstairs study can be resolved from a world point.
export function streets(
  lots: Lot[],
  teams: Team[][],
  seeds: number[],
  commons: Commons[],
  previous?: Plan,
): Campus {
  // Removing a tenant leaves a garden. Keep the streets and fence in place
  // until the next visit: someone may still be walking on an outer path.
  const bounds = previous?.campus
  const first = Math.min(bounds?.rows[0].index ?? 0, ...lots.map((s) => s.row))
  const last = Math.max(bounds?.rows.at(-1)?.index ?? 0, ...lots.map((s) => s.row))
  const rows: Row[] = Array.from({ length: last - first + 1 }, (_, i) => {
    const old = previous?.wings[0].project.id
      ? previous.campus.rows.find((row) => row.index === i + first)
      : undefined
    return {
      index: i + first,
      y: 0,
      north: old ? old.north - old.y : -344,
      bottom: old?.bottom ?? 128,
      path: 0,
      wings: [],
    }
  })
  for (const [i, lot] of lots.entries()) {
    const row = rows[lot.row - first]
    for (const [level, team] of teams[i].entries()) {
      const { west, east } = depth(team.interns.length, level > 0, seeds[i])
      row.north = Math.min(row.north, Math.floor((Math.min(-280, west, east) - 64) / 8) * 8)
    }
    row.bottom = Math.max(row.bottom, commons[i].tea.bottom, commons[i].lobby.bottom)
  }
  const paired = lots.some((l) => l.column === 0 && l.row === 0) && lots.some((l) => l.column === 1 && l.row === 0)
  if (paired) rows[-first].bottom = Math.max(rows[-first].bottom, 528)
  const extent = (row: Row) => row.bottom + (row.index === 0 && !paired ? 464 : 104)
  for (let i = 1 - first; i < rows.length; i++) rows[i].y = rows[i - 1].y + extent(rows[i - 1]) - rows[i].north
  for (let i = -first - 1; i >= 0; i--) rows[i].y = rows[i + 1].y + rows[i + 1].north - extent(rows[i])
  for (const row of rows) {
    row.north += row.y
    row.path = row.y + row.bottom + 48
  }
  const single = !bounds?.lastColumn && lots.length === 1 && lots[0].column === 0 && lots[0].row === 0
  const firstColumn = Math.min(bounds?.firstColumn ?? 0, ...lots.map((lot) => lot.column))
  const lastColumn = Math.max(bounds?.lastColumn ?? 0, single ? 0 : 1, ...lots.map((lot) => lot.column))
  const edge = (span + laneWidth) / 2
  const lanes = [columnX(firstColumn) - edge]
  for (let i = firstColumn + 1; i <= lastColumn; i++) if (i % 2 === 0) lanes.push(columnX(i) - edge)
  lanes.push(columnX(lastColumn) + edge)
  const court = { x: single ? 0 : span / 2, y: paired ? 152 : rows[-first].path }
  return {
    rows,
    lanes,
    firstColumn,
    lastColumn,
    court,
    shop: { x: court.x, y: court.y + 184 },
    left: lanes[0] - 52,
    right: lanes.at(-1)! + 52,
    north: rows[0].north - 48,
    south: rows.at(-1)!.y + extent(rows.at(-1)!),
  }
}

export function rowAt(campus: Campus, y: number) {
  return campus.rows.findLast((row) => y >= row.north) ?? campus.rows[0]
}
