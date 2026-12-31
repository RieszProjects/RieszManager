import { sceneScale } from './zoom'
import { Sprites } from './sprites'
import { drawGarden } from '../art/garden'
import { crossing, follower } from '../art/paperJourney'
import { duckPond } from './courtyard'
import type { PaperTrip } from './paperTrip'
import { koi } from '../art/waterGarden'
import { handTool, paperGlider } from '../art/workMotions'
import { drawHuman } from '../art/human'
import { carry, shadow, signal, ink } from '../art/activity'
import { foregroundAlpha, revealPassage } from '../art/cutaway'
import { ground, noise } from '../art/interior'
import { pixels, stamp } from '../art/gardenPixels'
import type { Profile } from '../cards/service'
import type { Point } from './geometry'
import type { Actor, Life, Worker } from './life'
import { identity } from './identity'
import { areaAt, sceneAt, wingAt, type Scene } from './plan'
import type { Animal } from './pets'
import { landingBlend } from './stairs'
import { promptY, type Target } from './targets'

export type Frame = {
  life: Life
  hero: Actor & { stride?: number }
  profile: Profile
  animals: Animal[]
  paper?: PaperTrip
  focus?: Target
  nearby?: boolean
  camera: Point
  landing?: Point & { level?: number; time: number }
  anonymous?: boolean
  mobile: boolean
}
type Layer = { y: number; draw: () => void }

export class Painter {
  private tiles = new Map<string, HTMLCanvasElement>()
  private last?: Scene
  private frame?: Frame
  private adjacent?: Painter
  private sprites = new Sprites()
  private preferred?: number
  people: Worker[] = []
  scale = 2
  left = 0
  top = 0
  constructor(
    readonly canvas: HTMLCanvasElement,
    private c = canvas.getContext('2d', { alpha: false })!,
  ) {}
  zoom(step: number) {
    this.preferred = step ? this.scale + step / window.devicePixelRatio : undefined
    this.resize()
    if (step) this.preferred = this.scale
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    this.scale = sceneScale(w, h, window.devicePixelRatio, this.preferred)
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
    const rect = this.canvas.getBoundingClientRect()
    return {
      x: this.left + ((clientX - rect.left) * this.canvas.width) / rect.width,
      y: this.top + ((clientY - rect.top) * this.canvas.height) / rect.height,
    }
  }
  private floor(plan: Scene) {
    if (plan !== this.last) {
      this.last = plan
      this.tiles.clear()
    }
    const size = 256
    const limit = Math.max(
      54,
      (Math.ceil(this.canvas.width / size) + 2) * (Math.ceil(this.canvas.height / size) + 2),
    )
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
          if (this.tiles.size >= limit) this.tiles.delete(this.tiles.keys().next().value!)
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
      plan = sceneAt(life.plan, hero)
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
    const p = pixels(c, false)
    for (const pool of plan.pools)
      if (
        Math.abs(pool.x - camera.x) < canvas.width / 2 + pool.width &&
        Math.abs(pool.y - camera.y) < canvas.height / 2 + pool.depth
      )
        koi(p, pool, t)
    const paper = frame.paper
    if (paper && !anonymous) {
      const pond = duckPond(plan.shop)
      if (
        plan.level === 1 &&
        Math.abs(pond.x - camera.x) < canvas.width / 2 + 128 &&
        Math.abs(pond.y - camera.y) < canvas.height / 2 + 160
      )
        layer(pond, () => crossing(p, paper))
      const duck = paper.duck
      if (duck && visible(duck)) {
        const besideFace = Math.abs(duck.x - hero.x) < 15 && duck.y - duck.lift < hero.y - 5
        layer(duck, () => follower(p, duck, paper.time), besideFace ? hero.y - duck.y - 1 : duck.lift > 1 ? 36 : 0)
      }
    }
    const people = [...life.staff.values()].filter(
      (a) => a.level === plan.level && visible(a) && a.entering <= t && sceneAt(life.plan, a) === plan,
    )
    this.people = people
    const participants = people.filter((a) => a.visit?.kind === 'meeting' && !a.path.length)
    const meetings = new Set(participants.map((a) => a.person.project))
    for (const a of plan.items)
      if (visible(a)) {
        const { kind } = a
        const npc = a.owner ? life.staff.get(a.owner) : undefined
        const chair = kind === 'chair'
        const front =
          chair && !a.owner && participants.some((n) => n.dir === 'up' && n.x === a.x && n.y === a.y + 4)
        const occupied = front || (!!npc && npc.seated > 0 && npc.level === plan.level)
        const seat = chair && npc && occupied ? 1 - npc.seated : 0
        const passing = chair && npc?.path.length && !occupied && Math.hypot(npc.x - a.x, npc.y - a.y) < 24
        const shift = occupied
          ? Math.round(seat * 12)
          : passing
            ? Math.round(Math.max(0, 24 - Math.hypot(npc.x - a.x, npc.y - a.y)) * 0.64)
            : 0
        layer(
          a,
          () => {
            c.translate(shift, 0)
            if (!anonymous) c.globalAlpha = foregroundAlpha(a, hero)
            if (!chair || !occupied) shadow(c, Math.round(a.width * 0.53), kind === 'tree' ? 10 : 5)
            const inUse =
              (occupied && (chair || npc?.person.state === 'busy')) ||
              (a.touchedUntil ?? 0) > t ||
              ((kind === 'presentation' || kind === 'conference') &&
                life.plan.byProject.get(a.project)?.common.projects.some((id) => meetings.has(id)) === true)
            const preview = a === focus && !chair && kind !== 'curio' && !a.owner
            this.sprites.draw(c, a, t, inUse || preview)
            if (npc && !chair && npc.finished !== undefined && t - npc.finished < 1.65)
              paperGlider(c, t - npc.finished, npc.key)
          },
          chair && occupied && (!npc || npc.dir === 'up')
            ? 1
            : chair && npc?.foldUntil && npc.foldUntil > t
              ? -5
              : 0,
        )
      }
    for (const a of people) {
      const seatedHeight = participants.includes(a) && a.dir === 'up' ? 6 : Math.round(8 * a.seated)
      layer(
        a,
        () => {
          c.translate(0, -seatedHeight)
          if (!seatedHeight) shadow(c, 9, 3)
          const folding = (a.foldUntil ?? 0) > t
          drawHuman(
            c,
            identity(a.person, profile).look,
            a.dir,
            a.pose,
            a.travel,
            t,
            folding ? 0.53 + 0.32 * Math.sin(14 * t) : 0,
          )
          if (a.pose === 'type' && a.action === 'work' && a.seated === 1) {
            const wing = life.plan.byProject.get(a.person.project)
            if (wing) handTool(c, wing.theme, t, a.key)
          }
          if ((a.snackUntil ?? 0) > t) carry(c, 'bun', a.dir, t)
          if ((a.thanksUntil ?? 0) > t) {
            c.translate(0, -35)
            signal(c, 'pet', t)
          } else if (a.person.state === 'waiting') {
            c.translate(0, -36)
            signal(c, 'wait', t)
          } else if (a.pose === 'read' && (a.visit || Math.sin(t * 0.85 + a.key) > 0.68)) {
            c.translate(5, -33)
            signal(c, 'chat', t * 0.5)
          }
        },
        -seatedHeight,
      )
    }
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
    if (!anonymous) {
      const pin = frame.landing
      if (pin && pin.level === hero.level && t - pin.time < 0.42) {
        const f = (t - pin.time) / 0.42
        const r = 9 + 13 * (1 - (1 - f) ** 2)
        c.save()
        c.globalAlpha = 1 - f
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI) / 8
          const u = Math.round(pin.x + r * Math.cos(a)),
            v = Math.round(pin.y + (r * Math.sin(a)) / 2)
          p('#8e6032', u, v + 1, 2)
          p('#fff5bd', u, v, 2)
        }
        c.restore()
      }
      layer(hero, () => {
        shadow(c, 10, 4)
        const facing = paper?.watching ?? hero.dir
        drawHuman(
          c,
          profile.player?.look ?? '12100213',
          facing,
          hero.pose,
          hero.stride ?? hero.travel,
          t,
          paper?.watching && !hero.holding ? paper.gesture : 0,
        )
        if (hero.holding) carry(c, hero.holding, facing, t)
        const bob = Math.round(Math.sin(t * 3))
        if (t < 4) stamp(p, ink, -3, -42 + bob, ['...s...', '..sws..', '.swyws.', '..sys..', '...s...'])
      })
      if (hero.path.length) {
        const to = hero.path.find((step) => step.stair) ?? hero.path.at(-1)!
        for (let i = 0; i < 8; i++)
          p(
            '#fff1b5',
            Math.round(to.x + 6 * Math.cos((i * Math.PI) / 4)),
            Math.round(to.y + 3 * Math.sin((i * Math.PI) / 4)),
            2,
          )
      }
    }
    revealPassage(c, plan, anonymous ? undefined : hero, people, paper?.duck)
    layers.sort((a, b) => a.y - b.y)
    for (const layer of layers) layer.draw()
    const room = areaAt(wingAt(plan, camera), camera)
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
        y = promptY(focus, hero)
      c.save()
      c.translate(x, y)
      signal(c, person ? 'chat' : file ? 'file' : pet ? 'pet' : 'glow', t)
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
    // Both staircases share a landing. Blend live scenes by distance across
    // it, so a dropped frame or paused walk cannot separate the two views.
    const blend = landingBlend(hero.path, hero.x - wingAt(plan, hero).x)
    if (blend?.alpha) {
      const adjacent = (this.adjacent ??= new Painter(document.createElement('canvas')))
      if (adjacent.canvas.width !== canvas.width) adjacent.canvas.width = canvas.width
      if (adjacent.canvas.height !== canvas.height) adjacent.canvas.height = canvas.height
      adjacent.render({ ...frame, hero: { ...hero, path: [], level: blend.level }, focus: undefined })
      c.save()
      c.globalAlpha = blend.alpha
      c.drawImage(adjacent.canvas, 0, 0)
      c.restore()
    }
  }
}
