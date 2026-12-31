import type { Actor, Life } from './life'
import type { Garden } from './pets'
import type { Target } from './targets'

export type Event =
  | { type: 'person'; id: string }
  | { type: 'files' | 'new'; project: string }
  | { type: 'atlas' | 'journal' | 'home' | 'badge' }
  | { type: 'discover'; kind: string; label: string }
  | { type: 'area'; label: string; project: string }
  | { type: 'notice'; label: string }
  | { type: 'sound'; kind: 'step' | 'door' | 'paper' }

const finds: Record<string, string> = {
  cat: '橘猫蹭了蹭你的手',
  rabbit: '白兔抖了抖耳朵',
  fountain: '水池里闪过一枚硬币',
  coffee: '手冲咖啡',
  printer: '印出一张小猫照片',
  bird: '麻雀歪了歪头',
  water: '喝了杯凉水',
}

const goods = {
  market: ['bun', '肉桂卷 · 送给同事'],
  pastry: ['berry', '草莓 · 喂白兔'],
  produce: ['seed', '鸟食 · 喂麻雀'],
} as const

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
export function encounter(life: Life, hero: Actor, garden: Garden, a: Target): Event | undefined {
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
    switch (a.kind) {
      case 'market':
      case 'pastry':
      case 'produce': {
        const [item, label] = goods[a.kind]
        hero.holding = item
        a.touchedUntil = life.time + 3
        return { type: 'discover', kind: 'market', label }
      }
      case 'curio':
        a.touchedUntil = life.time + 6
        return { type: 'sound', kind: 'paper' }
      case 'presentation':
      case 'conference':
        a.touchedUntil = life.time + 8
        return { type: 'notice', label: conference(life, a.project, a.kind === 'conference') }
      case 'bookcase':
        if (a.project) return { type: 'files', project: a.project }
        break
      case 'desk':
      case 'bench':
        return a.project ? { type: 'new', project: a.project } : { type: 'home' }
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
    if (fed) {
      hero.holding = undefined
      return { type: 'discover', kind: a.kind, label: a.kind === 'bird' ? '又飞来了几只麻雀' : '白兔接过了草莓' }
    }
  }
  if (finds[a.kind]) return { type: 'discover', kind: a.kind, label: finds[a.kind] }
}
