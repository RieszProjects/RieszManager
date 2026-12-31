import { useLayoutEffect, useRef } from "react"
import { crest } from "../art/insignia"
import { pixels } from "../art/gardenPixels"

export function Crest({ badge }: { badge: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!.getContext("2d")!
    c.clearRect(0, 0, 26, 26)
    crest(pixels(c, false), 10, 10, badge)
  }, [badge])
  return <canvas className="jn-crest" width={21} height={21} ref={ref} aria-hidden="true" />
}
