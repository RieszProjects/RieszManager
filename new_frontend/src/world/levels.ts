import type { Assignments } from './register'
import type { Person } from '../data'
import type { Plan } from './plan'

export const capacity = 10
export type Team = { staff: (Person | undefined)[]; interns: (Person | undefined)[] }

function team(): Team {
  return { staff: Array(capacity).fill(undefined), interns: [] }
}

// Keep occupied desks across live refreshes, filling vacancies before adding a floor.
// Retain the stairs during a visit even if the last colleague upstairs leaves.
export function allocate(project: string, members: Person[], previous?: Plan, saved?: Assignments) {
  const count = previous?.byProject.get(project)?.total ?? 1
  const levels = Array.from({ length: count }, team)
  const assigned = new Map<string, Team>()
  const waiting: Person[] = []
  for (const person of members) {
    if (person.intern) continue
    const seat = previous?.seats.get(person.id) ?? saved?.seats.get(person.id)
    if (!seat || seat.project !== project || seat.slot === undefined) {
      waiting.push(person)
      continue
    }
    while (levels.length < seat.level) levels.push(team())
    const floor = levels[seat.level - 1]
    if (floor.staff[seat.slot]) {
      waiting.push(person)
      continue
    }
    floor.staff[seat.slot] = person
    assigned.set(person.id, floor)
  }
  let i = 0
  for (const person of waiting) {
    while (levels[i]?.staff.every(Boolean)) i++
    const floor = levels[i] ?? (levels[i] = team())
    floor.staff[floor.staff.indexOf(undefined)] = person
    assigned.set(person.id, floor)
  }
  // Keep the last row while it can still contain somebody walking out.
  const queues = new Map<Team, Person[]>()
  for (const [index, level] of levels.entries()) {
    const wing = index ? previous?.upstairs.get(project)?.[index - 1]?.wings[0] : previous?.byProject.get(project)
    level.interns = Array(wing?.internCapacity ?? 0).fill(undefined)
    queues.set(level, [])
  }
  for (const person of members) {
    if (!person.intern) continue
    const floor = assigned.get(person.mentor ?? person.session) ?? levels[0]
    const seat = previous?.seats.get(person.id) ?? saved?.seats.get(person.id)
    if (
      seat?.project === project &&
      seat.internSlot !== undefined &&
      levels[seat.level - 1] === floor &&
      !floor.interns[seat.internSlot]
    ) {
      while (floor.interns.length <= seat.internSlot) floor.interns.push(undefined)
      floor.interns[seat.internSlot] = person
    } else queues.get(floor)!.push(person)
  }
  for (const [level, queue] of queues) {
    let i = 0
    for (const p of queue) {
      while (level.interns[i]) i++
      level.interns[i++] = p
    }
  }
  return levels
}
