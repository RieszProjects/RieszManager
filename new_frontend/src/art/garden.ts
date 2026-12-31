import { bamboo, rock } from './gardenRocks'
import { bird, cat, rabbit } from './gardenAnimals'
import { bush, tree, tuft } from './gardenPlants'
import { fence, seat } from './gardenWood'
import { fountain } from './gardenFountain'
import { pixels } from './gardenPixels'

const garden = { bamboo, rock, cat, rabbit, bird, tree, bush, fountain, seat, tuft, fence }
export type GardenKind = keyof typeof garden

export function drawGarden(ctx: CanvasRenderingContext2D, kind: GardenKind, variant: number, time: number, moving: boolean) {
  const animal = kind === 'cat' || kind === 'rabbit' || kind === 'bird'
  ctx.save()
  try {
    const plot = pixels(ctx, animal && variant % 2 !== 1)
    garden[kind](plot, Math.abs(variant), time, moving)
  } finally {
    ctx.restore()
  }
}
