import type { Life, Worker } from './life'
import { wingOn, type Spot } from './plan'
import { addressOf, type Address } from './address'

export type Visit = {
  kind: 'meeting' | 'shop' | 'garden' | 'coffee'
  goal: Address
  index: number
  depart: number
  duration: number
}
type Invite = (person: Worker, trip: Visit) => void

// Stagger departures so a group leaving the same floor does not form a single sprite.
function send(life: Life, people: Worker[], places: Spot[], kind: Visit['kind'], invite: Invite) {
  people.forEach((a, i) =>
    invite(a, {
      kind,
      goal: addressOf(life.plan, places[i]),
      index: i,
      depart: life.time + i * 0.85,
      duration: kind === 'meeting' ? 21 : kind === 'coffee' ? 6 : 9 + i * 2,
    }),
  )
}

export function assemble(life: Life, project: string, invite: Invite) {
  const team = [...life.staff.values()].filter(
    (a) => a.person.project === project && a.person.state === 'busy' && a.action !== 'leave',
  )
  if (team.some((a) => a.visit?.kind === 'meeting')) return false
  const people = team
    .filter((a) => !a.path.length && a.action === 'work')
    .sort((a, b) => Number(a.person.intern) - Number(b.person.intern) || a.level - b.level)
    .slice(0, 4)
  if (people.length < 2) return false
  const { x, y } = life.plan.byProject.get(project)!
  send(
    life,
    people,
    [
      { x: x - 190, y: y + 296 },
      { x: x - 146, y: y + 342 },
      { x: x - 146, y: y + 296 },
      { x: x - 190, y: y + 342 },
    ],
    'meeting',
    invite,
  )
  return true
}

type Room = { project: string; level: number }

function refreshments(life: Life, stop: Room, turn: number, invite: Invite) {
  const room = wingOn(life.plan, stop.project, stop.level)
  if (!room) return
  const members: Worker[] = []
  for (const id of room.members) {
    const a = life.staff.get(id)
    if (a?.action === 'break' && !a.path.length && a.entering <= life.time) members.push(a)
  }
  if (members.length < 4) return
  const { x, y, west, level, seed } = room
  const bar =
    level === 1
      ? [
          { x: x + 78, y: y + 146 },
          { x: x + 236, y: y + 142 },
        ]
      : [
          { x: x - 240, y: y + west + 38, level },
          { x: x - 176, y: y + west + 44, level },
        ]
  const i = (seed + turn * 3) % members.length
  const n = members.length < 7 ? 1 : 2
  send(life, [members[i], members[(i + 3) % members.length]].slice(0, n), bar, 'coffee', invite)
}

export class Outings {
  private nextMeeting = 18
  private nextBreak = 32
  private nextCoffee = 9
  private nextGroup = 0
  private coffee: Room[] = []
  private meetings: string[] = []
  private turn = 0
  tick(life: Life, invite: Invite) {
    // Draw up a rota, then ask just one group to walk per turn. Re-check
    // membership when it is their turn, after any status or layout changes.
    if (life.time >= this.nextCoffee && !this.coffee.length) {
      this.nextCoffee = life.time + 24
      this.coffee = life.plan.wings
        .flatMap((w) => Array.from({ length: w.total }, (_, i) => ({ project: w.project.id, level: i + 1 })))
        .reverse()
    }
    if (life.time >= this.nextMeeting && !this.meetings.length) {
      this.nextMeeting = life.time + 112
      const departments = new Set<string>()
      for (const a of life.staff.values()) if (a.person.state === 'busy') departments.add(a.person.project)
      this.meetings = [...departments].reverse()
    }
    if (life.time >= this.nextGroup) {
      if (this.meetings.length) {
        assemble(life, this.meetings.pop()!, invite)
        this.nextGroup = life.time + 0.35
      } else if (this.coffee.length) {
        refreshments(life, this.coffee.pop()!, Math.floor(life.time / 24), invite)
        this.nextGroup = life.time + 0.12
      }
    }
    if (life.time < this.nextBreak) return
    this.nextBreak = life.time + 29
    const staff = [...life.staff.values()]
    const kind = this.turn++ % 2 ? 'garden' : 'shop'
    if (staff.some((a) => a.visit?.kind === kind)) return
    const group = staff.filter(
      (a) => a.person.state === 'idle' && a.action === 'break' && !a.path.length && a.entering <= life.time,
    )
    if (!group.length) return
    const offset = (this.turn * 7) % group.length
    const people = [...group.slice(offset), ...group.slice(0, offset)].slice(0, 2)
    const { x, y } = life.plan[kind === 'shop' ? 'shop' : 'court']
    const stops =
      kind === 'shop'
        ? [
            { x: x + 113, y: y + 94 },
            { x: x - 52, y: y + 89 },
          ]
        : [
            { x: x - 60, y: y + 56 },
            { x: x + 63, y: y + 66 },
          ]
    send(life, people, stops, kind, invite)
  }
}

export function pause(a: Worker, visit: Visit, t: number) {
  const turn = Math.floor(t / 2.4) % 4
  if (visit.kind === 'meeting') {
    a.dir = visit.index % 2 ? 'up' : 'down'
    a.pose = a.dir === 'down' && turn === visit.index ? 'read' : 'sit'
  } else {
    a.dir = visit.kind === 'shop' ? 'up' : visit.index ? 'left' : 'right'
    if (visit.kind === 'coffee' && a.until - t > 4) a.dir = 'up'
    a.pose = a.dir === 'up' ? 'stand' : 'sip'
  }
}
