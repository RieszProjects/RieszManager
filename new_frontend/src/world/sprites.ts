import { drawSocial, type SocialKind } from '../art/social'
import { drawCurio } from '../art/curios'
import { drawProjectTable } from '../art/projectTables'
import { drawFurniture, type Kind } from '../art/furniture'
import { drawGarden, type GardenKind } from '../art/garden'
import type { Item } from './plan'

const social = new Set(['conference', 'presentation', 'market', 'produce', 'pastry'])
const outside = new Set(['bamboo', 'rock', 'fountain', 'tree', 'seat', 'bush', 'tuft', 'fence'])
const still = new Set(['chair', 'table', 'seat', 'sofa', 'bookcase', 'board', 'lamp', 'bush', 'flower'])
// Bake reusable stills once, and reuse one raster per animation phase for identical props.
export class Sprites {
  private cache = new Map<string, { time: number; image: HTMLCanvasElement }>()
  draw(c: CanvasRenderingContext2D, item: Item, t: number, active: boolean) {
    const { variant, trade } = item
    const kind = item.compact ? 'bench' : item.kind
    const id = kind + variant + '-' + Number(active) + '-' + (trade ?? '')
    const time = still.has(kind) || (trade !== undefined && !active) ? 0 : Math.floor(t * 10)
    let entry = this.cache.get(id)
    if (!entry) {
      const image = document.createElement('canvas')
      image.width = 96
      image.height = 96
      entry = { time: -1, image }
      if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(id, entry)
    }
    if (entry.time !== time) {
      entry.time = time
      const ctx = entry.image.getContext('2d')!
      ctx.setTransform(1, 0, 0, 1, 48, 84)
      ctx.clearRect(-48, -84, 96, 96)
      if (trade !== undefined && (kind === 'desk' || kind === 'bench'))
        drawProjectTable(ctx, trade, variant, !!item.compact, t, active)
      else if (outside.has(kind)) drawGarden(ctx, kind as GardenKind, variant, t, false)
      else if (kind === 'curio') drawCurio(ctx, variant, t, active)
      else if (social.has(kind)) drawSocial(ctx, kind as SocialKind, variant, t, active)
      else drawFurniture(ctx, kind as Kind, variant, t, active, trade)
      if (kind === 'bookcase' && active) {
        ctx.fillStyle = '#b98152'
        ctx.fillRect(-17, -6, 14, 6)
        ctx.fillStyle = '#fff1c3'
        ctx.fillRect(-16, -8, 12, 3)
        ctx.fillStyle = '#73462f'
        ctx.fillRect(-13, -4, 6, 2)
      }
    }
    c.drawImage(entry.image, -48, -84)
  }
}
