import { studio } from '../world/studios'
import type { Wing } from '../world/plan'
import type { Rect } from '../world/geometry'
import type { Decor } from './decor'
import type { Plot } from './gardenPixels'
import { rug } from './interiorFloor'

// An eight-point wind rose marks the observatory crossing. Everything is drawn
// on the same integer grid as the brass dots in the surrounding stone.
function compass(p: Plot, x: number, y: number) {
  for (let j = -24; j <= 24; j++) {
    const r = Math.min(34, 54 - Math.abs(j) * 1.5)
    const half = Math.floor(r)
    const edge = Math.abs(j) === 24
    p('#59463a58', x - half + 1, y + j + 2, half * 2 + 1)
    p(edge ? '#675034' : '#63533b', x - half, y + j, half * 2 + 1)
    if (edge) continue
    p('#c6a169', x - half + 1, y + j, half * 2 - 1)
    if (Math.abs(j) < 23) p('#46536a', x - half + 2, y + j, half * 2 - 3)
    if (Math.abs(j) < 20) p('#5a6782', x - half + 6, y + j, half * 2 - 11)
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    const d = i % 2 ? 14 : 21
    for (let u = 0; u < d; u++) {
      const v = Math.ceil(4 - (4 * u) / d)
      for (let j = 1 - v; j < v; j++)
        p(
          j > 0 ? '#c4a064' : '#ffe3a0',
          x + Math.round(u * Math.cos(a) - j * Math.sin(a)),
          y + Math.round((u * Math.sin(a) + j * Math.cos(a)) * 0.77),
        )
    }
    p('#f6d899', x + Math.round(26 * Math.cos(a)), y + Math.round(18 * Math.sin(a)), 2, 2)
  }
  p('#8e6639', x - 3, y - 2, 7, 5)
  p('#ffe9b9', x - 2, y - 1, 5, 3)
}

export function studioRugs(p: Plot, w: Wing, view: Rect, theme: Decor) {
  const { style, display } = studio(w)
  const { x } = w
  const studyTop = Math.max(w.east + 22, -209)
  if (w.east <= -200) rug(p, x + 162, studyTop, 112, -124 - studyTop, style % 2 === 0, view, theme)
  else rug(p, x + 163, -82, 110, 43, style % 2 === 0, view, theme)
  if (style === 0) compass(p, x, -102)
  if (style === 2 || style === 4) rug(p, x + display.x - 30, display.y - 18, 60, 46, true, view, theme)
  if (style === 3) {
    rug(p, x + display.x - 46, -230, 92, 64, false, view, theme)
    rug(p, x - 134, -84, 268, 46, false, view, theme)
  }
  if (style === 5) rug(p, x + display.x - 44, -80, 88, 48, true, view, theme)
}
