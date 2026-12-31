import { brush, oak, stained, type Brush } from './furniturePixels'
import { orrery, aquarium, greenhouse } from './curiosGarden'
import { gramophone, bust, railway } from './curiosStudio'

export { drawDeskToy, drawPortrait } from './curiosMiniatures'

// 展柜以台面后缘定位，前缘留出两行，让收藏品落在台面上。
function cabinet(pen: Brush, y: number) {
  const { box, sprite } = pen
  for (const x of [3, 27]) sprite(x, 38, ['mhoobm', 'mhobbm', '.byam.', '.mmm..'])
  box('d', 2, y + 4, 32, 36 - y)
  box('b', 3, y + 5, 30, 34 - y)
  box('m', 6, y + 6, 24, 32 - y)
  box('o', 7, y + 7, 22, 31 - y)
  box('b', 8, y + 8, 20, 29 - y)
  for (const x of [3, 30]) {
    box('o', x, y + 6, 3, 32 - y)
    box('h', x, y + 6, 1, 32 - y)
    box('y', x, 37, 3)
  }
  const mid = Math.floor((y + 42) / 2)
  sprite(12, mid, ['.mAaaaaaaAm.', 'mYWPYYYyyyam', '.ayyyyyyyaa.', '..mmmmmmmm..'])
  box('h', 3, 38, 28)
  oak(pen, 36, y, 4)
}

function marble({ box, sprite }: Brush) {
  box('e', 9, 28, 18, 11)
  box('P', 10, 30, 16, 8)
  box('p', 21, 30, 5, 8)
  for (const x of [11, 14, 17, 20, 23]) {
    box('t', x, 32, 1, 5)
    box(x < 20 ? 'W' : 'P', x + 1, 32, 1, 5)
  }
  for (const y of [26, 38]) {
    box('e', 5, y, 26, 3)
    box('W', 6, y, 23)
    box('P', 6, y + 1, 18)
    box('p', 24, y + 1, 6)
  }
  box('t', 8, 29, 20, 2)
  box('P', 9, 29, 16)
  box('e', 6, 41, 24)
  sprite(15, 31, ['..aa..', '.aYYa.', 'aYWyya', '.ayaa.', '..AA..'])
}

const exhibits = [orrery, aquarium, greenhouse, gramophone, bust, railway]

// 绘制区为 36×42，坐标原点在脚底中央。时间与办公室其他家具一样以秒计。
export function drawCurio(ctx: CanvasRenderingContext2D, variant: number, time: number, active: boolean) {
  const paint = exhibits[Math.abs(variant) % exhibits.length]
  ctx.save()
  try {
    ctx.translate(-18, -42)
    const pen = brush(ctx)
    if (paint === bust) marble(pen)
    else if (paint === orrery) cabinet(stained(pen, { h: 'o', o: 'b', b: 'm', m: 'd' }), 28)
    else cabinet(pen, paint === railway ? 25 : 28)
    paint(pen, time, active)
  } finally {
    ctx.restore()
  }
}
