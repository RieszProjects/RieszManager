import { useLayoutEffect, useRef } from "react"
import { noise } from "../art/interiorFloor"
import { pixels, type Plot } from "../art/gardenPixels"
import { house, estate } from "../map/houses"
import { tree, basin, shopfront } from "../map/symbols"
import type { Wing } from "../world/plan"

// A tiny print of the registered roof, used on the thumb index.
export function Postage({ wing }: { wing: Wing }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!.getContext("2d")!
    c.clearRect(0, 0, 76, 56)
    const p = pixels(c, false)
    estate(p, { ...wing, west: Math.max(-319, wing.west), east: Math.max(-319, wing.east) }, 38, 49, 0.12)
    tree(p, 8, 50, wing.seed % 3)
  }, [wing])
  return <canvas width={76} height={56} aria-hidden ref={ref} className="guide-estate" />
}

function lane(p: Plot, x: number, y: number, width: number, height: number) {
  p("#a08854", x - 1, y - 1, width + 2, height + 2)
  p("#f9edc3", x, y, width, height)
  p("#efdaa4", x + 1, y + 1, width - 2, height - 2)
  for (let i = 0; i < width; i += 6)
    for (let j = 0; j < height; j += 6) p("#fff0bf", x + i, y + j, Math.min(5, width - i), Math.min(5, height - j))
}

function garden(p: Plot, west: number, east: number) {
  lane(p, west - 4, 94, 8, 103)
  lane(p, east - 4, 96, 8, 114)
  lane(p, 116, 92, 8, 95)
  lane(p, 35, 200, 170, 7)
  for (let j = -22; j <= 23; j++) {
    const w = Math.floor(Math.sqrt(550 - j * j) * 1.37)
    p("#5b8164", east - w - 2, 194 + j, 2 * w + 5)
    p("#85c3b1", east - w, 194 + j, 2 * w + 1)
    if (j % 5 === 0) p("#cbeac2", east - w + 7, 194 + j, 7)
  }
  lane(p, east - 4, 168, 8, 51)
  for (const u of [east - 6, east + 4]) {
    p("#8d3e25", u, 170, 3, 47)
    for (let j = 0; j < 6; j++) p("#fed478", u, 171 + 9 * j, 3, 2)
  }
  for (const [x, y, i] of [
    [81, 135, 1],
    [88, 139, 0],
    [149, 123, 0],
    [143, 131, 2],
    [144, 182, 1],
    [154, 185, 0],
    [96, 173, 2],
    [103, 177, 0],
    [east - 21, 188, 1],
    [east + 16, 195, 2],
    [east - 12, 201, 0],
  ])
    tree(p, x, y, i)
  house(p, west - 27, 107, 54, 34, 3)
  house(p, west - 32, 171, 64, 36, 0)
  house(p, east - 26, 110, 52, 32, 6)
  p("#8c5041", east + 8, 101, 6, 15)
  p("#ffe0a5", east + 7, 102, 8, 3)
  basin(p, 120, 134)
  house(p, 94, 172, 52, 35, 2)
  shopfront(p, 120, 193)
}

// The ground-floor drawing is a folded route diagram. The two shared
// pavilions appear on their actual sides of the courtyard.
export function RoomSketch({ wing }: { wing: Wing }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const height = wing.level === 1 ? 238 : 116
  useLayoutEffect(() => {
    const c = ref.current!.getContext("2d")!
    const p = pixels(c, false)
    p("#bfca86", 0, 0, 240, height)
    for (let i = 0; i < 420; i++) {
      const x = Math.floor(noise(i, 0) * 238),
        y = Math.floor(noise(1, i) * height)
      p(i % 2 ? "#cdda90" : "#a1bc73", x, y, 3)
      if (i % 9 === 0) p(i % 3 ? "#f6bfb5" : "#fff3ba", x + 1, y - 1, 2, 2)
    }
    for (let j = 8; j < height; j += 10) for (const d of [5, 234]) tree(p, d, j, j % 3)
    for (let i = 3; i <= 239; i += 12) for (const y of [7, height - 2]) tree(p, i, y, (i + Math.floor(i / 12)) % 3)
    for (const [x, y] of [
      [16, 28],
      [80, 43],
      [167, 28],
      [225, 33],
      [68, 28],
      [216, 22],
    ])
      tree(p, x, y, (x + y) % 3)
    lane(p, 0, 78, 240, 14)
    for (const x of [42, 120, 198]) lane(p, x - 5, 51, 10, 35)
    for (const sign of [-1, 1]) {
      const x = 120 + 78 * sign
      const dy = Math.min(15, Math.round((sign < 0 ? wing.west : wing.east) / 24) + 16)
      house(p, x - 28, 22 + dy, 56, 35 - dy, sign > 0 ? wing.theme : wing.level > 1 ? 6 : 3)
      tree(p, x + 23, 67, 1)
      tree(p, x - 25, 62, 2)
    }
    house(p, 80, 20, 80, 37, wing.theme, true)
    if (wing.level === 1) {
      const left = wing.common.lobby.x < wing.common.tea.x
      garden(p, left ? 42 : 198, left ? 198 : 42)
    }
  }, [wing, height])
  return <canvas width={240} height={height} className="jn-plan" aria-hidden ref={ref} />
}
