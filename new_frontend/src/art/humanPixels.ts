// 图案以空格分行，点为透明像素。左右朝向仅翻转像素位置。
export function brush(ctx: CanvasRenderingContext2D, colors: Record<string, string>, mirror: boolean) {
  function fill(key: string, x: number, y: number, width = 1, height = 1) {
    ctx.fillStyle = colors[key]
    ctx.fillRect(mirror ? 1 - x - width : x, y, width, height)
  }
  function stamp(x: number, y: number, pattern: string) {
    let i = 0,
      line = 0
    while (i < pattern.length) {
      const key = pattern[i++]
      if (key === ' ') {
        line = i
        y++
        continue
      }
      const start = i - 1
      while (pattern[i] === key) i++
      if (key !== '.') fill(key, x + start - line, y, i - start)
    }
  }
  return { fill, stamp }
}
export type Brush = ReturnType<typeof brush>
