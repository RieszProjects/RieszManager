import { brush, stained, oak, workshopWood, type Brush, type Tint } from './furniturePixels'
import { projectsInProgress } from './workInProgress'
import { astronomy, chemistry, construction } from './projectTablesNature'
import { library, gallery, robotics } from './projectTablesStudio'

const projects = [
  { paint: astronomy, cloth: { L: 'i', l: 'C', g: 'n', G: 'N' } },
  { paint: chemistry, cloth: { L: 'I', l: 'i', g: 'c', G: 'C' } },
  { paint: construction, cloth: {} },
  { paint: library, cloth: { L: 'H', l: 'R', g: 'r', G: 'u' } },
  { paint: gallery, cloth: { L: 'W', l: 'P', g: 'p', G: 'e' } },
  { paint: robotics, cloth: { L: 'Y', l: 'y', g: 'a', G: 'A' } },
] as const

const palette: Tint[] = [
  { i: 'L', I: 'P', c: 'l', C: 'g' },
  { l: 'Y', g: 'y', j: 'r' },
  { r: 's', u: 'N' },
  { P: 'H', W: 'P' },
  { l: 'R', g: 'r' },
  { y: 'c', Y: 'i', a: 'C' },
]

// 以桌脚为基准。窄桌的前缘低一格，缩短桌腿中段，保留脚座和顶端雕花。
function frame(pen: Brush, w: number, edge: number, depth: number) {
  const { box, sprite } = pen
  const rail = edge + 3
  box('d', 3, rail, w - 6, 4)
  box('b', 4, rail + 1, w - 8)
  box('m', 4, rail + 2, w - 8)
  for (const x of [2, w - 8]) {
    sprite(x, rail, ['mbbbmd', 'mhyobd', 'moyabd', '.mhom.', '.mobd.'])
    box('m', x + 1, rail + 5, 4, -rail - 9)
    box('h', x + 2, rail + 5, 1, -rail - 9)
    sprite(x, -4, ['.mobd.', 'mhyabd', 'mbbbmd', '.mddm.'])
  }
  oak(pen, w, edge - depth, depth)
}

// 配件下面的织带垂在椅背两侧，金线和流苏落在桌沿外。
function runner({ sprite }: Brush, x: number, edge: number, tint: Tint) {
  sprite(
    x,
    edge - 7,
    [
      'GggggggggG',
      'gLllllllLg',
      'gLllllllLg',
      'gLllllllLg',
      'gLllllllLg',
      'gLllllllLg',
      'gLllllllLg',
      'gLLLLLLLLg',
      'GgggyygggG',
      'GygYggYgyG',
      'GgggyygggG',
      '.GyggggyG.',
      '..YGggGY..',
      '....yy....',
    ],
    tint,
  )
}

// 主件和配件按各自底边定位。换边时保留光源方向，紧凑款也不缩放点阵。
export function drawProjectTable(
  ctx: CanvasRenderingContext2D,
  style: number,
  variant: number,
  compact: boolean,
  time: number,
  active: boolean,
) {
  const w = compact ? 36 : 48
  const { paint, cloth } = projects[Math.abs(style) % projects.length]
  const edge = compact ? -13 : -14
  const alternate = (variant & 1) !== 0
  const inset = compact ? 2 : 5
  const main = alternate ? w - inset - 19 : inset
  const side = alternate ? inset : w - inset - 12
  ctx.save()
  try {
    ctx.translate(-w / 2, 0)
    const pen = brush(ctx)
    const material = workshopWood(pen, style)
    frame(material, w, edge, compact ? 9 : 10)
    if (style === 5 || style === 2) {
      pen.box(style === 5 ? 'n' : 'b', 3, edge + 3, w - 6, 4)
      for (let i = 4; i < w - 5; i += 5)
        pen.sprite(i, edge + 3, style === 5 ? ['..yy.', '.yy..', 'yy...'] : ['HhH..', 'obb..', 'bmb..'])
    }
    runner(pen, side + 1, edge, cloth)
    if (!compact)
      pen.sprite(alternate ? 16 : 22, -20, [
        '.pppppppp.',
        'WWWWWWWPp~',
        'WPsstPPtp~',
        'WPPPPPYrp~',
        'pppptamm~~',
        '.~~~~~~...',
      ])
    // 时间以秒计，静态画面用 -1 区别于动画起始帧。
    const phase = active ? (Math.floor(time * 4) + variant * 5) % 6 : -1
    const top = variant % 4 < 2 ? pen : stained(pen, palette[style])
    if (variant % 3 === 2) projectsInProgress[style](top, main, side, edge - 4, phase)
    else paint(top, main, side, edge - 4, alternate, phase)
  } finally {
    ctx.restore()
  }
}
