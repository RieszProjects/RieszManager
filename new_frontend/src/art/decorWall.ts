import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'

const sprigs = {
  sprig: ['...s...', 'ls.s.sl', '.ss.ss.', '...s...', '..l....'],
  stripe: ['s.l', 's.l', 's.l', 's.l', 's.l'],
  trellis: ['..s..', '.s.l.', 's...l', '.l.s.', '..l..'],
  floret: ['.lsl.', 'ls.sl', '.lsl.', '..s..', '.s...'],
  spark: ['..l..', '..s..', 'lsssl', '..s..', '..l..'],
  reed: ['.sl.s', 's.s.l', 'l.s.s', '..s..', '..l..'],
}

export function wallpaper(p: Plot, x: number, y: number, w: number, h: number, theme: Decor) {
  p(theme.paper, x, y, w, h)
  const ink = { s: '#77433118', l: '#fffbe976' }
  const motif = sprigs[theme.print]
  const step = theme.print === 'trellis' ? 10 : 16
  const shift = theme.variation % 7
  for (let u = x + shift; u <= x + w - 7; u += step) {
    if (theme.print === 'stripe' || theme.print === 'reed') {
      p('#77433110', u, y, 1, h)
      p('#fffbe954', u + 1, y, 1, h)
    }
    for (let j = 0; j * 10 + 8 <= h; j++) {
      const v = u + ((j % 2) * step) / 2
      if (v + motif[0].length <= x + w) stamp(p, ink, v, y + j * 10 + 3, motif)
    }
  }
  p('#75422121', x, y, w, 2)
  p('#75422110', x, y + 2, w, 2)
}

export function wainscot(p: Plot, x: number, foot: number, w: number, theme: Decor) {
  const { nut, oak, trim, lip } = theme.panel
  const { molding } = theme
  const panels = Math.max(1, Math.round(w / (molding === 'flute' ? 10 : molding === 'bead' ? 18 : 26)))
  p(oak, x + 1, foot - 10, w - 2, 9)
  for (let i = 0; i < panels; i++) {
    const u = x + Math.round((i * w) / panels) + 2
    const width = x + Math.round(((i + 1) * w) / panels) - u - 2
    if (molding === 'flute') {
      p(nut, u, foot - 8, 1, 7)
      p(trim, u + 1, foot - 8, 1, 6)
    } else {
      p(trim, u, foot - 8, width, 6)
      p(nut, u, foot - 8, width - 1, 5)
      p(oak, u + 1, foot - 7, width - 2, 4)
      if (molding === 'bead') {
        const mid = u + Math.floor(width / 2)
        p(trim, mid - 1, foot - 6, 3, 2)
        p(lip, mid, foot - 6)
      }
    }
  }
}

// 从两侧向窗心画褶裥。短窗保留窗楣，避免遮掉大半窗景。
export function curtains(p: Plot, x: number, y: number, h: number, theme: Decor) {
  const { d, f, m, s, h: gold } = theme.curtain
  const { drape } = theme
  const tall = h > 14
  const tie = tall ? 16 + (theme.variation % 3) : 9
  const span = tall ? 26 : 23
  p(theme.panel.nut, x - span, y - 2, span * 2, 2)
  p(theme.panel.lip, x - span, y - 2, span * 2)
  for (const sign of [-1, 1]) {
    const fold: Plot = (c, i, j, w = 1, b = 1) => p(c, x + (sign < 0 ? i - span : span - i - w), y + j, w, b)
    for (let j = 0; j < h; j++) {
      const width = (tall ? 5 : 3) + Math.floor(Math.abs(tie - j) / 3)
      fold(d, 0, j, width)
      fold(f, 1, j, width - 2)
      fold(m, 1, j)
      if (width >= 5) fold(s, width - 2, j)
      if (width >= 8) fold(m, 3, j)
      if (j === h - 2 && drape === 'band') fold(gold, 1, j, width - 2)
    }
    fold('#bd812e', 0, tie, tall ? 6 : 4, 2)
    fold(gold, 0, tie, tall ? 5 : 3)
    if (tall) {
      fold(gold, 5, tie + 1, 1, 3)
      fold('#db9d46', 5, tie + 4, 2, 2)
    }
    if (drape === 'gather') continue
    for (let i = 1; i < span; i++) {
      const drop = drape === 'band' ? 2 : 1 + Math.floor(3 * Math.sin((i * Math.PI) / span))
      fold(i % 5 === 0 ? m : f, i, 0, 1, drop)
      fold(d, i, drop)
      if (i % 5 === 0) fold(gold, i, drop)
    }
  }
}
