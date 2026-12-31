import { brush, type Painter } from './furniturePixels'
import { desk, bench, chair } from './furnitureOffice'
import { bookcase, clock, board, lamp } from './furnitureStudy'
import { plant, flower } from './furnitureGarden'
import { coffee, printer, water } from './furnitureMachines'
import { table } from './furnitureTable'
import { sofa } from './furnitureLounge'

const items = {
  desk: [48, 32, desk],
  bench: [36, 28, bench],
  chair: [18, 20, chair],
  bookcase: [48, 46, bookcase],
  board: [42, 38, board],
  lamp: [16, 38, lamp],
  clock: [22, 42, clock],
  plant: [22, 30, plant],
  flower: [16, 16, flower],
  coffee: [34, 32, coffee],
  water: [14, 27, water],
  printer: [24, 22, printer],
  sofa: [54, 28, sofa],
  table: [40, 22, table],
} satisfies Record<string, [number, number, Painter]>

export type Kind = keyof typeof items

export function drawFurniture(
  ctx: CanvasRenderingContext2D,
  kind: Kind,
  variant: number,
  time: number,
  active: boolean,
  trade?: number,
) {
  const [width, height, paint] = items[kind]
  ctx.save()
  try {
    ctx.translate(-width / 2, -height)
    paint(brush(ctx), Math.abs(variant), time, active, trade)
  } finally {
    ctx.restore()
  }
}
