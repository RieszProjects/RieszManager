import type { Decor, Motif } from './decor'
import { stamp, type Plot } from './gardenPixels'

// 边带占四行，两端各留一枚十一像素的主纹。边带与主纹可以单独配搭。
const bands: Record<Motif, string[]> = {
  rose: ['....sss....', '.mmssfssmm.', 's..mshsm..s', '....mmm....'],
  leaf: ['mm.....ss..', '.ss...sm...', '...mmm...mm', '......mms..'],
  kilim: ['...ss.ss...', '..smmsmms..', 'ssmmmfmmmss', '..ss...ss..'],
  wave: ['..mssm.....', '.sm..sm...m', 'sm....sm.ms', '.......sss.'],
  lace: ['.mm.....mm.', 'mssm...mssm', '.mm.sss.mm.', '.....m.....'],
  star: ['.....s.....', 'mm..shs..mm', '..mmsfsmm..', '.....s.....'],
}
const crests: Record<Motif, string[]> = {
  rose: [
    '.....s.....',
    '..m.mhm.m..',
    '.msmmhmmsm.',
    '..msmdmsm..',
    '.mmmshsmmm.',
    'shhdhhhdhhs',
    '.mmmshsmmm.',
    '..msmdmsm..',
    '.msmmhmmsm.',
    '..m.mhm.m..',
    '.....s.....',
  ],
  leaf: [
    '.....h.....',
    '....shs....',
    '..m.sss.m..',
    '.ssm.m.mss.',
    '.mssmdmssm.',
    '..mmmdmmm..',
    '.....s.....',
    '..mm.s.mm..',
    '.sssssssss.',
    '...mmsmm...',
    '.....m.....',
  ],
  kilim: [
    '.....s.....',
    '..m.sss.m..',
    '..ssmdmss..',
    '..smdsdms..',
    '.smdshsdms.',
    'ssdshhhsdss',
    '.smdshsdms.',
    '..smdsdms..',
    '..ssmdmss..',
    '..m.sss.m..',
    '.....s.....',
  ],
  wave: [
    '....sss....',
    '..ssmmmss..',
    '.sm.....ms.',
    'sm..sss..ms',
    's..smmms..s',
    'm.s..h..s.m',
    '..m.hhh.m..',
    'mm..mmm..mm',
    'ssmm...mmss',
    '..ssmmmss..',
    '....sss....',
  ],
  lace: [
    '....mmm....',
    '...mshsm...',
    '..msmfmsm..',
    '.ms.msm.sm.',
    'msm.shs.msm',
    'shfshhhsfhs',
    'msm.shs.msm',
    '.ms.msm.sm.',
    '..msmfmsm..',
    '...mshsm...',
    '....mmm....',
  ],
  star: [
    '.....h.....',
    '.s...s...s.',
    '..mm.s.mm..',
    '..mmsmsmm..',
    '...shhhs...',
    'hssmhhhmssh',
    '...shhhs...',
    '..mmsmsmm..',
    '..mm.s.mm..',
    '.s...s...s.',
    '.....h.....',
  ],
}

// 主纹的顶端朝向流苏，左右两端沿中线对折。
function endPiece(p: Plot, ink: Decor['runner'], motif: Motif, end: number, center: number, direction: number) {
  const turn: Plot = (c, i, j, w = 1) => p(c, end + j * direction, center + i, 1, w)
  stamp(turn, ink, -5, -5, crests[motif])
  const { s, m } = ink
  for (const sign of [-1, 1]) {
    if (motif === 'kilim' || motif === 'star') {
      for (let i = 0; i <= 8; i++) turn(m, sign * i, 11 - i)
      turn(s, sign * 9 - 1, 2, 3)
    } else if (motif === 'lace' || motif === 'rose') {
      for (let i = 0; i < 8; i++) turn(m, sign * i, Math.round(Math.sqrt(81 - i * i)))
      turn(s, sign * 8, 3)
      turn(m, sign * 8, -2)
      turn(s, sign * 7, -3)
    } else {
      for (let i = 0; i < 3; i++) {
        turn(m, sign * (2 + i * 3) - 1, 8 - i * 3, 3)
        turn(s, sign * (3 + i * 3), 7 - i * 3)
        turn(m, sign * (4 + i * 3), 6 - i * 3)
      }
    }
  }
}

// 以长边为横轴，窄毯让出过道，宽毯在四角和中心加织暗花。
export function tapestry(p: Plot, length: number, width: number, ink: Decor['runner'], theme: Decor) {
  const { d, f, m, s } = ink
  const band = bands[theme.border]
  const crest = crests[theme.motif]
  const center = Math.floor(width / 2)
  const step = 14 + (theme.variation % 3) * 2
  p(d, 0, 0, length, width)
  p(f, 1, 1, length - 2, width - 2)
  for (const i of [2, 7]) {
    for (const u of [i, length - i - 1]) p(i === 2 ? s : m, u, i, 1, width - 2 * i)
    for (const v of [i, width - i - 1]) p(i === 2 ? s : m, i, v, length - 2 * i)
  }
  for (const side of [0, 1]) {
    const fringe = side ? length : -2
    for (let j = 1; j < width - 1; j += 3) p('#e8c794', fringe, j, 2, 2)
    const v = side ? width - 7 : 3
    for (let i = 13 + Math.floor(((length - 26) % step) / 2); i <= length - 13; i += step) {
      stamp(p, ink, i - 5, v, band)
    }
    for (const u of [3, length - 7]) stamp(p, ink, u, v, ['mmmm', 'mssm', 'mssm', 'mmmm'])
    const end = side ? length - 17 : 16
    endPiece(p, ink, theme.motif, end, center, side ? -1 : 1)
    if (width >= 60) {
      for (const v of [17, width - 17]) stamp(p, ink, end - 5, v - 5, crest)
    }
  }
  if (width >= 60) {
    const mid = Math.floor(length / 2)
    const muted = { d: f, f, m: '#fff7cd13', s: m, h: m }
    const pairs = length >= 110 ? 2 : 1
    for (let i = -pairs; i <= pairs; i++) {
      const offset = (2 - Math.abs(i)) * 10
      stamp(p, muted, mid + i * 22 - 5, center - offset - 5, crest)
      if (offset) stamp(p, muted, mid + i * 22 - 5, center + offset - 5, crest)
    }
    stamp(p, ink, mid - 5, center - 5, crest)
  }
}
