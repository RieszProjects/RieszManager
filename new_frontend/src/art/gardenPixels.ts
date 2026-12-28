export type Ink = Record<string, string>
export type Plot = (color: string, x: number, y: number, width?: number, height?: number) => void

// 从向右的原稿逐行取连续同色像素。朝左时仅反转列坐标。
export function pixels(ctx: CanvasRenderingContext2D, left: boolean): Plot {
  let ink = ''
  return (color, x, y, w = 1, h = 1) => {
    if (ink !== color) ctx.fillStyle = ink = color
    ctx.fillRect(left ? -x - w : x, y, w, h)
  }
}

export function stamp(p: Plot, ink: Ink, x: number, y: number, rows: string[]) {
  for (const row of rows) {
    for (let i = 0; i < row.length;) {
      const start = i
      const tag = row[i++]
      while (row[i] === tag) i++
      if (tag !== '.') p(ink[tag], x + start, y, i - start)
    }
    y++
  }
}
