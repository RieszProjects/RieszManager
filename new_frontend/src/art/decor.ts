// 布艺共用五档纱线：阴影、底色、暗纹、亮纹、金线。换色不改变织纹。
function yarn(d: string, f: string, m: string, s: string, h = '#f6db9f') {
  return { d, f, m, s, h }
}

const clay = yarn('#965442', '#bf7460', '#ce8a72', '#e4aa87')
const sage = yarn('#4d6d5b', '#73917b', '#8fa68b', '#b9c69f')
const olive = yarn('#5d673d', '#909b62', '#a8af77', '#cdd095')
const honey = yarn('#875931', '#c89158', '#d6a770', '#edc38b')
const brick = yarn('#894338', '#b45f4d', '#c5785a', '#e5a375')
const blue = yarn('#455f70', '#6a8ca3', '#88a5b5', '#b4cacc', '#fff0bd')
const teal = yarn('#406966', '#638f8e', '#7fa6a0', '#acc6af')
const plum = yarn('#8b5261', '#b87184', '#cb8c98', '#e5acaa', '#fce1b4')
const lilac = yarn('#66587c', '#9283ab', '#a897bc', '#d2bbca')
const pine = yarn('#334f46', '#517765', '#698d77', '#a2b18a')

function wood(length: number, seam: string, ...tones: string[]) {
  return { length, seam, tones }
}

function panel(nut: string, oak: string, trim: string, lip: string) {
  return { nut, oak, trim, lip }
}

export type Subject = 'flowers' | 'lake' | 'mill' | 'sails' | 'moon' | 'stars'
export type Motif = 'rose' | 'leaf' | 'kilim' | 'wave' | 'lace' | 'star'
export type Decor = {
  floor: ReturnType<typeof wood>
  paper: string
  print: 'sprig' | 'stripe' | 'trellis' | 'floret' | 'spark' | 'reed'
  panel: ReturnType<typeof panel>
  molding: 'inset' | 'bead' | 'flute'
  curtain: ReturnType<typeof yarn>
  drape: 'swag' | 'gather' | 'band'
  runner: ReturnType<typeof yarn>
  carpet: ReturnType<typeof yarn>
  motif: Motif
  border: Motif
  painting: Subject
  companion: Subject
  variation: number
}

// 预设只决定配搭。绘制时各材料独立取用，不根据项目编号推断其他材料。
export const styles: readonly Omit<Decor, 'variation'>[] = [
  {
    floor: wood(68, '#d1a47b', '#dfb487', '#e2b689', '#e3b98e', '#e1b78c'),
    paper: '#efdfc3',
    print: 'sprig',
    molding: 'inset',
    panel: panel('#734a2b', '#986441', '#c99763', '#ebc48c'),
    curtain: sage,
    drape: 'swag',
    runner: clay,
    carpet: sage,
    motif: 'rose',
    border: 'leaf',
    painting: 'flowers',
    companion: 'lake',
  },
  {
    floor: wood(60, '#d5b589', '#e4c79c', '#e8c99e', '#e6c499', '#e9cba2'),
    paper: '#e1e6c8',
    print: 'reed',
    molding: 'flute',
    panel: panel('#82603c', '#ac8050', '#d2a76b', '#f1d59c'),
    curtain: olive,
    drape: 'gather',
    runner: olive,
    carpet: honey,
    motif: 'leaf',
    border: 'lace',
    painting: 'lake',
    companion: 'mill',
  },
  {
    floor: wood(64, '#bd895e', '#d39e70', '#d6a276', '#d8a479', '#d6a174'),
    paper: '#f6dac0',
    print: 'trellis',
    molding: 'bead',
    panel: panel('#744024', '#975735', '#c48250', '#edb879'),
    curtain: brick,
    drape: 'band',
    runner: brick,
    carpet: olive,
    motif: 'kilim',
    border: 'kilim',
    painting: 'mill',
    companion: 'sails',
  },
  {
    floor: wood(76, '#cfad91', '#dfc1a1', '#e5c7a9', '#e3c5a7', '#e4c6a3'),
    paper: '#dbe5e5',
    print: 'stripe',
    molding: 'flute',
    panel: panel('#73533f', '#9b7356', '#c39a76', '#edd2a5'),
    curtain: blue,
    drape: 'band',
    runner: blue,
    carpet: teal,
    motif: 'wave',
    border: 'wave',
    painting: 'sails',
    companion: 'moon',
  },
  {
    floor: wood(64, '#d6a98b', '#e6bb98', '#e5b996', '#eac09f', '#e8bc9d'),
    paper: '#efe0e5',
    print: 'floret',
    molding: 'inset',
    panel: panel('#794d40', '#a06a52', '#d09a77', '#efc99c'),
    curtain: lilac,
    drape: 'swag',
    runner: plum,
    carpet: lilac,
    motif: 'lace',
    border: 'rose',
    painting: 'moon',
    companion: 'flowers',
  },
  {
    floor: wood(72, '#a7795e', '#bd8f70', '#c49675', '#c09476', '#c59679'),
    paper: '#eaddbf',
    print: 'spark',
    molding: 'bead',
    panel: panel('#563728', '#774934', '#a6754f', '#dca86a'),
    curtain: pine,
    drape: 'gather',
    runner: pine,
    carpet: clay,
    motif: 'star',
    border: 'star',
    painting: 'stars',
    companion: 'moon',
  },
]

// Rows list compatible timber and accent sets for each plaster colour.
// Reserve the high-contrast thread for the runner and share it with the drapes.
const materials = [
  { wood: [0, 1, 2], textile: [0, 1, 3, 5] },
  { wood: [1, 0, 3], textile: [1, 0, 3, 5] },
  { wood: [2, 0, 4], textile: [2, 5, 0, 1] },
  { wood: [3, 1, 4], textile: [3, 0, 4, 5] },
  { wood: [4, 1, 3], textile: [4, 0, 3, 5] },
  { wood: [5, 2, 0], textile: [5, 0, 2, 3] },
]
const prints = ['sprig', 'stripe', 'trellis', 'floret', 'spark', 'reed'] as const
const cuts = ['swag', 'gather', 'band'] as const

export function decor(seed: number, level: number): Decor {
  // Decode independent choices in a fixed order. The building keeps its
  // materials, while each floor gets its own textiles and pair of miniatures.
  let n = seed >>> 0
  function choose<T>(values: readonly T[]): T {
    const picked = values[n % values.length]
    n = Math.floor(n / values.length)
    return picked
  }
  const family = choose([5, 3, 1, 0, 4, 2])
  const base = styles[family]
  const wood = styles[choose(materials[family].wood)]
  const cloth = styles[choose(materials[family].textile)]
  const molding = choose(['inset', 'bead', 'flute'] as const)
  const print = choose(prints)
  n += 73 * (level - 1)
  const weave = choose(styles)
  const drape = choose(cuts)
  const art = choose(styles)
  const companion = choose(styles.filter((s) => s.painting !== art.painting))
  return {
    ...base,
    floor: wood.floor,
    panel: wood.panel,
    molding,
    print,
    runner: cloth.runner,
    carpet: cloth.carpet,
    curtain: cloth.curtain,
    drape,
    motif: weave.motif,
    border: weave.border,
    painting: art.painting,
    companion: companion.painting,
    variation: (seed + Math.imul(level - 1, 101)) >>> 0,
  }
}

// The trade sets the main finishes. The seed still selects the textiles,
// timber, prints and framed works within that set of materials.
const finishes = [
  {
    panel: panel('#34324f', '#57517b', '#9180aa', '#f4cf85'),
    paper: '#bfc6dc',
    curtain: lilac,
    runner: blue,
    carpet: lilac,
  },
  {
    panel: panel('#28544c', '#488878', '#9cbfa2', '#ede8b5'),
    paper: '#e3eedf',
    curtain: olive,
    runner: teal,
    carpet: olive,
  },
  {
    panel: panel('#683d28', '#ad6242', '#d69a57', '#f5d087'),
    paper: '#e6b990',
    curtain: honey,
    runner: brick,
    carpet: honey,
  },
  {
    panel: panel('#54332b', '#764431', '#ad7544', '#eac276'),
    paper: '#e8cb93',
    curtain: clay,
    runner: pine,
    carpet: brick,
    floor: styles[5].floor,
  },
  {
    panel: panel('#364951', '#527573', '#91b3a6', '#f5e3b6'),
    paper: '#fcf0da',
    curtain: teal,
    runner: teal,
    carpet: plum,
  },
  {
    panel: panel('#3d3d45', '#63656b', '#a79c82', '#ffcc76'),
    paper: '#c4ced0',
    curtain: blue,
    runner: honey,
    carpet: clay,
  },
]
export function workshopDecor(seed: number, level: number, kind: number): Decor {
  const base = decor(seed, level)
  return { ...base, ...finishes[kind] }
}
