export type Direction = 'up' | 'left' | 'down' | 'right'
export type Pose = 'stand' | 'walk' | 'type' | 'drink' | 'sip' | 'read' | 'carry' | 'sit'

export const options: { name: string; values: string[] }[] = [
  { name: '肤色', values: ['暖瓷', '杏桃', '蜂蜜', '焦糖', '栗棕', '可可'] },
  { name: '发型', values: ['侧分短发', '齐刘海短发', '高马尾', '蓬松卷发', '双编发', '披肩长发'] },
  { name: '发色', values: ['栗木', '墨蓝', '赤铜', '麦金', '银灰', '莓紫'] },
  { name: '神情', values: ['明朗', '温柔', '专注', '雀斑笑脸'] },
  { name: '眼镜', values: ['无', '金丝圆镜', '玳瑁方镜'] },
  { name: '服装', values: ['领结马甲', '针织开衫', '围巾风衣', '研究员白袍', '花边围裙', '实习生背包'] },
  { name: '配色', values: ['陶土红', '鼠尾草绿', '晴空蓝', '琥珀金', '紫灰', '藏青', '焦糖棕'] },
  { name: '发饰', values: ['无', '雏菊', '缎带', '贝雷帽'] },
]

function hash(seed: string) {
  let h = 5381
  for (let i = 0; i < seed.length; i++) h = Math.imul(h, 33) ^ seed.charCodeAt(i)
  return h >>> 0
}

export function makeLook(seed: string): string {
  let state = hash(seed)
  const pick = (count: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state * count) / 4294967296)
  }
  // 日常装束少戴眼镜与头饰，实习生由调用方显式选择。
  return options
    .map(({ values }, i) => {
      if (i === 4 && pick(3)) return 0
      if (i === 5) return pick(4)
      if (i === 7 && pick(3)) return 0
      return pick(values.length)
    })
    .join('')
}

// 高光、固有色、背光、轮廓，皮肤另附腮红。
// 点阵字母依次为肤色 Ssadt、头发 Hhfj、主服装 Ccuz、袖子 MmxZ。
const skin = [
  'fff2d9 ffdfbe e8aa8b a85f4a ff8b88',
  'ffe6be f8c393 d88a69 99513b f47b73',
  'ffdb9f e9aa72 c67b51 874029 ed705c',
  'f9ba80 d58b5c ac593c 71362c ed6656',
  'ec9e6e b86e4b 8c4734 582b28 e35754',
  'ce895c 96553f 723631 482326 d75755',
]
const hair = [
  'd99867 9e5c41 723c34 472936',
  '829eb4 465875 303650 292139',
  'ffc16b eb7950 b6443d 6f2d37',
  'fff2af f7cd73 d18a3f 8f542e',
  'faf5ea d1d6cd 93a4aa 53536a',
  'f6a8a2 b66484 763f63 432941',
]
const cloth = [
  'f4a28a bc5b4b 8c3b31 5c241e',
  'b7cea5 87a878 5a7d56 38543a',
  'a7d3de 6ca4b5 477487 2b3945',
  'f7dc88 e0a94f b87a2e 82501b',
  'c5b6cc 9582a6 655674 44364d',
  '8ea6b4 475c6b 2b3945 252536',
  'f4c88e c99763 a16f43 663e29',
]

function ramp(keys: string, colors: string) {
  return Object.fromEntries(colors.split(' ').map((hex, i) => [keys[i], '#' + hex]))
}

const common = {
  ...ramp('Wwvo', 'faf5ea efe5d1 dcccb0 bfa98a'),
  ...ramp('Yyg', 'f7dc88 e0a94f b87a2e'),
  ...ramp('Rr', 'bc5b4b 8c3b31'),
  ...ramp('Ppqn', 'a7bac4 6f8796 475c6b 2b3945'),
  ...ramp('Llbk', 'c99763 a16f43 734a2b 3b2e2a'),
  i: '#261d29',
}

export function appearance(look: string) {
  const [tone, cut, dye, face, glasses, suit, color, pin] = options.map(({ values }, i) =>
    values[Number(look[i])] ? Number(look[i]) : 0,
  )
  const colors: Record<string, string> = {
    ...common,
    ...ramp('Ssadt', skin[tone]),
    ...ramp('Hhfj', hair[dye]),
    ...ramp('Ccuz', cloth[color]),
    ...ramp('MmxZ', suit === 0 || suit === 3 ? 'faf5ea efe5d1 bfa98a 8e7460' : cloth[color]),
    G: glasses === 1 ? (tone > 2 ? '#f7dc88' : '#b87a2e') : tone > 3 ? '#3b2e2a' : '#8e5447',
    E: tone > 3 ? '#ffe6be' : '#faf5ea',
    e: tone > 3 ? '#b98355' : '#9e5246',
  }
  return { tone, cut, face, glasses, suit, pin, colors, offset: (hash(look) % 401) / 100 }
}
export type Look = ReturnType<typeof appearance>
