import { distance, type Floor, type Point, type Rect } from './geometry'
import { sceneAt, type Item } from './plan'
import type { Actor, Life, Worker } from './life'

import type { Animal } from './pets'
import type { Stair } from './stairs'
export type Target = Worker | Item | Animal | Stair
export const goods = { market: 'bun', pastry: 'berry', produce: 'seed' } as const

export function isCounter(target: Target): target is Item & { kind: keyof typeof goods } {
  return 'width' in target && target.kind in goods
}

export function alreadyHolding(hero: Actor, target: Target) {
  return isCounter(target) && goods[target.kind] === hero.holding
}

function interactable(a: Item) {
  return ![
    'chair',
    'lamp',
    'flower',
    'plant',
    'tuft',
    'bush',
    'tree',
    'bamboo',
    'rock',
    'fence',
    'table',
  ].includes(a.kind)
}
export function nearbyTargets(life: Life, hero: Actor, floor: Floor, animals: Animal[], p: Point) {
  const scene = sceneAt(life.plan, hero)
  const targets: Target[] = []
  const local = (a: Point) => Math.abs(p.x - a.x) <= 52 && Math.abs(p.y - a.y) <= 72
  for (const a of life.staff.values())
    if (local(a) && a.action !== 'leave' && a.entering <= life.time && sceneAt(life.plan, a) === scene)
      targets.push(a)
  return targets.concat(
    animals,
    scene.stairs,
    scene.items.filter((a) => {
      if (!local(a) || !interactable(a)) return false
      if (a.kind !== 'seat' && a.kind !== 'sofa') return true
      const offset = a.kind === 'sofa' ? 8 : 0
      const empty = (x: number) => floor.free({ x, y: a.y + 3 })
      return empty(a.x - offset) || empty(a.x + offset)
    }),
  )
}

export function reach(a: Target) {
  if ('kind' in a && a.kind === 'curio') return 38
  return 'width' in a ? (a.kind === 'bookcase' ? 40 : Math.max(a.width / 2 + 7, 25)) : 24
}
const heights: Partial<Record<Item['kind'], number>> = {
  bookcase: 46,
  market: 68,
  conference: 36,
  presentation: 48,
  pastry: 42,
  produce: 42,
  curio: 42,
}
export function targetHeight(a: Target) {
  if ('person' in a) return 34 + Math.round(8 * a.seated)
  if ('moving' in a) return a.kind === 'bird' ? 10 : 18
  return a.kind === 'stairs' ? 54 : (heights[a.kind] ?? 31)
}

// An interaction with furniture in front of the visitor must not cover their face.
export function promptY(a: Target, player: Point) {
  const y = Math.round(a.y) - targetHeight(a) - 2
  return Math.abs(player.x - a.x) < 23 && y < player.y + 12 ? Math.min(y, Math.round(player.y) - 37) : y
}

// Anchor the name over its speaker. If a passer-by would lose their
// face, keep the name beside the speech mark instead of over their head.
export function nameAnchor(
  focus: Target,
  hero: Point,
  people: Worker[],
  view: Rect,
  width: number,
  height: number,
) {
  const pad = Math.min(width / 2 + 3, view.w / 2)
  const clip = (x: number) => Math.max(view.x + pad, Math.min(view.x + view.w - pad, x))
  const y = promptY(focus, hero)
  const top = view.y + height + 1
  const bottom = view.y + view.h - 2
  const home = { x: clip(focus.x), y: Math.max(top, Math.min(y - 12, bottom)) }
  const clear = ({ x, y }: Point) =>
    !people.some((a) => {
      if (a === focus || Math.abs(a.x - x) > width / 2 + 7) return false
      const head = a.y - 25 - 6 * a.seated
      return y >= head - 8 && y - height <= head + 8
    })
  if (clear(home)) return home
  for (const offset of [-10 - pad, 18 + pad]) {
    const x = clip(focus.x + offset)
    if (Math.abs(x - focus.x) < pad + 6) continue
    const at = { x, y: Math.min(bottom, Math.max(top, y + Math.min(height / 2, 4))) }
    if (clear(at)) return at
  }
  for (let v = home.y - 6; v >= Math.max(top, home.y - 36); v -= 6) {
    const at = { x: home.x, y: v }
    if (clear(at)) return at
  }
  return home
}

export const exhibits = ['转动天球仪', '喂鱼', '寻找蝴蝶', '转动唱片', '看看雕像', '开动小火车']

export function near(p: Point, targets: Target[], hit = false) {
  let best: Target | undefined,
    d = Infinity
  for (const a of targets) {
    const person = 'person' in a
    const w = 'width' in a ? a.width : 22
    const h = targetHeight(a)
    if (hit && (Math.abs(a.x - p.x) > w / 2 + 2 || p.y < a.y - h || p.y > a.y + 5)) continue
    const dist = distance(p, { x: a.x, y: a.y - (hit ? h / 2 : 0) })
    if (!hit && dist > reach(a)) continue
    const score = dist - (person ? 12 : 0)
    if (score < d) {
      d = score
      best = a
    }
  }
  return best
}

const actions: Partial<Record<Exclude<Target, Worker>['kind'], string>> = {
  conference: '召集碰头会',
  presentation: '项目进度',
  market: '领肉桂卷',
  pastry: '拿草莓',
  produce: '拿鸟食',
  desk: '新会话',
  bench: '新会话',
  clock: '看时间',
  board: '查看地图',
  bookcase: '查阅文件',
  seat: '坐下',
  sofa: '坐下',
  printer: '打印照片',
  water: '喝水',
  coffee: '冲咖啡',
  cat: '摸摸橘猫',
  rabbit: '摸摸白兔',
  bird: '逗麻雀',
  fountain: '许愿',
}

export function describe(target: Target, staff: Map<string, Worker>, name: (worker: Worker) => string) {
  if ('person' in target) return name(target)
  if (target.kind === 'curio') return exhibits[target.variant]
  if (target.kind === 'stairs') return (target.to > target.level ? '上楼' : '下楼') + ' · ' + target.to + ' 楼'
  if ('owner' in target && target.owner) {
    const owner = staff.get(target.owner)
    if (owner)
      return (owner.level !== (target.level ?? 1) || distance(owner, target) > 28 ? '去找' : '') + name(owner)
  }
  if ((target.kind === 'desk' || target.kind === 'bench' || target.kind === 'bookcase') && !target.project)
    return '工作台'
  return actions[target.kind] ?? ''
}
