import type { Plot } from './gardenPixels'
import { stamp } from './gardenPixels'
import type { Portal } from '../world/plan'

const brass = { d: '#573423', b: '#90552b', m: '#cb8343', h: '#ffda80', l: '#fff4c5' }

// Profile view of the doors at the exposed ends of a gallery.
// The two posts match the ends of the collision wall, leaving the walk open.
export function arcade(p: Plot, { x, y, side }: Portal) {
  const local: Plot = (ink, u, v, w = 1, h = 1) => p(ink, x + (side > 0 ? u : -u - w), y + v, w, h)
  local('#4c37262e', -10, -34, 25, 80)
  for (let i = -3; i < 3; i++) {
    const v = 10 * i
    local('#aa906c', -4, v, 17, 10)
    local(i % 2 ? '#e2c39b' : '#ebd2a8', -3, v, 15, 9)
    local('#fff0bf', -3, v, 15)
    local('#d8b689', i % 2 ? 7 : 1, v + 3, 5)
  }
  for (const v of [-37, 56]) {
    const h = v < 0 ? 20 : 29
    local('#573728', -9, v - h, 13, h)
    local('#c58a4f', -7, v - h + 2, 9, h - 4)
    local('#e7b770', -6, v - h + 2, 3, h - 4)
    local('#885531', -2, v - h + 2, 2, h - 4)
    for (const k of [v - h - 2, v - 5]) {
      local('#4e3325', -11, k, 17, 6)
      local('#b77c41', -10, k + 1, 15, 4)
      local('#ffdd8d', -10, k + 1, 15)
    }
    stamp(local, brass, -8, v - h - 14, [
      '....dd...',
      '...dhhd..',
      '..dhhmmd.',
      '.dbbbbbbd',
      '..dlhlhd.',
      '..dlhlhd.',
      '..dhlhmd.',
      '..dmmmmd.',
      '.dbbbbbbd',
      '...dmd...',
      '...ddd...',
    ])
  }
}
