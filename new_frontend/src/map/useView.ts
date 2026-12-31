import { wheelSteps } from '../world/zoom'
import { useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { distance, type Point } from '../world/geometry'
import type { Plan } from '../world/plan'
import { cityBounds } from './chart'

type Focus = { world: Point; screen: Point }

// Keep the same world point under the fingers through a resize of the sheet.
// The DOM scroll position alone loses the centred margins at low zoom.
export function useView(plan: Plan) {
  const ref = useRef<HTMLDivElement>(null)
  const bounds = cityBounds(plan)
  const [fit, setFit] = useState(0)
  const [zoom, setZoom] = useState(1)
  const focus = useRef<Focus | null>(null)
  const scale = fit * zoom
  const limit = Math.max(1, 0.56 / (fit || 1))
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => Math.min(el.clientWidth / bounds.w, el.clientHeight / bounds.h, 0.48)
    function apply(ratio: number) {
      setFit(ratio)
      if (ratio) setZoom((z) => Math.min(z, 0.56 / ratio))
    }
    let last = measure()
    apply(last)
    const observer = new ResizeObserver(() => {
      const next = measure()
      if (next === last) return
      last = next
      // Commit the paper and its hit targets in the same paint as the
      // viewport change, including rotation and the on-screen keyboard.
      flushSync(() => apply(next))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [bounds.w, bounds.h])
  function toWorld(screen: Point) {
    const view = ref.current!,
      map = view.firstElementChild!.getBoundingClientRect(),
      box = view.getBoundingClientRect()
    return {
      x: bounds.x + (box.left + view.clientLeft + screen.x - map.left) / scale,
      y: bounds.y + (box.top + view.clientTop + screen.y - map.top) / scale,
    }
  }
  function centre({ world, screen }: Focus) {
    ref.current!.scrollTo((world.x - bounds.x) * scale - screen.x, (world.y - bounds.y) * scale - screen.y)
  }
  function change(factor: number, point?: Point, screen?: Point) {
    if (!scale) return
    const view = ref.current!
    const anchor = screen ?? { x: view.clientWidth / 2, y: view.clientHeight / 2 }
    const target = { world: point ?? toWorld(anchor), screen: anchor }
    const next = Math.min(limit, Math.max(1, factor))
    if (next === zoom) return centre(target)
    focus.current = target
    setZoom(next)
  }
  useLayoutEffect(() => {
    if (focus.current) centre(focus.current)
    focus.current = null
  }, [scale])

  const pointers = useRef(new Map<number, Point>()).current
  const pan = useRef<{ origin: Point; left: number; top: number }>(null)
  const pinch = useRef<{ world: Point; distance: number; zoom: number }>(null)
  const dragged = useRef(false)
  const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
  function midpoint(a: Point, b: Point) {
    const view = ref.current!,
      rect = view.getBoundingClientRect()
    return { x: (a.x + b.x) / 2 - rect.left - view.clientLeft, y: (a.y + b.y) / 2 - rect.top - view.clientTop }
  }
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !scale) return
    const view = e.currentTarget
    pointers.set(e.pointerId, point(e))
    if (pointers.size === 1) {
      dragged.current = false
      pan.current = { origin: point(e), left: view.scrollLeft, top: view.scrollTop }
    } else if (pointers.size === 2) {
      const [a, b] = pointers.values()
      dragged.current = true
      pinch.current = { world: toWorld(midpoint(a, b)), distance: Math.max(1, distance(a, b)), zoom }
      for (const id of pointers.keys()) view.setPointerCapture(id)
    }
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!pointers.has(e.pointerId)) return
    pointers.set(e.pointerId, point(e))
    const view = e.currentTarget
    if (pinch.current) {
      if (pointers.size !== 2) return
      const [a, b] = pointers.values()
      const start = pinch.current
      change((start.zoom * distance(a, b)) / start.distance, start.world, midpoint(a, b))
    } else if (pan.current) {
      const { origin, left, top } = pan.current
      if (!dragged.current && distance(point(e), origin) < 6) return
      dragged.current = true
      view.setPointerCapture(e.pointerId)
      view.scrollTo(left - (e.clientX - origin.x), top - (e.clientY - origin.y))
    }
  }
  function end(e: PointerEvent) {
    pointers.delete(e.pointerId)
    if (!pointers.size) {
      pan.current = null
      pinch.current = null
    }
  }
  function onClickCapture(e: MouseEvent) {
    if (dragged.current && e.detail) e.stopPropagation()
  }
  const gestures = {
    onPointerDown,
    onPointerMove,
    onPointerUp: end,
    onPointerCancel: end,
    onPointerLeave: end,
    onClickCapture,
  }
  // Native wheel events may arrive several times before React paints.
  // Keep the trackpad accumulator mounted and apply each notch in order.
  const wheelZoom = useEffectEvent((step: number, e: WheelEvent) => {
    if (!scale) return
    const point = { x: e.clientX, y: e.clientY }
    const screen = midpoint(point, point)
    focus.current = { screen, world: toWorld(screen) }
    setZoom((z) => Math.max(1, Math.min(limit, z * 1.35 ** step)))
  })
  useLayoutEffect(() => {
    const el = ref.current!
    const wheel = wheelSteps(wheelZoom)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  return { ref, gestures, scale, bounds, zoom, limit, change }
}
