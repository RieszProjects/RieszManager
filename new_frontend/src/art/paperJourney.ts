import type { Plot } from './gardenPixels'
import { duckling } from './duckling'
import { paperDuck } from './paperDuck'
import type { PaperTrip } from '../world/paperTrip'

type Duck = NonNullable<PaperTrip['duck']>

export function follower(p: Plot, duck: Duck, t: number) {
  const { age, right, lift, color, still } = duck
  const flying = lift > 1
  const flutter = flying ? Math.sin(t * 12) * 2 : 0
  const y = Math.round(-lift + flutter - Math.max(0, 1.85 - age) * 20)
  if (age < 1.55) {
    const f = Math.max(0, age - 0.55)
    paperDuck(
      p,
      0,
      Math.round(-lift - Math.sin((Math.min(1, age * 2) * Math.PI) / 2) * 6),
      age < 0.55 ? 'sheet' : 'fold',
      right,
      f * 0.599,
      color,
    )
    return
  }
  p('#50372b33', -6, 0, 13, 2)
  p('#50372b22', -4, 2, 9)
  const pose = flying ? 'fly' : still > 4 ? 'rest' : 'walk'
  paperDuck(p, 0, y, pose, right, still > 0 && pose === 'walk' ? 0 : t, color)
}

function ripple(p: Plot, x: number, y: number, t: number) {
  const n = Math.floor(3 + 9 * t)
  const color = t < 0.6 ? '#ecffef' : '#cef4d494'
  for (const d of [-1, 1]) {
    p(color, x - 4, y + d * Math.floor(n * 0.4), 9)
    p(color, x + d * n - 2, y, 4)
    if (t < 0.5) p('#efffff', x + d * (n + 2), y - 2 - Math.round(Math.sin(t * Math.PI * 2) * 6), 1, 2)
  }
}

function wake(p: Plot, x: number, y: number, t: number) {
  for (const side of [-1, 1]) {
    const dx = Math.round(Math.sin(t * 4 + side) * 2)
    p('#c4eee1', x + side * 8 - 2, y + dx, 4)
    p('#effff5', x + side * 6 - 2, y + 2, 3)
  }
}

const progress = (n: number) => Math.max(0, Math.min(1, n))

// The duckling swims to the folded page, misses the gunwale once, then
// hops aboard. The boat dips on impact before drifting back into the reeds.
export function crossing(p: Plot, trip: PaperTrip) {
  const { time: t, boat } = trip
  const drift = (s: number) => ({
    x: Math.round(10 * Math.sin(s * 0.58) + trip.drift.x),
    y: Math.round(25 * Math.cos(s * 0.44) + trip.drift.y),
  })
  const ring = trip.ring
  if (ring && ring.age < 1) ripple(p, Math.round(ring.x), Math.round(ring.y), ring.age)
  if (!boat) {
    const { x, y } = drift(t)
    const dive = ring ? ring.age < 0.36 : t % 11 > 9.5
    wake(p, x, y, t)
    duckling(p, x, y, dive ? 'dive' : ring ? 'flap' : 'swim', ring ? ring.x > x : Math.cos(t * 0.58) > 0, t)
    if (t % 11 < 0.5) ripple(p, x, y, (t % 11) * 2)
    return
  }
  const { age: a, from, lift, color, right } = boat
  const flight = progress(a / 1.25)
  const start = drift(boat.started)
  const approach = progress((a - 0.4) / 2.6)
  const hop = progress((a - 3.8) / 0.72)
  const sail = Math.max(0, a - 4.52)
  const x = Math.round(8 * Math.sin(sail * 0.72) + trip.drift.x)
  const dip = sail < 0.6 ? Math.sin((sail * Math.PI) / 0.6) * 3 : 0
  const y = Math.round(-16 + 16 * (1 - Math.cos(0.38 * sail)) + trip.drift.y * 0.8 + dip + Math.sin(a * 4))
  if (flight < 1) {
    const u = Math.round(from.x * (1 - flight))
    const v = Math.round(
      from.y * (1 - flight) + y * flight - lift * (1 - flight) - 38 * Math.sin(flight * Math.PI),
    )
    paperDuck(p, u, v, 'fly', from.x < 0, t, color)
  } else {
    const f = progress((a - 1.25) / 0.7)
    if (f < 1) paperDuck(p, x, y, 'fold', right, 0.599 * (1 - f), color)
    else {
      wake(p, x, y, t)
      p('#345c6466', x - 7, y, 15, 2)
      paperDuck(p, x, y, 'boat', right, t, color)
    }
    if (a < 2.25) ripple(p, x, y, a - 1.25)
  }
  if (hop < 1) {
    const bob = Math.sin(progress((a - 3) / 0.55) * Math.PI)
    const u = Math.round(start.x * (1 - approach) - 15 * approach * (1 - hop))
    const v = Math.round(
      start.y * (1 - approach) + (y + 8 - 15 * hop) * approach - 5 * bob - 18 * Math.sin(hop * Math.PI),
    )
    if (a > 3.48 && a < 4.28) ripple(p, u, y + 8, (a - 3.48) / 0.8)
    if (hop === 0) wake(p, u, v, t)
    duckling(p, u, v, a < 3 ? 'swim' : 'flap', true, t)
  } else {
    if (sail < 0.8) ripple(p, x, y, sail / 0.8)
    const pose = trip.startled > 0 ? 'flap' : sail < 4 || trip.awake > 0 ? 'sit' : 'nap'
    duckling(p, x, y - 6, pose, trip.right, t)
  }
}
