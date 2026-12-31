import { MiniMap, type MiniHandle } from './map/MiniMap'
import { useLayoutEffect, useRef } from 'react'
import type { Profile } from './cards/service'
import { displayName } from './world/identity'
import { describe, nameAnchor } from './world/targets'
import { wheelSteps } from './world/zoom'
import { Play } from './world/play'
import { Painter } from './world/paint'
import type { Point } from './world/geometry'

type Props = { game: Play; profile: Profile; overlay: string; anonymous?: boolean }
export function Stage(props: Props) {
  const mini = useRef<MiniHandle>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    tag = useRef<HTMLSpanElement>(null),
    thumb = useRef<HTMLDivElement>(null)
  const current = useRef(props)
  const resetInput = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    current.current = props
  }, [props])
  useLayoutEffect(() => {
    if (props.overlay) resetInput.current?.()
  }, [props.overlay, props.game])
  const game = props.game
  useLayoutEffect(() => {
    const el = canvas.current!,
      painter = new Painter(el)
    const resize = () => painter.resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    let hover: Point | undefined,
      drag: (Point & { origin: ReturnType<Play['press']> }) | undefined,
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
    resetInput.current = reset
    const wheel = wheelSteps((step) => painter.zoom(step))
    const scroll = (event: WheelEvent) => {
      if (!current.current.overlay && !drag) wheel(event)
    }
    const key = (e: KeyboardEvent) => {
      if (current.current.overlay || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
      leave()
      const k = e.key.toLowerCase()
      if (e.target instanceof HTMLButtonElement && (k === ' ' || k === 'enter')) return
      if (['w', 's', 'a', 'd', 'arrowleft', 'arrowdown', 'arrowright', 'arrowup', 'shift'].includes(k)) {
        if (!e.repeat) game.keys.add(k)
        e.preventDefault()
      }
      if (e.repeat) return
      if (k === 'e' || k === ' ' || k === 'enter') {
        game.interact()
        e.preventDefault()
      }
      if (k === '0') painter.zoom(0)
      if (k === 'g') {
        game.emit({ type: 'atlas' })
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
      el.focus({ preventScroll: true })
      el.setPointerCapture(e.pointerId)
      const origin = game.press(painter.world(e.clientX, e.clientY))
      // Mouse commands replace the route immediately. A finger or pen
      // can still turn a tap into a joystick drag before release.
      if (e.pointerType === 'mouse') return game.point(origin, 'dash')
      drag = { x: e.clientX, y: e.clientY, origin }
      moved = false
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
      if (!moved && !current.current.overlay) game.point(drag.origin)
      drag = undefined
      game.stick = { x: 0, y: 0 }
      thumb.current!.hidden = true
    }
    function loop(now: number) {
      const { overlay, anonymous, profile } = current.current
      const dt = then ? (now - then) * 0.001 : 1 / 60
      raf = requestAnimationFrame(loop)
      if (then && dt < (overlay ? 1 / 31 : 1 / 65)) return
      then = now
      const mobile = el.clientWidth < 760
      if (anonymous) {
        game.life.time += dt
        game.animals = game.garden.visible(game.plan, game.life.time)
        game.camera.x = game.plan.court.x + Math.round(Math.sin(now / 14000) * 24)
        game.camera.y = game.plan.court.y + 18
      } else {
        const offset = { x: 0, y: 0 }
        if (overlay === 'person' || overlay === 'desk' || overlay === 'files') {
          if (mobile) offset.y = el.height * (overlay === 'person' ? 0.29 : 0.36)
          else offset.x = overlay === 'person' ? Math.min(el.width * 0.31, 350 / painter.scale) : el.width * 0.36
        }
        game.tick(dt, !!overlay, offset)
      }
      if (el.ariaLabel !== game.location) el.ariaLabel = game.location
      if (hover && (overlay || game.hero.path.length)) leave()
      const at = hover && painter.world(hover.x, hover.y)
      const pointed = at && game.pick(at)
      if (at) el.style.cursor = pointed || game.paper.water(game.plan, game.hero, at) ? 'pointer' : 'default'
      const f = pointed ?? game.focus
      painter.render({
        hero: game.hero,
        life: game.life,
        profile,
        animals: game.animals,
        paper: anonymous ? undefined : game.paper,
        camera: game.camera,
        landing: game.landing,
        focus: f,
        nearby: !pointed || pointed === game.focus,
        anonymous,
        mobile: matchMedia('(pointer:coarse)').matches,
      })
      mini.current?.paint(painter)
      const label = tag.current!
      label.hidden = !f
      if (f) {
        const action = describe(f, game.life.staff, (who) => displayName(who.person, profile, game.life.staff))
        const host = game.host(f)
        const text = host ? action + ' · ' + host.name : action
        if (label.textContent !== text) label.textContent = text
        const view = { x: painter.left, y: painter.top, w: el.width, h: el.height }
        const sx = el.clientWidth / el.width,
          sy = el.clientHeight / el.height
        const mark = nameAnchor(
          f,
          game.hero,
          painter.people,
          view,
          label.offsetWidth / sx,
          label.offsetHeight / sy,
        )
        label.style.left = (mark.x - view.x) * sx + 'px'
        label.style.top = (mark.y - view.y) * sy + 'px'
      }
    }
    raf = requestAnimationFrame(loop)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', reset)
    el.addEventListener('wheel', scroll, { passive: false })
    el.addEventListener('pointerdown', start)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', reset)
    el.addEventListener('pointerleave', leave)
    return () => {
      resetInput.current = null
      observer.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', reset)
      el.removeEventListener('wheel', scroll)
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
      {!props.overlay && !props.anonymous && <MiniMap ref={mini} game={game} />}
      <span ref={tag} className="nametag" hidden />
      <div ref={thumb} hidden className="stick" />
    </>
  )
}
