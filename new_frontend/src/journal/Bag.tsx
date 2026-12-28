import { useLayoutEffect, useRef } from "react"
import "./bag.css"

const colors: Record<string, string> = {
  k: "#3B2E2A", b: "#633529", m: "#90472F", r: "#B9633D",
  c: "#D6804B", t: "#ECA764", s: "#FFD694", w: "#FFF7CF",
  a: "#B87A2E", g: "#E0A94F", y: "#F7DC88", d: "#38543A",
  l: "#87A878", h: "#B7CEA5",
}

// The strap passes behind the letters. The hanging ends sit in front of the gussets.
const strap = [
  "..........kkkkkkkkk",
  "........kkctttttttckk",
  "......kkctrrmmmmmrrtckk",
  ".....kctrmbbkkkkkbbmrrck",
  "....kcrmbkk.......kkbmrck",
  "...kcrbk............kbmrck",
  "...krbk......ddddd...kbmrk",
  "..kcrk...ddddhhhhhddd.kbrck",
  "..krbk...dhlllllllddk.kbmrk",
  "..krbk..kdhllllllldkkkkkmrk",
  "..kmbkkkkkkkkkkkkkwwwskkmbk",
  ".kgyabmmmmmmmmmmmmmmmmmbagyk",
  ".kygkkkkkkkkkkkkkkkkkkkkkgyk",
  ".kak......................kak",
]
const satchel = [
  "....kkkkkkkkkkkkkkkkkkkkkkk",
  "..kkcssssssssttttttttttttcckk",
  ".kcttccccccccccccccccccccccrmk",
  ".ktcccccccccccttcccccccccccrmbk",
  ".kcsrrsrrsrrsrrrrsrrsrrsrrcrbmk",
  "kbtcccccccccccrrcccccccccccrbcrk",
  "kgkcccccccccckbbkcccccccccrmkymk",
  "kakrcctccccckctcrkccccccccrmkark",
  "kmkbrrccccccktccrkccccccrrmbkmrk",
  "kmrkbrsrrcrrkcrrmkrrcrrsrmbkbrmk",
  "kbrmkkmrrrrrkcrrmkrrrrrmbkkbcrmk",
  "kbrmmbkkkkkkgyyyygkkkkkkbbmrcrbk",
  "kbrrrmmmbbbkywggygakbbmmrrrccmbk",
  "kbrcrrrrrrrkygbbggakrrrrrrrccmbk",
  "kbrcrrrrrrrkggygggakrrrrrrrcrmbk",
  "kbrcrrrrrrrrkaaaabkrrrrrrrrcrmbk",
  "kbmcrrrrrrrrkcrrmkrrrrrrrrrcrmbk",
  ".kbmcsrrsrrskmggbksrrsrrsrrmbbk",
  "..kbmrrrrrrrmkbbkmrrrrrrrrmbbk",
  "...kkbmmmmmmmbbbbmmmmmmmmbbkk",
  ".....kkkkkkkkkkkkkkkkkkkkkk",
]
const ribbon = [
  "..kkkk", ".kyyyyk", "kywgggk", ".kgggak", ".kaggak",
  ".kygggk", "kygggak", "kygggak", "kygggak", "kygggak", "kygggak", "kygkgak", "kyk.kak", "kk...kk",
]

function paint(canvas: HTMLCanvasElement, pending: boolean) {
  const ctx = canvas.getContext("2d")!
  ctx.clearRect(0, 0, 36, 36)
  function sprite(x: number, y: number, rows: string[]) {
    rows.forEach((row, j) => [...row].forEach((pixel, i) => {
      if (pixel === ".") return
      ctx.fillStyle = colors[pixel]
      ctx.fillRect(x+i, y+j, 1, 1)
    }))
  }
  sprite(2, 1, strap)
  sprite(1, 12, satchel)
  sprite(5, 13, ["..dd..", ".dhld.dd", "..dldhlld", "...ddddd", "..ww...", ".wyww", "..ww"])
  if (pending) sprite(29, 17, ribbon)
}

export function Bag({ count, open }: { count: number; open: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pending = count > 0
  useLayoutEffect(() => { paint(ref.current!, pending) }, [pending])
  return <button className="icon journal-bag" type="button" onClick={open}
    aria-label={pending ? `随身手帐，${count} 项待办` : "随身手帐"}>
    <canvas aria-hidden ref={ref} width={36} height={36} />
    {pending && <span aria-hidden />}
  </button>
}
