import { useLayoutEffect, useRef } from "react"
import { ChevronRight, IdCard, LogOut, Music2, PanelsTopLeft } from "lucide-react"
import { drawFurniture } from "../art/furniture"
import { drawGarden } from "../art/garden"
import { drawSocial } from "../art/social"
import type { JournalProps } from "./Journal"
import "./keepsakes.css"

const seals = [
  ["cat", "橘猫", 24, 14], ["rabbit", "白兔", 22, 20], ["fountain", "喷泉", 66, 58],
  ["coffee", "手冲咖啡", 38, 32], ["bird", "麻雀", 16, 10], ["printer", "打印机", 34, 28],
  ["market", "猫店长", 88, 68],
] as const

function Seal({ entry, collected }: { entry: typeof seals[number]; collected: boolean }) {
  const [kind, label, size, height] = entry
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext("2d")!
    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.translate(size / 2, (size + height) / 2)
    if (kind === "printer" || kind === "coffee") drawFurniture(ctx, kind, 1, 0, false)
    else if (kind === "market") drawSocial(ctx, kind, 1, 0, true)
    else drawGarden(ctx, kind, 1, 0, false)
    ctx.restore()
  }, [kind, size, height])
  return <li data-collected={collected}>
    <span><canvas aria-hidden ref={ref} width={size} height={size}/></span>
    <small aria-label={`${label}，${collected ? "已收集" : "未收集"}`}>{label}</small>
  </li>
}

export function Keepsakes({ stamps, home, badge, sound, toggle, logout }: JournalProps) {
  const collected = seals.filter(([id]) => stamps.includes(id))
  return <div className="jn-keepsakes">
    <section className="jn-page jn-left">
      <h2>探索印章 <small>{collected.length} / {seals.length}</small></h2>
      <ul className="jn-seals">
        {seals.map(entry => <Seal key={entry[0]} entry={entry} collected={stamps.includes(entry[0])}/>)}
      </ul>
    </section>
    <section className="jn-page jn-right">
      <h2>随身物品</h2>
      <div className="jn-scroll">
        <button className="jn-item" onClick={badge}><IdCard/>我的工牌<ChevronRight/></button>
        <button className="jn-item" onClick={home}><PanelsTopLeft/>管理员工作台<ChevronRight/></button>
        <button className="jn-item" role="switch" aria-checked={sound} onClick={toggle}>
          <Music2/>音效<i/>
        </button>
        <dl className="jn-keys">
          <dt>移动</dt><dd>方向键 / WASD，Shift 加速</dd>
          <dt>视野</dt><dd>滚轮缩放，0 复原</dd>
          <dt>互动</dt><dd>E / 空格</dd>
          <dt>手帐</dt><dd>M / Tab</dd>
          <dt>园区总图</dt><dd>G</dd>
          <dt>触屏</dt><dd>拖动行走，轻点互动</dd>
        </dl>
        <button className="jn-item jn-exit" onClick={logout}><LogOut/>退出登录</button>
      </div>
    </section>
  </div>
}
