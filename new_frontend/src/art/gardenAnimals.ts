import { stamp, type Plot } from './gardenPixels'

const fur = {
  k: '#3B2E2A', d: '#734A2B', s: '#AE582B', o: '#DF813A', g: '#F5AB55',
  h: '#F7DC88', w: '#FAF5EA', c: '#EFE5D1', b: '#DCCCB0', a: '#A28F81',
  p: '#DF8A77', r: '#8C3B31', t: '#477487', l: '#A7D3DE',
}

const tails = [
  ['..ss.', '.shgs', '.sg.s', '.os..', '.gs..', '.so..', '..sgg', '...so'],
  ['.ss..', 'shgs.', 'sgs..', 'os...', 'gs...', 'sog..', '.sogg', '..dss'],
  ['.....', '.....', '..ss.', '.shgs', 'sgss.', 'os...', 'sogg.', '.dsog'],
  ['.....', '.....', '.....', '.....', '.....', 'ss...', 'hggso', 'ssoog'],
]

export function cat(p: Plot, v: number, time: number, moving: boolean) {
  const t = time + v * .41
  const step = Math.floor(t * 15) % 6
  const y = moving ? [0, 0, -1, -1, 0, 0][step] : 0
  const breath = !moving && Math.sin(t * 3) < -.35 ? 1 : 0
  const flick = moving ? [2, 2, 3, 3, 2, 1][step] : Math.round(1 - Math.cos(t * 3))
  stamp(p, fur, -10, -14 + y, tails[flick])
  // 远侧腿先着色，近侧脚掌在离地时收起。
  const stride = moving ? [-2, -1, 1, 2, 1, -1][step] : 0
  for (const x of [-3, 5]) {
    const dx = x < 0 ? -stride : stride
    p(fur.s, x + Math.round(dx / 2), y - 5, 2, 2)
    stamp(p, fur, x + dx, -3 + y, ['sd', 'abd'])
  }
  stamp(p, fur, -7, -10 + y + breath, [
    '...sssssoss..', '..ohhsohssgo.', '.ogggosggsoo.',
    'sogosggogogot', 'soosoggggooct', 'sooooooocccwh',
    '.sossscbccwbd', '..dd..aaadd..',
  ])
  const lift = moving && (step === 1 || step === 4) ? 1 : 0
  for (const x of [-6, 2]) {
    const dx = x < 0 ? stride : -stride
    stamp(p, fur, x + Math.round(dx / 2), -5 + y - lift, ['soo', 'sgo'])
    stamp(p, fur, x + dx, -3 + y - lift, ['sos', 'dcw', '.ddd'])
  }
  const hy = -14 + y + breath
  stamp(p, fur, 0, hy, [
    '.d......d.', '.og....so.', '.opgsospo.', '.oghsoggo.',
    '.oghggogos', 'sosggggwgo', 'soogkgwwko', 'sogwkwcwkw',
    '.sccwwrwc.', '..dsbbabd.', '...tttlh..',
  ])
  if (!moving && t % 3.7 > 3.54) {
    p(fur.g, 4, hy + 6)
    p(fur.w, 8, hy + 6)
    p(fur.d, 3, hy + 7, 2)
    p(fur.d, 8, hy + 7, 2)
  }
}

const ear = ['.a.', 'awa', 'wpa', 'wpa', 'wpa', 'cba', '.b.']
const bent = ['aa....', 'cwca..', '.bpwa.', '..bpc.', '...bca', '....ba']

export function rabbit(p: Plot, v: number, time: number, moving: boolean) {
  const t = time + v * .33
  const frame = Math.floor(t * 13) % 7
  const jump = moving ? [0, 1, 2, 3, 2, 1, 0][frame] : 0
  const reach = moving ? [0, -1, -2, -2, -1, 0, 1][frame] : 0
  const y = -jump
  const sniff = !moving && t % 2.6 > 2 && Math.sin(t * 24) > 0 ? 1 : 0
  stamp(p, fur, -7, y - 7, ['.bc', 'wwc', 'cba', '.a.'])
  stamp(p, fur, -5, y - 9, [
    '..abbb..', '.bwwwwcb', 'bwwwwwww', 'cwwwwwwc',
    'cwwwcccb', 'bcwcccbb', 'abcccbba', '.aaaaaa.',
  ])
  stamp(p, fur, -5 + reach, y - 4, ['.ccc', 'bccb', 'acwwwb', '.aaaaa'])
  stamp(p, fur, 2 - Math.sign(reach), y - 4, ['cbc', 'bwc', 'acwb', '.aaa'])
  const hy = y + sniff + (moving && !jump ? 1 : 0)
  const tilt = moving ? jump > 0 : t % 4.1 > 3.65
  stamp(p, fur, 3, hy - 15, ear)
  stamp(p, fur, tilt ? -4 : -1, hy - (tilt ? 14 : 15), tilt ? bent : ear)
  stamp(p, fur, -1, hy - 10, [
    '..cccc..', '.cwwwwb.', 'cwwwwwwa', 'cwwwkwwc',
    'bwwckwwp', '.cppwwca', '..bbbaa.',
  ])
  if (!moving && t % 3.3 > 3.15) p(fur.w, 3, hy - 7)
}

export function bird(p: Plot, v: number, time: number, moving: boolean) {
  const t = time + v * .27
  const frame = Math.floor(t * 16) % 6
  const y = moving ? [0, -1, -3, -3, -2, -1][frame] : 0
  const peck = !moving && t % 3.1 > 2.4 && Math.sin(t * 17) > 0
  p(fur.d, -1, y - 2, 1, 2)
  p(fur.d, 1, y - 2, 1, 2)
  stamp(p, fur, -5, y - 6, ['d...bb..', 'bdadbccb', '.dddbccc', 'ddkabbba', '....aaa.'])
  const glance = !moving && t % 3.1 > .85 && t % 3.1 < 1.26
  stamp(p, fur, -1, y - (peck ? 5 : glance ? 9 : 8), [
    '.ddda.', 'daaadd', 'dcwkwd', '.dkwkg', '..kkb.',
  ])
  if (moving && frame < 3) {
    stamp(p, fur, -5, y - 9, ['kd...', 'kbad.', '.dbad', '.ddba', '..adb', '...dk'])
  } else {
    stamp(p, fur, -4, y - 6, ['..aa.', '.dbbd', 'dabdd', '.ddk.'])
  }
}
