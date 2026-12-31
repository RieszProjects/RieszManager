import type { Lot } from './campus'
import type { Team } from './levels'
import type { Wing, Area, Plan } from './plan'

// All offsets use the centre line of the shared meeting room. Outings
// seat people on these same chairs, four pixels in front of the wheels.
export const meetingTable = {
  y: 309,
  chairs: [
    [-18, 265],
    [18, 319],
    [18, 265],
    [-18, 319],
  ],
} as const

export const boardSide = (wing: Wing) => (wing.seed % 3 === 1 ? 1 : -1)

export const loungeStride = 68
export type Bay = { kind: 'tea' | 'lobby'; x: number; bottom: number; host: string }
export type Commons = {
  tea: Bay
  lobby: Bay
  projects: string[]
  guests: Map<string, number>
}

export function sharedRoom(area: Area, level: number) {
  return area === 'shop' || (level === 1 && (area === 'tea' || area === 'lobby' || area === 'meeting'))
}

export function bayAt(wing: Wing, x: number) {
  return wing.bays.find((b) => Math.abs(x - b.x) <= 120)
}

// A pair of neighbours shares a salon and a tea house. Either can stand
// alone when the other plot is still a garden. Leave the inner two bays
// beside the central spring open to the sky.
export function gather(lots: Lot[], ids: string[], teams: Team[][], xs: number[], previous?: Plan) {
  const groups = new Map<string, number[]>()
  const byOffice = new Map<string, Commons>()
  lots.forEach(({ row, column }, i) => {
    const key = row + '/' + Math.floor(column / 2)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(i)
  })
  for (const members of groups.values()) {
    members.sort((a, b) => xs[a] - xs[b])
    const [left, right = left] = members
    const { row, column } = lots[left]
    const pair = Math.floor(column / 2)
    const variant = Math.abs(pair * 3 + row * 5) % 4
    const guests = new Map<string, number>()
    const occupants = members.flatMap((i) =>
      [...teams[i][0].staff, ...teams[i][0].interns].flatMap((p) => (p ? [p.id] : [])),
    )
    const prior = previous?.byProject.get(ids[left])?.common ?? previous?.byProject.get(ids[right])?.common
    const reserved = new Set<number>()
    for (const id of occupants) {
      const seat = prior?.guests.get(id)
      if (seat !== undefined) {
        guests.set(id, seat)
        reserved.add(seat)
      }
    }
    let seat = 0
    for (const id of occupants)
      if (!guests.has(id)) {
        while (reserved.has(seat)) seat++
        guests.set(id, seat++)
      }
    const teaRows = Math.max(2, Math.ceil((Math.max(0, ...guests.values()) + 3) / 6))
    const a = { x: xs[left] + (left !== right && variant === 2 ? 168 : -168), host: ids[left] }
    const b = { x: xs[right] + (left !== right && variant === 3 ? -168 : 168), host: ids[right] }
    const swap = left !== right && variant % 2 === 0
    const common: Commons = {
      tea: {
        kind: 'tea',
        ...(swap ? a : b),
        bottom: Math.max(prior?.tea.bottom ?? 0, 264 + (teaRows - 1) * loungeStride),
      },
      lobby: { kind: 'lobby', ...(swap ? b : a), bottom: 376 },
      projects: members.map((i) => ids[i]),
      guests,
    }
    for (const id of common.projects) byOffice.set(id, common)
  }
  return ids.map((id) => byOffice.get(id)!)
}
