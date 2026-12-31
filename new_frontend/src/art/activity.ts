import type { Actor } from '../world/life'
import { drawTreat } from './social'
import { pixels, stamp } from './gardenPixels'

type Context = CanvasRenderingContext2D

export function carry(c: Context, kind: NonNullable<Actor['holding']>, dir: Actor['dir'], t: number) {
  c.save()
  c.translate(dir === 'left' ? -9 : 9, -10 + Math.round(Math.sin(t * 4)))
  drawTreat(c, kind)
  c.restore()
}

export const ink = { w: '#fff9e1', s: '#543c33', p: '#ef9475', y: '#f8c568', g: '#3d7460' }
export function shadow(c: Context, width: number, depth: number) {
  const p = pixels(c, false)
  for (let y = -depth; y <= depth; y++) {
    const w = Math.round(width * Math.sqrt(1 - (y / depth) ** 2))
    p('#28303724', -w + 2, y, w * 2)
    if (w > 3) p('#422e2628', -w + 4, y - 1, w * 2 - 6)
  }
}

export function signal(c: Context, kind: string, t: number) {
  const p = pixels(c, false)
  const off = -Math.round(Math.sin(t * 4))
  const rows =
    kind === 'pet'
      ? ['.ss..ss.', 'sppsspps', 'spwpppps', 'spppppps', '.spppps.', '..spps..', '...ss...']
      : kind === 'file'
        ? ['.sssss....', 'syyyys....', 'sywwwssss.', 'sywwwwwws.', 'sssyyyyyys', 'syyyyyyyys', 'syyyyyyyys', '.ssssssss.']
        : kind === 'wait'
          ? ['.ssss.', 'syyyys', 'sywwys', 'sywwys', 'syyyys', 'sywwys', '.ssss.']
          : kind === 'chat'
            ? [
                '..sssssss..',
                '.swwwwwwws.',
                'swwwwwwwwws',
                'swgwgwgwwws',
                'swwwwwwwwws',
                '.sswwwssss.',
                '..sws......',
                '..ss.......',
              ]
            : ['..w..', '..w..', 'wwyww', '..w..', '..w..']
  stamp(p, ink, -Math.floor(rows[0].length / 2), off - rows.length, rows)
}
