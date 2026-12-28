import { Sprites } from './sprites'
import { drawGarden } from '../art/garden'
import { drawHuman } from '../art/human'
import { ground, noise } from '../art/interior'
import { pixels, stamp } from '../art/gardenPixels'
import type { Profile } from '../cards/service'
import type { Point } from './geometry'
import { identity, type Actor, type Life } from './life'
import { areaAt, wallHeight, wingAt, type Plan } from './plan'
import type { Animal } from './pets'
import type { Target } from './targets'

type Context = CanvasRenderingContext2D

const ink = { w: '#fff9e1', s: '#543c33', p: '#ef9475', y: '#f8c568', g: '#3d7460' }
function shadow(c: Context, width: number, depth: number) {
  const p = pixels(c, false)
  for (let y = -depth; y <= depth; y++) {
    const w = Math.round(width * Math.sqrt(1 - (y / depth) ** 2))
    p('#28303724', -w + 2, y, w * 2)
    if (w > 3) p('#422e2628', -w + 4, y - 1, w * 2 - 6)
  }
}

function signal(c: Context, kind: string, t: number) {
  const p = pixels(c, false)
  const off = -Math.round(Math.sin(t * 4))
  const rows =
    kind === 'pet'
      ? ['.ss..ss.', 'sppsspps', 'spwpppps', 'spppppps', '.spppps.', '..spps..', '...ss...']
      : kind === 'file'
        ? [
            '.sssss....',
            'syyyys....',
            'sywwwssss.',
            'sywwwwwws.',
            'sssyyyyyys',
            'syyyyyyyys',
            'syyyyyyyys',
            '.ssssssss.',
          ]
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
export type Frame = {
  life: Life
  hero: Actor
  profile: Profile
  animals: Animal[]
  focus?: Target
  nearby?: boolean
  camera: Point
  anonymous?: boolean
  mobile: boolean
}
type Layer = { y: number; draw: () => void }

export class Painter {
  private tiles = new Map<string, HTMLCanvasElement>()
  private last?: Plan
  private frame?: Frame
  private sprites = new Sprites()
  scale = 2
  left = 0
  top = 0
  constructor(
    readonly canvas: HTMLCanvasElement,
    private c = canvas.getContext('2d', { alpha: false })!,
  ) {}
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    const ratio = window.devicePixelRatio
    this.scale = Math.max(1, Math.round(Math.min(w / 492, h / 290)))
    if (w < 620) this.scale = w < 340 ? 1 : 2
    const k = Math.max(1, Math.round(this.scale * ratio))
    this.scale = k / ratio
    const width = Math.ceil(w / this.scale)
    const height = Math.ceil(h / this.scale)
    if (width === this.canvas.width && height === this.canvas.height) return
    this.canvas.width = width
    this.canvas.height = height
    this.c.imageSmoothingEnabled = false
    // Changing either bitmap dimension clears the canvas before the next animation tick.
    if (this.frame) this.render(this.frame)
  }
  world(clientX: number, clientY: number) {
    return { x: this.left + clientX / this.scale, y: this.top + clientY / this.scale }
  }
  private floor(plan: Plan) {
    if (plan !== this.last) {
      this.last = plan
      this.tiles.clear()
    }
    const size = 256
    for (let x = Math.floor(this.left / size) * size; x < this.left + this.canvas.width; x += size)
      for (let y = Math.floor(this.top / size) * size; y < this.top + this.canvas.height; y += size) {
        const k = x + '|' + y
        let tile = this.tiles.get(k)
        if (!tile) {
          tile = document.createElement('canvas')
          tile.width = tile.height = size
          const ctx = tile.getContext('2d')!
          ctx.translate(-x, -y)
          ground(ctx, plan, { x, y, w: size, h: size })
          if (this.tiles.size >= 54) this.tiles.delete(this.tiles.keys().next().value!)
          this.tiles.set(k, tile)
        }
        this.c.drawImage(tile, x, y)
      }
  }
  render(frame: Frame) {
    this.frame = frame
    const { hero, life, profile, animals, focus, camera, anonymous, mobile, nearby = true } = frame
    const { canvas, c } = this,
      t = life.time,
      plan = life.plan
    this.left = Math.round(camera.x - canvas.width / 2)
    this.top = Math.round(camera.y - canvas.height / 2)
    const visible = ({ x, y }: Point) =>
      x > this.left - 48 &&
      x < this.left + canvas.width + 48 &&
      y > this.top - 10 &&
      y < this.top + canvas.height + 88
    const layers: Layer[] = []
    function layer(a: Point, draw: () => void, offset = 0) {
      layers.push({
        y: a.y + offset,
        draw: () => {
          c.save()
          c.translate(Math.round(a.x), Math.round(a.y))
          draw()
          c.restore()
        },
      })
    }
    c.save()
    c.translate(-this.left, -this.top)
    this.floor(plan)
    for (const a of plan.items)
      if (visible(a)) {
        const { kind } = a
        const npc = a.owner ? life.staff.get(a.owner) : undefined
        const occupied = !!npc && npc.seated > 0
        const chair = kind === 'chair'
        const seat = chair && npc && occupied ? Math.round((1 - npc.seated) * 8) : 0
        const passing = chair && npc?.path.length && !occupied && Math.hypot(npc.x - a.x, npc.y - a.y) < 24
        const shift = passing ? Math.round(Math.max(0, 24 - Math.hypot(npc.x - a.x, npc.y - a.y)) * 0.64) : 0
        layer(
          a,
          () => {
            c.translate(shift, seat)
            if (
              a.y > hero.y &&
              a.y - hero.y < 40 &&
              Math.abs(a.x - hero.x) < a.width / 2 + 5 &&
              ['tree', 'bookcase', 'board'].includes(kind)
            )
              c.globalAlpha = 0.55
            if (!chair || !occupied) shadow(c, Math.round(a.width * 0.53), kind === 'tree' ? 10 : 5)
            this.sprites.draw(c, a, t, !!occupied || (!chair && a === focus))
          },
          chair && occupied ? seat + 1 : 0,
        )
      }
    const people = [...life.staff.values()].filter((a) => visible(a) && a.entering <= t)
    for (const a of people)
      layer(
        a,
        () => {
          c.translate(0, -Math.round(8 * a.seated))
          if (!a.seated) shadow(c, 9, 3)
          drawHuman(c, identity(a.person, profile).look, a.dir, a.pose, a.travel, t)
          if (a.person.state === 'waiting') {
            c.translate(0, -36)
            signal(c, 'wait', t)
          }
          if (a.pose === 'read' && Math.sin(t * 0.85 + a.key) > 0.68) {
            c.translate(5, -33)
            signal(c, 'chat', t * 0.5)
          }
        },
        -Math.round(8 * a.seated),
      )
    for (const a of animals)
      if (visible(a))
        layer(a, () => {
          shadow(c, a.kind === 'cat' ? 10 : 6, 3)
          if (a.affection !== undefined) {
            const lift = Math.round(Math.abs(Math.sin(Math.min(Math.PI * 2, a.affection * 8))) * 3)
            c.translate(0, -lift)
            c.save()
            c.translate(0, -20 - Math.round(a.affection * 4))
            signal(c, 'pet', t)
            c.restore()
          }
          drawGarden(c, a.kind, Number(a.right), t, a.moving)
        })
    const p = pixels(c, false)
    if (!anonymous) {
      layer(hero, () => {
        shadow(c, 10, 4)
        drawHuman(c, profile.player?.look ?? '12100213', hero.dir, hero.pose, hero.travel, t)
        const bob = Math.round(Math.sin(t * 3))
        if (t < 4) stamp(p, ink, -3, -42 + bob, ['...s...', '..sws..', '.swyws.', '..sys..', '...s...'])
      })
      if (hero.path.length) {
        const to = hero.path.at(-1)!
        for (let i = 0; i < 8; i++)
          p(
            '#fff1b5',
            to.x + Math.round(6 * Math.cos((i * Math.PI) / 4)),
            to.y + Math.round(3 * Math.sin((i * Math.PI) / 4)),
            2,
          )
      }
    }
    // Repaint the foreground face of a partition over feet on its far side.
    const behind = (w: Plan['walls'][number], a: Point) =>
      a.y < w.y + w.h && a.y > w.y - 24 && a.x >= w.x - 8 && a.x < w.x + w.w + 8
    const walls = plan.walls.filter(
      (w) =>
        w.h === 12 &&
        w.x < this.left + canvas.width &&
        w.x + w.w > this.left &&
        w.y > this.top - 10 &&
        w.y < this.top + canvas.height + 32,
    )
    for (const w of walls) {
      const concealed = behind(w, hero) || people.some((a) => behind(w, a))
      if (!concealed) continue
      layers.push({
        y: w.y + w.h,
        draw: () => {
          c.save()
          c.beginPath()
          c.rect(w.x, w.y + w.h - wallHeight, w.w, wallHeight)
          c.clip()
          c.globalAlpha = 0.38
          this.floor(plan)
          c.restore()
        },
      })
    }
    layers.sort((a, b) => a.y - b.y)
    for (const layer of layers) layer.draw()
    const room = areaAt(wingAt(plan, camera.x), camera)
    for (let i = 0; i < 40; i++) {
      const x = this.left + Math.floor((noise(i, 91) * canvas.width + t * 2) % canvas.width)
      const y = this.top + Math.floor((noise(65, i) * canvas.height + t * 3) % canvas.height)
      if (Math.sin(t + i) > 0.4) p(room === 'garden' ? '#fff3c8b0' : '#fff3c882', x, y, i % 4 ? 1 : 2)
    }
    if (focus && !('moving' in focus && focus.affection !== undefined)) {
      const person = 'person' in focus,
        pet = 'moving' in focus
      const file = !person && focus.kind === 'bookcase'
      const x = Math.round(focus.x),
        y = Math.round(focus.y) - (person ? 36 + Math.round(8 * focus.seated) : pet ? 20 : file ? 48 : 34)
      c.save()
      c.translate(x, y)
      signal(c, person ? 'chat' : file ? 'file' : 'glow', t)
      if (nearby && !mobile)
        stamp(p, ink, 8, -8, [
          '.sssss.',
          'swwwwws',
          'swgggws',
          'swgwwws',
          'swggwws',
          'swgwwws',
          'swgggws',
          'swwwwws',
          '.sssss.',
        ])
      c.restore()
    }
    c.restore()
  }
}
