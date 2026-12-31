import { brush, type Painter } from './furniturePixels'
import { conference, presentation } from './socialMeeting'
import { market } from './socialMarket'
import { pastry, produce } from './socialShelves'

const items = {
  conference: [88, 36, conference],
  presentation: [68, 48, presentation],
  market: [88, 68, market],
  pastry: [50, 42, pastry],
  produce: [44, 42, produce],
} satisfies Record<string, [number, number, Painter]>

export type SocialKind = keyof typeof items

// 与房间家具共用脚底锚点。地面阴影和前后排人物由场景按深度绘制。
export function drawSocial(
  ctx: CanvasRenderingContext2D,
  kind: SocialKind,
  variant: number,
  time: number,
  active: boolean,
) {
  const [width, height, paint] = items[kind]
  ctx.save()
  try {
    ctx.translate(-width / 2, -height)
    paint(brush(ctx), Math.abs(variant), time, active)
  } finally {
    ctx.restore()
  }
}

const treats = {
  bun: [
    '....AAAAAA....',
    '..AaHWWPYYaA..',
    '.aWHaaaaaayYA.',
    '.YHAmYYYYAAay.',
    'aWHAYHaaayAAyA',
    'aYayHAAYAaAayA',
    'aYaaYYYAAYAayA',
    'aHyAAAAAAYayHA',
    'AyYyyYYYHayyaA',
    'AaHYyyyyyyyaaA',
    '.ayYHWWPPYaaa.',
    '.AaaaaayyaaaA.',
    '..AbaaaaaabA..',
    '....AAAAAA....',
  ],
  berry: [
    '.......Gg.....',
    '..Glgg.Gl.glG.',
    '...gLLglglgG..',
    '..ulGgLlGGgu..',
    '.uRRGgGglGrru.',
    '.rWRRrGrrrRru.',
    'uRWRHrrrrHrrru',
    'uRRrrrrHrrrruu',
    '.rRHrrrrrrHru.',
    '.urrrrHrrruuu.',
    '..urHrrrrHuu..',
    '...urrrruuu...',
    '....uurruu....',
    '......uu......',
  ],
  seed: [
    '...bb..bbb....',
    '...bHbbHHb....',
    '....bhhob.....',
    '...ugggGggG...',
    '....bHHob.G...',
    '...bWPHHhoGg..',
    '..bWPHGHHhob..',
    '..bPHlgHGhob..',
    '.bWPHHgGlHhob.',
    '.bPHPGgHHhobm.',
    '.bHHHHgHhhoom.',
    '.bhhhhhhooobm.',
    '..boooooobbm..',
    '...mmmmmmmm...',
  ],
}

export function drawTreat(ctx: CanvasRenderingContext2D, kind: keyof typeof treats) {
  ctx.save()
  try {
    brush(ctx).sprite(-7, -7, treats[kind])
  } finally {
    ctx.restore()
  }
}
