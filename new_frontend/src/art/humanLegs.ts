import type { Direction } from './humanLook'
import type { Brush } from './humanPixels'

// 一步四相，前后脚相差半周期。侧面每步跨 8 像素，纵向因俯视缩至 6。
// 支撑期按实际位移逐像素回退，摆动期脚尖离地，膝盖先于脚踝向前。
export function gait(dir: Direction, distance: number, moving: boolean) {
  const side = dir === 'right' || dir === 'left'
  const step = side ? 8 : 6
  const travel = moving ? Math.round(Math.abs(distance)) % (2 * step) : 0
  const phase = Math.floor((travel * 4) / step)
  const lift = moving && phase % 4 >= 2 ? 1 : 0
  const swing = moving ? [-3, -2, 0, 2, 3, 2, 0, -2][phase] : 0
  function foot(near: boolean) {
    const tick = (travel + (near ? 0 : step)) % (step * 2)
    if (!moving) return { advance: 0, raise: 0, knee: 0 }
    const t = (tick - step) / step
    if (t < 0) return { advance: step / 2 - tick, raise: 0, knee: 0 }
    return {
      advance: Math.round(step * (t * t * (3 - 2 * t) - 0.5)),
      raise: Math.round((side ? 2.5 : 1) * Math.sin(t * Math.PI)),
      knee: Math.round(2 * Math.sin(t * Math.PI)),
    }
  }
  return { side, swing, lift, foot, moving }
}

export function legs(
  { stamp, fill }: Brush,
  dir: Direction,
  motion: ReturnType<typeof gait>,
  short: boolean,
) {
  const { side, moving, foot, lift } = motion
  const hip = -11 + (short ? 2 : 0) - lift
  if (!side) stamp(-4, hip, 'nqqqqqqqn nppqnqqqn .nqqnqqn.')
  for (const near of [false, true]) {
    const { advance, raise, knee } = foot(near)
    const root = side ? (near ? -1 : 1) : near ? -2 : 3
    const ankle = side ? (moving ? advance : root * 2) : root
    const sole = side ? -raise : moving ? (dir === 'down' ? advance : -advance) - 1 - raise : 0
    const bend = side ? Math.round((ankle + root) / 2 + knee * .65) : root
    const cuff=sole-4
    const mid = Math.min(cuff-1, Math.max(hip+1, Math.round((hip+cuff)/2)))
    for (let y = hip; y <= cuff; y++) {
      const x =
        y < mid
          ? Math.round(root + ((bend - root) * (y - hip)) / (mid - hip))
          : Math.round(bend + ((ankle - bend) * (y - mid)) / (cuff - mid))
      fill('n', x - 2, y, 4)
      fill(side && !near ? 'q' : y === mid ? 'p' : 'q', x - 1, y, 2)
      if (!side && y <= mid) fill('q', x + (near ? 1 : -2), y)
      if (near && y < mid) fill('p', x - 1, y)
    }
    if (side) {
      stamp(ankle - 2, sole - 4, near ? 'pqqn. lvok. bLLbk kkkkk' : 'qqnn. book. bblbk kkkkk')
    } else if (dir === 'up') stamp(ankle - 2, sole - 4, 'pqqn boon bbbk kkkk')
    else stamp(ankle - (near ? 3 : 2), sole - 4, near ? '.nWvn .bllb lLLlb kkkkk' : 'nvvn. bllb. blLlb kkkkk')
  }
}

// 座面在脚底上方约 10 像素。前伸的大腿遮住衣摆，膝盖下方露出翻边袜和鞋尖。
export function lap({ stamp }: Brush, side: boolean, back: boolean) {
  if (side) {
    stamp(
      -5,
      -11,
      'nqqqqqqqnnn nppppppqqqqn .nqqqqqqqqqn ..nnnnnqqnqn .......qqnqn .......qqnqn .......vvnvo .......blbbb .......bbkkk',
    )
    stamp(3, -2, 'bllbk kkkkk')
    stamp(0, -4, 'nvvk. bLLbk bllbk kkkkk')
  } else if (back) {
    stamp(
      -5,
      -11,
      '.nnnnnnnnn. nqqqqnqqqqn nqqqqnqqqqn .nqqqnqqqn. .nqqqnqqqn. .nqqqnqqqn. .nqqqnqqqn. .nooonooon. .nbbknbbkn. .bbbb.bbbb. .kkkk.kkkk.',
    )
  } else {
    stamp(
      -6,
      -12,
      '..nnn...nnn.. .nqqqnnnqqqn. .npppqqqpppqn .nPPppnqppppn ..nppqn.nqqqn ...nqqqn.nqqqn ....nppn..nppn ....nWvn..nvvn',
    )
    stamp(-2, -4, 'bllb. lLLlb bllbk kkkkk')
    stamp(4, -4, 'bllb. blLlb bbllk kkkkk')
  }
}
