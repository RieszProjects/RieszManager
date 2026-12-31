import { sharedRoom } from '../world/commons'
import { useImperativeHandle, useRef, type Ref } from 'react'
import type { Play } from '../world/play'
import type { Painter } from '../world/paint'
import { areaAt, wingAt } from '../world/plan'
import { drawChart } from './chart'
import './mini.css'

const width = 112,
  height = 72

// Keep an overscan margin. Most frames only move the marker or copy a small
// crop, even when the player is walking through a large campus.
function pen(game: Play, el: HTMLCanvasElement, label: HTMLSpanElement) {
  const buffer = document.createElement('canvas')
  buffer.width = width * 2
  buffer.height = height * 2
  const ctx = el.getContext('2d')!
  let last: Play['scene'] | undefined
  let left = 0,
    top = 0,
    prev = ''
  return (view: Painter) => {
    const { hero, scene } = game
    // Upper levels have no neighbours or streets to show.
    const scale = scene.level === 1 ? 1 / 11 : 1 / 6
    const x = Math.round(hero.x * scale),
      y = Math.round(hero.y * scale)
    const dest = hero.path.at(-1)
    const key = [
      x,
      y,
      hero.dir,
      view.left,
      view.top,
      view.canvas.width,
      view.canvas.height,
      dest?.x,
      dest?.y,
    ].join()
    if (last === scene && prev === key) return
    prev = key
    if (
      last !== scene ||
      Math.abs(x - left - width) > width / 2 - 4 ||
      Math.abs(y - top - height) > height / 2 - 4
    ) {
      left = x - width
      top = y - height
      drawChart(buffer, scene, { x: left / scale, y: top / scale }, scale)
      last = scene
    }
    const u = width / 2 - x,
      v = height / 2 - y
    ctx.drawImage(buffer, left + u, top + v)
    ctx.lineWidth = 1
    ctx.strokeStyle = '#335244ad'
    ctx.setLineDash([2, 2])
    ctx.strokeRect(
      Math.round(view.left * scale) + u + 0.5,
      Math.round(view.top * scale) + v + 0.5,
      Math.round(view.canvas.width * scale),
      Math.round(view.canvas.height * scale),
    )
    if (dest) {
      ctx.beginPath()
      ctx.moveTo(width / 2, height / 2)
      for (const step of hero.path) {
        ctx.lineTo(step.x * scale + u, step.y * scale + v)
        if (step.stair) break
      }
      ctx.strokeStyle = '#9e3f24'
      ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.rotate(({ up: 0, down: 2, left: -1, right: 1 }[hero.dir] * Math.PI) / 2)
    ctx.beginPath()
    ctx.moveTo(0, -6)
    ctx.lineTo(4, 4)
    ctx.lineTo(0, 2)
    ctx.lineTo(-4, 4)
    ctx.closePath()
    ctx.strokeStyle = '#633624'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.strokeStyle = '#fffcdb'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#da4932'
    ctx.fill()
    ctx.restore()
    const wing = wingAt(scene, hero)
    const area = areaAt(wing, hero)
    const shared = area === 'garden' || sharedRoom(area, hero.level)
    const text = shared ? game.location : wing.project.name
    const floor = !shared && wing.total > 1 ? hero.level + 'F' : ''
    if (label.dataset.floor !== floor) label.dataset.floor = floor
    const name = label.firstElementChild!
    if (name.textContent !== text) name.textContent = text
  }
}

export type MiniHandle = { paint: (view: Painter) => void }
export function MiniMap({ game, ref }: { game: Play; ref: Ref<MiniHandle> }) {
  const sheet = useRef<HTMLCanvasElement>(null)
  const ribbon = useRef<HTMLSpanElement>(null)
  useImperativeHandle(ref, () => ({ paint: pen(game, sheet.current!, ribbon.current!) }), [game])
  return (
    <button
      className="mini"
      title="园区总图（G）"
      aria-label="展开园区总图"
      aria-keyshortcuts="G"
      onClick={() => game.emit({ type: 'atlas' })}
    >
      <canvas ref={sheet} width={width} height={height} aria-hidden />
      <span ref={ribbon} aria-hidden>
        <b />
      </span>
    </button>
  )
}
