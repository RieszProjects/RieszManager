import { distance, type Point } from './geometry'
import type { Item } from './plan'
import type { Worker } from './life'

import type { Animal } from './pets'
export type Target = Worker | Item | Animal
export function interactable(a: Item) {
  return !['chair', 'lamp', 'flower', 'plant', 'tuft', 'bush', 'tree', 'fence', 'table'].includes(a.kind)
}
export function reach(a: Target) {
  return 'width' in a ? (a.kind === 'bookcase' ? 40 : Math.max(a.width / 2 + 7, 25)) : 24
}
export function near(p: Point, targets: Target[], hit = false) {
  let best: Target | undefined,
    d = Infinity
  for (const a of targets) {
    const person = 'person' in a
    const w = 'width' in a ? a.width : 22
    const h = person ? 34 : 'moving' in a ? 18 : a.kind === 'bookcase' ? 46 : 31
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
  const owner = 'owner' in target && target.owner ? staff.get(target.owner) : undefined
  if (owner) return (distance(owner, target) > 28 ? '去找' : '') + name(owner)
  if (target.kind === 'desk' && !target.project) return '工作台'
  return actions[target.kind] ?? ''
}
