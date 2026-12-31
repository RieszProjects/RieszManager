// 每组从受光面排到背光面。点阵里的句点表示保留下面一层。
const colors = {
  W: '#faf5ea',
  P: '#efe5d1',
  p: '#dcccb0',
  t: '#bfa98a',
  H: '#f3cf93',
  h: '#e0af76',
  o: '#c99763',
  b: '#a16f43',
  m: '#734a2b',
  d: '#4d311e',
  D: '#3b2e2a',
  L: '#b7cea5',
  l: '#87a878',
  g: '#5a7d56',
  G: '#38543a',
  F: '#263b2a',
  Y: '#f7dc88',
  y: '#e0a94f',
  a: '#b87a2e',
  A: '#82501b',
  R: '#df8a77',
  r: '#bc5b4b',
  u: '#8c3b31',
  U: '#5c241e',
  S: '#a7bac4',
  s: '#6f8796',
  n: '#475c6b',
  N: '#2b3945',
  I: '#dff2f5',
  i: '#a7d3de',
  c: '#6ca4b5',
  C: '#477487',
  v: '#dfd4bf',
  e: '#998775',
  f: '#568671',
  j: '#336157',
  k: '#23453f',
  '~': '#3b2e2a38',
}

export type Tone = keyof typeof colors
export type Tint = Partial<Record<Tone, Tone>>

export function brush(ctx: CanvasRenderingContext2D) {
  function box(color: Tone, x: number, y: number, w = 1, h = 1) {
    ctx.fillStyle = colors[color]
    ctx.fillRect(x, y, w, h)
  }
  function sprite(x: number, y: number, rows: string[], tint?: Tint) {
    rows.forEach((row, dy) => {
      for (let start = 0, end; start < row.length; start = end) {
        const key = row[start] as Tone
        end = start + 1
        while (row[end] === key) end++
        if (key in colors) box(tint?.[key] ?? key, x + start, y + dy, end - start)
      }
    })
  }
  return { box, sprite }
}
export type Brush = ReturnType<typeof brush>
// 同一件木器或布艺的明暗色阶一起替换，保留点阵本身的局部配色。
export function stained(pen: Brush, tint: Tint): Brush {
  return {
    box: (c, ...args) => pen.box(tint[c] ?? c, ...args),
    sprite: (x, y, rows, local) => pen.sprite(x, y, rows, local ? { ...tint, ...local } : tint),
  }
}
const finish: Tint[] = [
  { H: 'S', h: 's', o: 'n', b: 'n', m: 'N', d: 'D' },
  { H: 'I', h: 'P', o: 'S', b: 's', m: 'j', d: 'k' },
  { H: 'Y', h: 'h', o: 'o', b: 'a', m: 'm' },
  { H: 'h', h: 'o', o: 'b', b: 'm', m: 'd', d: 'D' },
  { H: 'P', h: 'p', o: 't', b: 'e', m: 'j', d: 'k' },
  { H: 'P', h: 'S', o: 's', b: 'n', m: 'N', d: 'D' },
]

export function workshopWood(pen: Brush, trade: number) {
  return stained(pen, finish[trade])
}
export type Painter = (pen: Brush, variant: number, time: number, active: boolean, trade?: number) => void

export function drawer({ box, sprite }: Brush, x: number, y: number, w: number, h: number) {
  box('d', x, y, w, h)
  box('b', x, y, w - 1, h - 1)
  box('o', x, y + 1, w - 2, h - 2)
  box('h', x, y, w - 2)
  box('b', x + w - 2, y, 1, h - 1)
  sprite(x + Math.floor((w - 5) / 2), y + 1, ['aYYYm', 'mAAAm'])
}

// 台面后缘、木纹、前缘倒角和下方阴影。
export function oak({ box }: Brush, w: number, y: number, depth: number) {
  box('m', 1, y, w - 2, depth + 3)
  box('m', 0, y + 1, w, depth + 1)
  box('h', 1, y + 1, w - 2, depth - 1)
  box('H', 1, y + 1, w - 3)
  box('o', w - 2, y + 1, 1, depth - 1)
  box('o', 1, y + Math.floor(depth / 2), w - 2)
  box('H', 2, y + 3, 7)
  box('o', 11, y + 2, 4)
  box('H', w - 12, y + depth - 2, 8)
  box('o', 4, y + depth - 3, 6)
  box('H', 1, y + depth, w - 2)
  box('o', 1, y + depth + 1, w - 2)
  box('b', w - 6, y + depth + 1, 5)
}

export function mug({ sprite }: Brush, x: number, y: number, red = false) {
  sprite(x, y, ['PmmP.', 'WPptb', 'WPptm', '.ttb~'], red ? { p: 'r', P: 'R', t: 'u', W: 'H' } : undefined)
}
