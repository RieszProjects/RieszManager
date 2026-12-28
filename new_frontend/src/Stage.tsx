import { useLayoutEffect, useRef } from 'react'
import type { Profile } from './cards/service'
import { identity } from './world/life'
import { describe } from './world/targets'
import { Play } from './world/play'
import { Painter } from './world/paint'
import type { Point } from './world/geometry'

type Props = { game: Play; profile: Profile; overlay: string; anonymous?: boolean }
export function Stage(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    tag = useRef<HTMLSpanElement>(null),
    thumb = useRef<HTMLDivElement>(null)
  const current = useRef(props)
  useLayoutEffect(() => {
    current.current = props
    if (props.overlay) props.game.reset()
  }, [props])
  const game = props.game
  useLayoutEffect(() => {
    const el = canvas.current!,
      painter = new Painter(el)
    const resize = () => painter.resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    let hover: Point | undefined,
      drag: Point | undefined,
      moved = false,
      raf = 0,
      then = 0
    const leave = () => {
      hover = undefined
      el.style.cursor = ''
    }
    const reset = () => {
      leave()
      game.reset()
      then = 0
      drag = undefined
      thumb.current!.hidden = true
    }
    const key = (e: KeyboardEvent) => {
      if (current.current.overlay || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
      leave()
      const k = e.key.toLowerCase()
      if (['w', 's', 'a', 'd', 'arrowleft', 'arrowdown', 'arrowright', 'arrowup', 'shift'].includes(k)) {
        game.keys.add(k)
        e.preventDefault()
      }
      if (e.repeat) return
      if (k === 'e' || k === ' ' || k === 'enter') {
        game.interact()
        e.preventDefault()
      }
      if (k === 'm' || k === 'tab' || k === 'escape') {
        game.emit({ type: 'journal' })
        e.preventDefault()
      }
    }
    const up = (e: KeyboardEvent) => {
      game.keys.delete(e.key.toLowerCase())
    }
    const start = (e: PointerEvent) => {
      if (current.current.overlay || !e.isPrimary || e.button !== 0) return
      leave()
      drag = { x: e.clientX, y: e.clientY }
      moved = false
      el.setPointerCapture(e.pointerId)
      el.focus({ preventScroll: true })
    }
    const move = (e: PointerEvent) => {
      if (!drag || !e.isPrimary) {
        if (e.pointerType === 'mouse' && !current.current.overlay) hover = { x: e.clientX, y: e.clientY }
        return
      }
      const x = e.clientX - drag.x,
        y = e.clientY - drag.y,
        r = Math.hypot(x, y)
      if (r < 8 && !moved) return
      moved = true
      const div = thumb.current!
      div.hidden = false
      div.style.left = drag.x + 'px'
      div.style.top = drag.y + 'px'
      const factor = Math.max(36, r)
      game.stick = { x: x / factor, y: y / factor }
      div.style.setProperty('--dx', game.stick.x * 34 + 'px')
      div.style.setProperty('--dy', game.stick.y * 34 + 'px')
    }
    const end = (e: PointerEvent) => {
      if (!drag || !e.isPrimary) return
      if (!moved) game.point(painter.world(e.clientX, e.clientY))
      drag = undefined
      game.stick = { x: 0, y: 0 }
      thumb.current!.hidden = true
    }
    function loop(now: number) {
      const { overlay, anonymous, profile } = current.current
      // Advance a planned route in small simulation steps when the renderer drops frames.
      // Never replay held keys or background-tab time against the new location.
      const maxDelta = game.hero.path.length && !overlay ? 1.5 : 0.16
      const dt = then ? Math.min(maxDelta, (now - then) * 0.001) : 1 / 60
      raf = requestAnimationFrame(loop)
      if (dt < (overlay ? 1 / 31 : 1 / 65)) return
      then = now
      const mobile = el.clientWidth < 760
      if (anonymous) {
        game.life.time += dt
        game.animals = game.garden.visible(game.plan, game.life.time, game.camera)
        game.camera.x = Math.round(Math.sin(now / 14000) * 24)
        game.camera.y = game.plan.wings[0].bottom + 82
      } else {
        const offset = { x: 0, y: 0 }
        if (overlay === 'person' || overlay === 'desk' || overlay === 'files') {
          if (mobile) offset.y = el.height * (overlay === 'person' ? 0.29 : 0.36)
          else offset.x = overlay === 'person' ? 200 / painter.scale : el.width * 0.36
        }
        const steps = Math.ceil(dt * 30)
        for (let i = 0; i < steps; i++) game.tick(dt / steps, !!overlay, offset)
      }
      if (el.ariaLabel !== game.location) el.ariaLabel = game.location
      if (hover && (overlay || game.hero.path.length)) leave()
      const pointed = hover && game.pick(painter.world(hover.x, hover.y))
      if (hover) el.style.cursor = pointed ? 'pointer' : 'default'
      const f = pointed ?? game.focus
      painter.render({
        hero: game.hero,
        life: game.life,
        profile,
        animals: game.animals,
        camera: game.camera,
        focus: f,
        nearby: !pointed || pointed === game.focus,
        anonymous,
        mobile: matchMedia('(pointer:coarse)').matches,
      })
      const label = tag.current!
      label.hidden = !f
      if (f) {
        const text = describe(f, game.life.staff, (who) => identity(who.person, profile).name)
        if (label.textContent !== text) label.textContent = text
        const lift = 'person' in f ? 48 + f.seated * 8 : 'moving' in f ? 32 : f.kind === 'bookcase' ? 60 : 46
        label.style.left =
          Math.max(84, Math.min(el.clientWidth - 84, (f.x - painter.left) * painter.scale)) + 'px'
        label.style.top = Math.max(34, (f.y - painter.top - lift) * painter.scale) + 'px'
      }
    }
    raf = requestAnimationFrame(loop)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    el.addEventListener('pointerdown', start)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', reset)
    el.addEventListener('pointerleave', leave)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
      el.removeEventListener('pointerdown', start)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', reset)
      el.removeEventListener('pointerleave', leave)
    }
  }, [game])
  return (
    <>
      <canvas ref={canvas} tabIndex={-1} className="world" aria-label="事务所" />
      <span ref={tag} className="nametag" hidden />
      <div ref={thumb} hidden className="stick" />
    </>
  )
}
