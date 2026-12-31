import { glyphs } from '../art/glyphs'
import { readLocal, writeLocal } from '../storage'
import type { Plan } from './plan'
import type { Project } from '../data'
import { capacity } from './levels'
import { hash } from './seed'

export const workshops = [
  '星象魔法教室',
  '炼金实验室',
  '营造工坊',
  '藏书楼',
  '水榭画室',
  '机器人修造间',
  '现代办公室',
] as const
const glyphCount = glyphs.length
type Office = { site?: number; seed: number; badge: number; theme: number }
type Station = { project: string; level: number; slot?: number; internSlot?: number }
export type Assignments = { offices: Map<string, Office>; seats: Map<string, Station> }

const natural = (n: number, limit: number) => Number.isSafeInteger(n) && n >= 0 && n < limit

// Only ids and small integers persist. Never deserialize world coordinates,
// project names, chat contents or the previous session's presence state.
export function readAssignments(data: string | null): Assignments | undefined {
  if (!data) return
  try {
    const { buildings, stations } = JSON.parse(data)
    const offices = new Map<string, Office>()
    const seats = new Map<string, Station>()
    const used = new Set<number>()
    const badges = new Set<number>()
    for (const [id, site, seed, badge, theme] of buildings) {
      if (
        !id ||
        typeof id !== 'string' ||
        offices.has(id) ||
        badges.has(badge) ||
        (site !== null && (!natural(site, 10000) || used.has(site))) ||
        !natural(seed, 2 ** 32 + 6) ||
        !natural(badge, 1000000) ||
        !natural(theme, workshops.length)
      )
        continue
      if (site !== null) used.add(site)
      badges.add(badge)
      offices.set(id, { site: site ?? undefined, seed, badge, theme })
    }
    for (const [id, project, level, slot, internSlot] of stations) {
      if (
        typeof id !== 'string' ||
        !offices.has(project) ||
        !natural(level - 1, 1000) ||
        typeof level !== 'number'
      )
        continue
      if (natural(slot, capacity)) seats.set(id, { project, level, slot })
      else if (natural(internSlot, 1024)) seats.set(id, { project, level, internSlot })
    }
    return { offices, seats }
  } catch {
    return
  }
}

export class Register {
  private key: string
  saved: Assignments
  constructor(username: string) {
    this.key = 'studio:assignments:1:' + username
    this.saved = readAssignments(readLocal(this.key)) ?? { offices: new Map(), seats: new Map() }
  }
  save(plan: Plan) {
    const offices: Assignments['offices'] = new Map()
    const seats: Assignments['seats'] = new Map()
    const used = new Set<number>()
    for (const w of plan.wings) {
      offices.set(w.project.id, { site: w.lot.index, seed: w.seed, theme: w.theme, badge: w.badge })
      used.add(w.lot.index)
    }
    // A missing office keeps its crest, not a vacant lot. A returning
    // worker can reuse a desk only if nobody else has taken it.
    for (const [id, w] of this.saved.offices) {
      if (offices.has(id)) continue
      offices.set(id, w.site !== undefined && used.has(w.site) ? { ...w, site: undefined } : w)
    }
    const placed = new Set<string>()
    const remember = (id: string, s: Station) => {
      const { project, level, slot, internSlot } = s
      const key = JSON.stringify([project, level, slot, internSlot])
      if (!placed.has(key)) {
        placed.add(key)
        seats.set(id, { project, level, slot, internSlot })
      }
    }
    for (const [id, s] of plan.seats) remember(id, s)
    for (const [id, s] of this.saved.seats) {
      if (seats.size >= plan.seats.size + 2048) break
      if (!seats.has(id)) remember(id, s)
    }
    this.saved = { offices, seats }
    const buildings = Array.from(offices, ([id, w]) => [id, w.site, w.seed, w.badge, w.theme])
    const stations = Array.from(seats, ([id, s]) => [id, s.project, s.level, s.slot, s.internSlot])
    writeLocal(this.key, JSON.stringify({ buildings, stations }))
  }
}

// Assign a fresh silhouette before repeating any motif with another enamel.
// Resolve simultaneous arrivals by stable id, not by their live activity.
export function identities(projects: Project[], previous?: Plan, saved?: Assignments) {
  const result = new Map<string, Pick<Office, 'badge' | 'theme'>>()
  const used = new Set<number>()
  const counts = workshops.map(() => 0)
  function keep(id: string, badge: number, theme: number) {
    counts[theme]++
    used.add(badge)
    result.set(id, { badge, theme })
  }
  for (const { id } of projects) {
    const prior = previous?.byProject.get(id) ?? saved?.offices.get(id)
    if (prior && !used.has(prior.badge)) keep(id, prior.badge, prior.theme)
  }
  for (const item of saved?.offices.values() ?? []) used.add(item.badge)
  for (const id of projects.map((p) => p.id).sort()) {
    if (result.has(id)) continue
    const n = hash(id)
    let theme = n % counts.length
    const min = Math.min(...counts)
    while (counts[theme] !== min) theme = (theme + 1) % counts.length
    let i = 0
    const badge = () => Math.floor(i / glyphCount) * glyphCount + ((n + 29 * i) % glyphCount)
    while (used.has(badge())) i++
    keep(id, badge(), theme)
  }
  return result
}
