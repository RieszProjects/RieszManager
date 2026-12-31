import { distance, type Point } from './geometry'
import type { Item } from './plan'
import type { Worker } from './life'

import type { Animal } from './pets'
import type { Stair } from './stairs'
export type Target = Worker | Item | Animal | Stair
export function interactable(a: Item) {
  return !['chair', 'lamp', 'flower', 'plant', 'tuft', 'bush', 'tree', 'fence', 'table'].includes(a.kind)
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
  if (target.kind === 'desk' && !target.project) return '工作台'
  return actions[target.kind] ?? ''
}
