import type { Look, Direction } from './humanLook'
import type { Brush } from './humanPixels'

// 15 × 14 的头部。发顶与刘海分开，帽檐下面仍能看出发型。
const crown = '.....jjjjj..... ...jjhHHhhjj... ..jhHHhhhhhhj.. .jhhhHHhhhhhfj. .jhHHhhhhhfhfj.'
const curls = '...jj..jjjj.... ..jHhjjhHhhjj.. .jHHhhhHHhhfhj. jhHhhfhhhhffhj. jhhffhhHhhfhhfj'
const fringe = [
  'jhhHhhhfhffhhfj jfhHHhhffassfhj jfhhhffassssffj .jfhfassssssfj. .jfahsssssssfj. .jfsssssssssaj.',
  'jhHHhHhhhHhhhfj jhhhhhhhhhfhffj jfhfhfhfhfhfhfj jfaffafffafafhj jfasssssssssfhj jfasssssssssfhj',
  'jhHHhhhhhfhfhfj jhhhhhhffahhhfj jfhfhffassafhfj .jfhfasssssafj. .jfahsssssssfj. .jfsssssssssaj.',
  'jhfhHhhfhhfhfhj .jhhhffahhfhhfj jhhffassaffahfj jhfahsssssssfj. .jfssssssssshfj .jfsssssssssaj.',
  'jhHhhhhffhHHhfj jhhHhhfaafhhhfj jfhfffasssaffhj jhfassssssssfhj jfasssssssssfhj jfasssssssssfhj',
  'jhHHhhhhhhhhhfj jhhhhhfhfhhhhfj jfhfhffaffhfhfj jfhffasssaffhfj jfhasssssssfhfj jfasssssssssfhj',
]
const profile =
  'jhHHhHhhhhhhhfj jhhhhhhfhfhfhfj jfhfhhhhfffahfj jffhhhfhfassafj .jfhffhfsssssa. .jfffafasssssa.'
const nape =
  'jhHHhHhhhhhhhfj jhhhhhhhhhfhffj jfhfhhhhhhfhffj .jhhfhhfhfhffj. .jfhffhhffhfhj. .jffhhfhfffhfj. ..jffhhffhffj.. ...jjffjffjj... .....jj.jj.....'

export function hairEnds({ stamp }: Brush, { cut }: Look, side: boolean, y: number, sway: number, back = false) {
  if (cut === 2) {
    const x = side ? -10 : -3
    stamp(x, y + 2, '..jjjj. .jhHHhj jhHhhhfj jhhhhffj jhhfhfj. jhffhfj.')
    stamp(x + sway, y + 8, 'jhhffj jhhfhj jfhffj .jfhfj .jhhfj .jffhj jfjjj. .j')
  } else if (cut === 4) {
    for (const x of side ? [-7] : back ? [-6, 2] : [-8, 4]) {
      stamp(x, y + 9, '.jhhj jhHffj jffhfj .jhfj jhHffj')
      stamp(x + sway, y + 14, 'jffhfj .jhfj .rYRr .jhhj ..jf')
    }
  } else if (cut === 5 || cut === 1) {
    if (side) {
      stamp(-7, y + 8, 'jhhfhfj jfhfhfj jfhffj. jhhffj. jfhffj.')
      if (cut === 5) {
        stamp(-7, y + 13, 'jhhfhfj jhhfhfj jfhhffj')
        stamp(-7 + sway, y + 16, 'jfhfhfj .jfhfj. ..jj.j.')
      } else stamp(-7, y + 13, '.jffj ..jj.')
      return
    }
    const x = -7
    stamp(x, y + 8, 'jhhfhffhhfhfhfj jfhfhffhffhhhfj jfhffhfhffhhffj jhhfffhffhfhffj jfhfhffhffhfffj')
    if (cut === 5) {
      stamp(x, y + 13, 'jhhfhffhffhhfhj jhhfhffhhfhffhj jfhfhffhhfhfffj')
      stamp(x + sway, y + 16, 'jhhffhffhhffhfj .jfjjhfjjfhffj. ..j..jj..jj.j..')
    } else stamp(x, y + 13, '.jffjjfffjjffj. ..jj..jjj..jj..')
  }
}

function eyes(
  { stamp, fill }: Brush,
  { face, glasses, tone, cut }: Look,
  side: boolean,
  y: number,
  blink: boolean,
  reading: boolean,
) {
  for (const x of side ? [3] : [-4, 3]) {
    if (glasses) {
      stamp(x - 1, y + 7, glasses === 1 ? '.GG. E..G o..G o..G .GG.' : 'GGGG E..G G..G G..G .GG.')
    } else {
      if (face === 2 || side || (cut !== 1 && (x > 0 || cut === 4))) fill('d', x, y + 6, 2)
      if (tone >= 3) fill('E', x + (x < 0 ? -1 : 2), y + 9)
    }
    if (blink) fill('i', x, y + 9, 2)
    else if (reading) stamp(x, y + 8, 'ss ii Ei')
    else {
      stamp(x, y + 8, face === 2 ? 'ii iE ei' : 'ii Ei ie')
      if (face === 1 && !glasses) fill('i', x + (x < 0 ? -1 : 2), y + 8)
    }
  }
  if (glasses) fill('G', side ? 0 : -2, y + 9, side ? 2 : 5)
  if (face === 3 && !glasses) stamp(side ? 1 : -5, y + 11, side ? 'd.d' : 'd.d.....d.d')
}

export function head(
  b: Brush,
  look: Look,
  dir: Direction,
  y: number,
  blink: boolean,
  reading: boolean,
  sway: number,
) {
  const { stamp, fill } = b
  const { cut, face, pin } = look
  const back = dir === 'up',
    side = dir === 'left' || dir === 'right'
  stamp(-7, y, cut === 3 ? curls : crown)
  if (back) {
    stamp(-7, y + 5, nape)
    if (cut === 3)
      stamp(-7, y + 5, 'jhhfhhfhhfhhfhj .jfhhfhfhfhfhj. jhhffhhfhhffhfj jfhfhffhhffhhfj .jhfhhffhfhhfj.')
    hairEnds(b, look, false, y, sway, true)
  } else {
    stamp(
      -7,
      y + 8,
      side
        ? '.jfffaassssssd. .jffSstaasssssd .jfjasdsssttssd ..jjdasssssssad ....jdasssssad. .......ddddd...'
        : '.jfsssssssssfj. dsasssssssssasd dtsssssssssssat .dttsssssssttd. ..dasssssssad.. .....ddddd.....',
    )
    stamp(-7, y + 4, side ? profile : fringe[cut])
    if (side) {
      if (cut === 1 || cut === 5) stamp(0, y + 5, 'hhhhhfj fhfhfhj fffafaj')
      if (dir === 'left') stamp(-4, y + 1, '..hhhhH.. hhhhhhhHH hhhhhhhHHh hhhhhhHHhhh')
    }
    eyes(b, look, side, y, blink, reading)
    if (side) fill('d', 5, y + 11)
    else {
      if (face === 0 || face === 3) stamp(-1, y + 11, reading ? 'dt' : 'tdS')
      else fill('d', 0, y + 11, face === 2 ? 2 : 1)
      if (cut === 4) hairEnds(b, look, false, y, sway)
    }
  }
  if (cut === 2 && (back || side)) stamp(side ? -8 : -2, y + 3, side ? 'YR Rr' : 'R...R RRYRR .r.r.')
  if (pin === 1) stamp(side ? -5 : back ? -7 : 4, y + 4, '.W. WYW .v.')
  if (pin === 2) stamp(side ? -5 : back ? -7 : 3, y + 3, 'R...R RRYRR rRrRr .r.r.')
  if (pin === 3) {
    stamp(
      -8,
      y,
      '......zzcz....... ...zzCCcccz...... .zzCCCcccccuu.... zCCccccccccccuz.. zcccccccccuuzz... .zuucccuuz....... ..zzzuu..........',
    )
    stamp(-6, y + 3, '.W. YyY .w.')
    if (dir === 'left') stamp(-5, y + 1, 'cccccCC ccccccccC cccccccccCC')
  } else if (cut === 0 || cut === 2) stamp(-4 + sway, y, 'jf. .fh')
}
