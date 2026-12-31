// One notch changes one physical pixel per sprite pixel. This keeps the
// building outlines and the player's feet on the same grid at fractional DPR.
export function sceneScale(width: number, height: number, dpr: number, preferred?: number) {
  const auto = width < 620 ? (width < 340 ? 1 : 2) : Math.max(1, Math.round(Math.min(width / 492, height / 290)))
  const base = Math.max(1, Math.round(auto * dpr))
  // Keep the visible tile set within the ground cache, and leave room for
  // the player, the camera's follow distance and an overhead marker.
  const min = Math.min(base, Math.ceil(Math.max(1, width / 1920, height / 1200) * dpr))
  const max = Math.max(base, Math.floor(Math.min(width / 168, height / 144) * dpr))
  const pixels = preferred === undefined ? base : Math.round(preferred * dpr)
  return Math.max(min, Math.min(max, pixels)) / dpr
}

// A wheel can report pixels, lines or pages. Trackpads emit small bursts.
export function wheelSteps(step: (direction: number, e: WheelEvent) => void) {
  let total = 0,
    last = 0
  return (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    e.preventDefault()
    if (e.timeStamp - last > 240 || total * e.deltaY < 0) total = 0
    last = e.timeStamp
    // Chromium reports pixel-mode deltas in CSS pixels. One 100-pixel
    // wheel notch can be just 50 on a 2x display.
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 120 : Math.max(1, e.view?.devicePixelRatio ?? 1)
    total += e.deltaY * unit
    if (Math.abs(total) < 72) return
    step(-Math.sign(total), e)
    total = 0
  }
}
