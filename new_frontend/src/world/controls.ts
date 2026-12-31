import { face, walk, type Actor } from './life'
import type { Floor, Point } from './geometry'
import type { Scene } from './plan'
import { slide } from './travel'

export function direction(keys: Set<string>, stick: Point) {
  const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  const x = key('d', 'arrowright') - key('a', 'arrowleft')
  const y = key('s', 'arrowdown') - key('w', 'arrowup')
  if (x || y) return { x, y, speed: keys.has('shift') ? 132 : 76 }
  if (stick.x || stick.y) return { ...stick, speed: Math.hypot(stick.x, stick.y) > 0.9 ? 112 : 64 }
}

export function steer(h: Actor, scene: Scene, floor: Floor, move: Point & { speed: number }, dt: number) {
  const { x: dx, y: dy, speed } = move
  const length = Math.max(1, Math.hypot(dx, dy))
  const steps = Math.max(1, Math.ceil((dt * speed) / 2))
  const step = (speed * dt) / length / steps
  const p = { x: h.x, y: h.y }
  for (let i = 0; i < steps; i++) {
    if (floor.free({ x: p.x + dx * step, y: p.y })) p.x += dx * step
    if (floor.free({ x: p.x, y: p.y + dy * step })) p.y += dy * step
    else if (!dx && dy) slide(scene, floor, p, dy * step)
  }
  if (p.x !== h.x || p.y !== h.y) walk(h, p.x - h.x, p.y - h.y)
  else {
    h.pose = 'stand'
    face(h, dx, dy)
  }
}
