import type { Brush } from './humanPixels'
import type { Pose } from './humanLook'

export function sleeve({ stamp, fill }: Brush, x: number, y: number, swing: number, shade: boolean) {
  const wrist = y + 6 - Math.floor(Math.abs(swing) / 2)
  for (let i = y; i <= wrist; i++) {
    const t = (i - y) / (wrist - y)
    const offset = Math.round(swing * t * t) + (t > 0.28 && t < 0.8 ? (shade ? 1 : -1) : 0)
    fill('Z', x - 1 + offset, i, 3)
    fill(shade ? 'x' : 'm', x - 1 + offset, i, 2)
    if (i === y) fill(shade ? 'm' : 'M', x - 1, i, 2)
    else if (!shade && i < y + 4) fill('M', x - 1 + offset, i)
  }
  stamp(x + swing - 1 + (shade ? 1 : -1), wrist, shade ? 'vvo dsa dsa .dd' : 'WWv aSs asa dd.')
}

// Side-on arm poses share a fixed shoulder. The fingers follow the
// cuff from a low reach to an open palm, clear of the face.
export function wave({ stamp }: Brush, y: number, amount: number) {
  if (amount < 0.33) {
    stamp(-2, y, '.MMm..... Mmmmx.... mmmmx.... .mmmxW... .xxmxvSs. ..ZZvassd ......dd.')
  } else if (amount < 0.72) {
    stamp(-2, y, '.MMm...... Mmmmx.Wsa. mmmmWWaSs. .mmmmvssd. ..xxxZdd..')
  } else {
    stamp(-2, y - 3, '.........sa. ........aSSs ........assd .MMm..Wwvdd. MmmmmmWv.... mmmmmxZ..... .xxxZZ......')
  }
}

export function typing({ stamp }: Brush, time: number) {
  const tick = Math.floor(time * 8) % 4
  // 键盘固定在桌面，袖口和手指一起抬起，肘部收向身侧。
  const left = tick === 1 ? 1 : 0
  const right = tick === 3 ? 1 : 0
  stamp(-9, -21 - left, '.aSs aSsa dssv .Wwv .Mmx .Mmm')
  stamp(6, -21 - right, 'ssa. assa vssd vwW. xmx. mmx.')
  stamp(-9, -16, '.Mmmxx .Mmmmx .mmmxZ ..xxZ.')
  stamp(4, -16, 'mmxmx mmxxZ mxxZZ .ZZZ.')
}

export function restingArms({ stamp }: Brush, y: number, pose: Pose, back: boolean) {
  stamp(-7, y, '..M .MMm MMmm Mmmx mmxx mxZv .ZZ.')
  stamp(4, y, '.mm .mmx mmxx mxxZ mxxZ vxZ. .Z..')
  if (!back && (pose === 'sit' || pose === 'drink')) {
    if (pose === 'sit') stamp(-6, y + 4, 'Wv.. aSsa .asd ..d.')
    stamp(3, y + 4, '..vo assa das. .d..')
  }
}

export function hold({ stamp }: Brush, pose: Pose, y: number, time: number, side: boolean) {
  if (pose === 'read') {
    const turn = time % 4
    stamp(-6, -14, 'rWWW.....WWWr RWwwWW.WWwwvR RWovwwowwvvvR RWWwwvowwwwvR rRRRwvovwRRRr .rrrRRyRRrrr.')
    if (turn < 0.45) {
      const x = Math.round(4 - turn * 18)
      stamp(x - 1, -15, '.W. WWv Wwv Wwv Wwv .vo')
    }
    stamp(-7, -12, 'aSs dsa .dd')
    stamp(5, -12, 'ssa asd dd.')
  } else if (pose === 'drink') {
    const lift = Math.round(3 * Math.max(0, Math.min(1, (Math.cos(time * 1.65) + 0.2) * 1.5)))
    const cup = y + 16 - lift
    stamp(-6, cup + 2, 'Mmv Mmm .mx')
    stamp(-3, cup, '.WWWWW. WbbbbwW WwWwwv.W WwYywv.W wwwwvoW .oooo.')
    stamp(-5, cup + 2, 'aSs dsa .dd')
    if (!lift) stamp(-4 + Math.round(Math.sin(time * 4)), cup - 2, '.w w.')
  } else if (pose === 'carry') {
    if (side) stamp(2, y + 15, '.gggg gWWYg yvvYg yyyyg yyygg Ssayg asdgb .dd..')
    else {
      stamp(
        -5,
        y + 15,
        '..gggg..... .gWwwwgggg. gYyyyyyyygg gYyyyyyYYgg gYyyyyywwgg gYyyyyygggg gyyyyyyyygg bgggggggggb',
      )
      stamp(-6, y + 18, 'Ssa asd .dd')
      stamp(4, y + 18, 'asa asd dd.')
    }
  }
}
