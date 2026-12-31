import type { Project } from '../data'
import type { Plan, Spot, Wing } from './plan'
import type { Team } from './levels'
import { internRow } from './studios'

export const span = 576
export const laneWidth = 144
export const loungeStride = 72
export const columnX = (column: number) => span * column + Math.floor(column / 2) * laneWidth

export type Lot = { column: number; row: number }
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
function* sites(): Generator<Lot, never> {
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

export function allot(projects: Project[], previous?: Plan) {
  const old = projects.map(({ id }) => previous?.byProject.get(id)?.lot)
  const occupied = new Set(old.flatMap((lot) => (lot ? [lot.column + ':' + lot.row] : [])))
  const free = sites()
  return old.map((lot) => {
    if (lot) return lot
    while (true) {
      const site = free.next().value
      if (!occupied.has(site.column + ':' + site.row)) return site
    }
  })
}

export function depth(interns: number, upper: boolean, seed: number) {
  return {
    top: -280,
    east: Math.min(-280 - ((seed >>> 3) % 3) * 24, internRow(Math.max(0, interns - 1)) - 70),
    west: upper ? Math.min(-280, -72 - Math.ceil((10 + interns) / 4) * 80) : -280 - (seed % 3) * 24,
  }
}

// Only rooms on the same street share a setback. Reserve space for all
// storeys so even a long upstairs study can be resolved from a world point.
export function streets(lots: Lot[], teams: Team[][], seeds: number[], previous?: Plan): Campus {
  // Removing a tenant leaves a garden. Keep the streets and fence in place
  // until the next visit: someone may still be walking on an outer path.
  const bounds = previous?.campus
  const first = Math.min(bounds?.rows[0].index ?? 0, ...lots.map((s) => s.row))
  const last = Math.max(bounds?.rows.at(-1)?.index ?? 0, ...lots.map((s) => s.row))
  const rows: Row[] = Array.from({ length: last - first + 1 }, (_, i) => {
    const old = previous?.campus.rows.find((row) => row.index === i + first)
    return {
      index: i + first,
      y: 0,
      north: old ? old.north - old.y : -448,
      bottom: old?.bottom ?? 424,
      path: 0,
      wings: [],
    }
  })
  for (const [i, lot] of lots.entries()) {
    const row = rows[lot.row - first]
    for (const [level, team] of teams[i].entries()) {
      const { west, east } = depth(team.interns.length, level > 0, seeds[i])
      row.north = Math.min(row.north, Math.floor((Math.min(west, east) - 112) / 8) * 8)
    }
    const seats = teams[i][0].staff.length + teams[i][0].interns.length
    row.bottom = Math.max(row.bottom, 280 + loungeStride * (Math.ceil((seats + 4) / 6) - 1))
  }
  const extent = (row: Row) => row.bottom + (row.index === 0 ? 512 : 248)
  for (let i = 1 - first; i < rows.length; i++) rows[i].y = rows[i - 1].y + extent(rows[i - 1]) - rows[i].north
  for (let i = -first - 1; i >= 0; i--) rows[i].y = rows[i + 1].y + rows[i + 1].north - extent(rows[i])
  for (const row of rows) {
    row.north += row.y
    row.path = row.y + row.bottom + 64
  }
  const single = !bounds?.lastColumn && lots.length === 1 && lots[0].column === 0 && lots[0].row === 0
  const firstColumn = Math.min(bounds?.firstColumn ?? 0, ...lots.map((lot) => lot.column))
  const lastColumn = Math.max(bounds?.lastColumn ?? 0, single ? 0 : 1, ...lots.map((lot) => lot.column))
  const edge = (span + laneWidth) / 2
  const lanes = [columnX(firstColumn) - edge]
  for (let i = firstColumn + 1; i <= lastColumn; i++) if (i % 2 === 0) lanes.push(columnX(i) - edge)
  lanes.push(columnX(lastColumn) + edge)
  const court = { x: single ? 0 : span / 2, y: rows[-first].path }
  return {
    rows,
    lanes,
    firstColumn,
    lastColumn,
    court,
    shop: { x: court.x, y: court.y + 184 },
    left: lanes[0] - 64,
    right: lanes.at(-1)! + 64,
    north: rows[0].north - 48,
    south: rows.at(-1)!.y + extent(rows.at(-1)!),
  }
}

export function rowAt(campus: Campus, y: number) {
  return campus.rows.findLast((row) => y >= row.north) ?? campus.rows[0]
}
