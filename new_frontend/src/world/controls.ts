import { face, walk, type Actor } from './life'
import type { Floor, Point } from './geometry'
import type { Scene } from './plan'
import { runSpeed, slide, walkSpeed } from './travel'

export function direction(keys: Set<string>, stick: Point) {
  const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  const x = key('d', 'arrowright') - key('a', 'arrowleft')
  const y = key('s', 'arrowdown') - key('w', 'arrowup')
  if (x || y) return { x, y, speed: keys.has('shift') ? runSpeed : walkSpeed }
  // Keep small adjustments precise. Blend into a run without a jump at the rim.
  const tilt = Math.min(1, Math.hypot(stick.x, stick.y))
  if (tilt) return { ...stick, speed: 64 + (runSpeed - 64) * tilt ** 2 }
}

export function steer(h: Actor, scene: Scene, floor: Floor, move: Point & { speed: number }, dt: number) {
  const { x: dx, y: dy, speed } = move
  const length = Math.max(1, Math.hypot(dx, dy))
  const steps = Math.max(1, Math.ceil((dt * speed) / 2))
  const step = (speed * dt) / length / steps
  const p = { x: h.x, y: h.y }
  for (let i = 0; i < steps; i++) {
    if (floor.free({ x: p.x + dx * step, y: p.y })) p.x += dx * step
    else if (!dy && dx) {
      const entry = scene.portals.find(
        (door) => (door.x - p.x) * dx >= 0 && Math.abs(door.x - p.x) < 14 && Math.abs(door.y - p.y) < 37,
      )
      if (entry) {
        const y = p.y + Math.sign(entry.y - p.y) * step
        if (floor.free({ x: p.x, y })) p.y = y
      }
    }
    if (floor.free({ x: p.x, y: p.y + dy * step })) p.y += dy * step
    else if (!dx && dy) slide(scene, floor, p, dy * step)
  }
  if (p.x !== h.x || p.y !== h.y) walk(h, p.x - h.x, p.y - h.y)
  else {
    h.pose = 'stand'
    face(h, dx, dy)
  }
}
