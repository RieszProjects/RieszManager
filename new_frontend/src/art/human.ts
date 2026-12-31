import { appearance, type Direction, type Pose } from './humanLook'
import { brush } from './humanPixels'
import { hairEnds, head } from './humanHead'
import { coat } from './humanCoat'
import { gait, legs, lap } from './humanLegs'
import { hold, sleeve, typing, restingArms, wave } from './humanHands'

export { options, makeLook } from './humanLook'

export function drawHuman(
  ctx: CanvasRenderingContext2D,
  look: string,
  dir: Direction,
  pose: Pose,
  distance: number,
  time: number,
  gesture = 0,
) {
  ctx.save()
  const style = appearance(look)
  const standingDrink = pose === 'sip'
  if (standingDrink) pose = 'drink'
  if (pose === 'type') dir = 'up'
  if (pose === 'drink' || pose === 'read') dir = 'down'
  const back = dir === 'up'
  const seated = !standingDrink && (pose === 'sit' || pose === 'type' || pose === 'drink' || pose === 'read')
  const short = style.suit === 5
  const b = brush(ctx, style.colors, dir === 'left')
  const t = time + style.offset
  const motion = gait(dir, distance, pose === 'walk')
  const { side, swing, lift } = motion
  const y = seated ? (short ? -28 : -29) : (short ? -30 : -32) - lift
  const breath = motion.moving ? 0 : Number(Math.sin(t * 2) > 0.78)
  const shoulder = y + 14 - breath
  const sway = motion.moving ? Math.sign(swing) : Number(Math.sin(t * 2 + 1) > 0.85)
  const blink = t % 4.7 < 0.13 || t % 7.2 < 0.12 || (pose === 'drink' && Math.cos(t * 1.65) > 0.86)
  const carrying = pose === 'carry' || standingDrink
  if (!back && (side || style.cut !== 4)) hairEnds(b, style, side, y, sway)
  if (!seated) legs(b, dir, motion, short)
  if (pose === 'type') typing(b, t)
  else if (side) {
    if (!seated && !carrying) sleeve(b, 1, shoulder - 1, -swing, true)
  } else if (!seated && !carrying) {
    const left = back ? -swing : swing
    sleeve(b, -5, shoulder + Math.sign(left), left > 1 ? 1 : 0, false)
    sleeve(b, 5, shoulder - Math.sign(left), left < -1 ? -1 : 0, true)
  }
  coat(b, style, dir, y - breath, seated)
  if (seated) lap(b, side, back)
  if (side) {
    if (gesture > 0) wave(b, shoulder, gesture)
    else if (seated || carrying)
      b.stamp(seated ? -4 : -3, shoulder, '.MmZ... MmmZ... Mmmx... Mmmmvsa xmxWvsa .xxZ.dd')
    else sleeve(b, -1, shoulder, swing, false)
  } else if (pose !== 'type' && (seated || carrying)) restingArms(b, shoulder, pose, back)
  head(b, style, dir, y, blink, pose === 'read', sway)
  if (!back) hold(b, pose, y, t, side)
  ctx.restore()
}
