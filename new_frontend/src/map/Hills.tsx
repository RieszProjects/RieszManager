import { useLayoutEffect, useRef } from 'react'
import { pixels, stamp, type Plot } from '../art/gardenPixels'
import { noise } from '../art/interiorFloor'

function pine(p: Plot, x: number, y: number, high: number) {
  p('#514d3d', x - 1, y - high, 2, high)
  for (let j = 0; j < high - 3; j++) {
    const w = Math.round(0.36 * ((j % 6) + 2 + j * 0.66))
    p(j % 6 === 5 ? '#264e4c' : '#3d685c', x - w, y - high + j, w * 2 + 1)
    p(j % 6 === 5 ? '#405f51' : '#79926a', x - w, y - high + j, Math.ceil(w * 0.64))
  }
}

function hills(p: Plot, w: number, h: number) {
  const sunX = Math.min(20, Math.round(w * 0.12)),
    sunY = Math.max(11, Math.round(h * 0.14))
  p('#efd6a9', 0, 0, w, h)
  p('#f5dfb4', 0, Math.round(h * 0.2), w, h)
  for (let i = -8; i <= 8; i++) {
    const r = Math.round(Math.sqrt(70 - i * i))
    p(i === 2 ? '#ffd4a4' : '#d8875f', sunX - r, sunY + i, r * 2 + 1)
  }
  for (let j = 0; j < 3; j++) {
    const y = Math.round(h * (0.19 + j * 0.12))
    for (let x = 0; x < w; x++) {
      const v =
        y +
        Math.round(
          h * (0.047 * Math.sin(0.065 * x + j * 3) + 0.016 * Math.sin(0.15 * x - j)) -
            0.012 * h * Math.cos(0.38 * x + j) -
            noise(x, j) * 3,
        )
      p(['#c3c4a4', '#8ea99b', '#658b80'][j], x, v, 1, h - v)
      p('#ffedbd52', x, v, 1, 2)
    }
    for (let v = 0; v < 7; v++) p('#fff2c536', 0, y + 10 + 2 * v, w, 1)
  }
  const shore = Math.floor(0.56 * h)
  p('#8db2a1', 0, shore, w, h - shore)
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(noise(5, i) * w),
      y = Math.floor(noise(4, i) * (h - shore)) + shore
    p(i % 3 ? '#bdc7a1' : '#e6d28f', x, y, Math.floor(noise(1, i) * 11) + 2)
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < w; i++) {
      const x = sign < 0 ? w - i - 1 : i
      const near = Math.sin(i * 0.042) * 5 + Math.cos(i * 0.18) * 2
      const rise = Math.max(0.09, 0.36 - i * 0.007)
      const y = Math.floor(h * (1 - rise) + near)
      p('#264e4c', x, y, 1, h - y)
      p('#547862', x, y, 1, 5)
      p('#99a976', x, y)
      if (i % 7 === 0) pine(p, x, y + 4, Math.round(6 + noise(i, sign) * 14))
    }
  }
  for (let i = 0; i < 4; i++) {
    stamp(p, { a: '#795d49' }, w - 18 - i * 9, sunY + Math.round(5 * Math.sin(i * 2)), [
      'a.....a',
      '.aa.aa.',
      '...a...',
    ])
  }
}

// The scene beyond the garden wall stays in place while the sheet is panned.
export function Hills() {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const watch = new ResizeObserver(() => {
      const w = Math.ceil(canvas.clientWidth / 2),
        h = Math.ceil(canvas.clientHeight / 2)
      if (!w || !h) return
      canvas.width = w
      canvas.height = h
      hills(pixels(canvas.getContext('2d')!, false), w, h)
    })
    watch.observe(canvas)
    return () => watch.disconnect()
  }, [])
  return <canvas className="atlas-hills" aria-hidden ref={ref} />
}
