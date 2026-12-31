import { useLayoutEffect, useRef } from "react"
import { crest } from "../art/insignia"
import { pixels } from "../art/gardenPixels"

export function Crest({ seed }: { seed: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!.getContext("2d")!
    c.clearRect(0, 0, 26, 26)
    crest(pixels(c, false), 12, 12, seed)
  }, [seed])
  return <canvas className="jn-crest" width={26} height={26} ref={ref} aria-hidden="true" />
}
