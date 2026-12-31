import { areaAt } from './plan'
import { sharedRoom } from './commons'
import { meetingHost } from './outings'
import type { Actor, Life } from './life'
import type { Garden } from './pets'
import { goods, type Target } from './targets'

export type Event =
  | { type: 'person'; id: string }
  | { type: 'files' | 'new'; project: string }
  | { type: 'atlas' | 'journal' | 'home' | 'badge' }
  | { type: 'discover'; kind: string }
  | { type: 'area'; label: string; project: string; passing: boolean }
  | { type: 'notice'; label: string }
  | { type: 'sound'; kind: 'step' | 'door' | 'paper' }

// A shared reading shelf, front desk and whiteboard follow the visiting
// team. During a meeting, its own board reports the group at the table.
export function hostFor(life: Life, a: Target, visiting?: string) {
  if (!('project' in a) || a.level !== 1) return
  if (!['bookcase', 'desk', 'bench', 'conference', 'presentation'].includes(a.kind)) return
  const w = life.plan.byProject.get(a.project)
  if (!w || w.common.projects.length === 1 || !sharedRoom(areaAt(w, a), 1)) return
  const meeting = a.kind === 'conference' || a.kind === 'presentation' ? meetingHost(life, a.project) : undefined
  const id = meeting ?? (visiting && w.common.projects.includes(visiting) ? visiting : a.project)
  return life.plan.byProject.get(id)?.project
}

function conference(life: Life, project: string, invite: boolean) {
  const team = [...life.staff.values()].filter((s) => s.person.project === project && s.action !== 'leave')
  if (invite) {
    const group = team.filter((s) => s.visit?.kind === 'meeting')
    if (group.length) return `碰头会 · ${group.length} 人`
    return life.meet(project) ? '同事们正赶来开会' : '需要两位正在工位上工作的同事'
  }
  const count = (state: string) => team.filter((s) => s.person.state === state).length
  return `工作中 ${count('busy')} · 等待确认 ${count('waiting')} · 空闲 ${count('idle')}`
}

// These encounters may change the scene or open a sheet. None sends a work message.
export function encounter(
  life: Life,
  hero: Actor,
  garden: Garden,
  a: Target,
  visiting?: string,
): Event | undefined {
  if ('person' in a) {
    if (a.action === 'leave' || a.entering > life.time) return
    if (hero.holding === 'bun') {
      hero.holding = undefined
      a.snackUntil = life.time + 12
      a.thanksUntil = life.time + 3
    }
    return { type: 'person', id: a.person.id }
  }
  if ('project' in a) {
    const host = hostFor(life, a, visiting)
    const project = host?.id ?? a.project
    switch (a.kind) {
      case 'market':
      case 'pastry':
      case 'produce': {
        hero.holding = goods[a.kind]
        a.touchedUntil = life.time + 3
        return { type: 'discover', kind: 'market' }
      }
      case 'coffee':
      case 'water':
      case 'printer':
      case 'fountain':
        a.touchedUntil = life.time + 1.5
        return { type: 'discover', kind: a.kind }
      case 'curio':
        a.touchedUntil = life.time + 6
        return { type: 'sound', kind: 'paper' }
      case 'presentation':
      case 'conference': {
        a.touchedUntil = life.time + 8
        return {
          type: 'notice',
          label: (host ? host.name + ' · ' : '') + conference(life, project, a.kind === 'conference'),
        }
      }
      case 'bookcase':
        return project ? { type: 'files', project } : { type: 'home' }
      case 'desk':
      case 'bench':
        return project ? { type: 'new', project } : { type: 'home' }
      case 'clock':
        return {
          type: 'notice',
          label: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        }
      case 'board':
        return { type: 'journal' }
    }
  }
  if ('moving' in a) {
    const fed = (a.kind === 'rabbit' && hero.holding === 'berry') || (a.kind === 'bird' && hero.holding === 'seed')
    garden.touch(a, hero, life.time, fed)
    if (fed) hero.holding = undefined
    return { type: 'discover', kind: a.kind }
  }
}
