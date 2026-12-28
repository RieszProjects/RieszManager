import { useState } from "react"
import { Bookmark, BookUser, Check, ChevronDown, ChevronLeft, Footprints, Map as MapIcon, MapPin, PenLine, Search, Stamp, X } from "lucide-react"
import type { Person } from "../data"
import type { Point } from "../world/geometry"
import { areaAt, areas, wingAt, type Plan, type Wing } from "../world/plan"
import { CampusMap, place } from "./Map"
import { Keepsakes } from "./Keepsakes"
import "./journal.css"

export type JournalProps = {
  plan: Plan
  position: Point
  people: Person[]
  name: (p: Person) => string
  stamps: string[]
  sound: boolean
  toggle: () => void
  go: (target: Point | string) => void
  contact: (id: string) => void
  badge: () => void
  home: () => void
  create: (project: string) => void
  logout: () => void
  close: () => void
}

const tabs = [
  ["map", MapIcon, "地图"], ["contacts", BookUser, "通讯录"],
  ["waiting", Bookmark, "待办"], ["keepsakes", Stamp, "随身"],
] as const
type Tab = typeof tabs[number][0]

function matches(query: string, ...fields: string[]) {
  const text = query.trim().toLowerCase()
  return !text || fields.some(value => value.toLowerCase().includes(text))
}

function Lookup({ label, value, change }: { label: string; value: string; change: (text: string) => void }) {
  return <label className="jn-lookup">
    <Search size={17}/>
    <input aria-label={label} placeholder={label} value={value}
      onChange={event => change(event.target.value)}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation()
          if (!event.nativeEvent.isComposing) event.currentTarget.blur()
        }
      }}/>
    {value && <button className="icon" aria-label="清空" onClick={() => change("")}><X size={16}/></button>}
  </label>
}

function Projects({ wings, selected, choose }: {
  wings: Wing[]; selected: Wing; choose: (wing: Wing) => void
}) {
  const [query, search] = useState("")
  const rows = wings.filter(({project}) => matches(query, project.name, project.path))
  return <>
    <button className="jn-title" onClick={() => choose(selected)}><ChevronLeft/>切换项目</button>
    <Lookup label="搜索项目或路径" value={query} change={search}/>
    <div className="jn-scroll" key={query}>
      {rows.map(wing => <button key={wing.project.id} className="jn-line" onClick={() => choose(wing)}>
        <strong>{wing.project.name}{wing === selected && <Check size={16}/>}</strong>
        <small>{wing.project.path}</small>
      </button>)}
      {!rows.length && <p>没有匹配的项目</p>}
    </div>
  </>
}

const states = { idle: "空闲", busy: "工作中", waiting: "等待确认" }

function Directory({ waiting, selected, book }: { waiting: boolean; selected: Wing; book: JournalProps }) {
  const { plan, people, name, go } = book
  const [local, setLocal] = useState(!waiting)
  const [query, search] = useState("")
  const projects = new Map(plan.wings.map(w => [w.project.id, w.project.name]))
  const rows = people.filter(p =>
    (!waiting || p.state === "waiting") && (!local || p.project === selected.project.id) &&
    (!query || matches(query, name(p), p.title, projects.get(p.project) ?? "", p.cwd, p.harness, p.model, p.access)))
  return <section className="jn-page jn-right">
    <div className="jn-heading">
      <h2>{waiting ? "等待确认" : "通讯录"} <small>{rows.length}</small></h2>
      <button className="jn-scope" aria-pressed={local} onClick={() => setLocal(!local)}>
        {local && <Check size={15}/>}只看本项目
      </button>
    </div>
    <Lookup label={local ? "搜索姓名或任务" : "搜索姓名、任务或项目"} value={query} change={search}/>
    {local && <small className="jn-selected">{selected.project.name}</small>}
    <div className="jn-scroll" key={JSON.stringify([query, local && selected.project.id])}>
      {rows.map(p => {
        const who = name(p)
        const details = [p.harness, p.model, p.effort, p.access].filter(Boolean)
        return <div className="jn-person" key={p.id}>
          <button className="jn-line" onClick={() => book.contact(p.id)}>
            <strong><span>{who}</span><small data-state={p.state}>{states[p.state]}</small></strong>
            {who !== p.title && <span>{p.title}</span>}
            <small><MapPin size={13}/> {!local && `${projects.get(p.project)} · `}{areas[place(p)]}{p.intern && " · 实习生"}</small>
            {details.length > 0 && <small>{details.join(" · ")}</small>}
          </button>
          <button className="jn-visit" aria-label={`步行去找${who}`} title="步行去找" onClick={() => go(p.id)}>
            <Footprints size={18} />
          </button>
        </div>
      })}
      {!rows.length && <p>{query ? "没有匹配的同事" : waiting ? "暂无需要确认的请求" : "暂无同事"}</p>}
    </div>
  </section>
}

export function Journal(book: JournalProps) {
  const { plan, people, position, close, create, go } = book
  const here = wingAt(plan, position.x)
  const area = areaAt(here, position)
  const [project, select] = useState(here.project.id)
  const [picking, pick] = useState(false)
  const [tab, turn] = useState<Tab>("map")
  const wing = plan.wings.find(w => w.project.id === project) ?? here
  const pending = people.filter(p => p.state === "waiting").length
  const team = people.filter(p => p.project === wing.project.id)
  return <div className="jn-book" data-tab={tab} role="dialog" aria-label="随身手帐" onClick={event => event.stopPropagation()}>
    <nav className="jn-tabs" aria-label="手帐页签">
      {tabs.map(([id, Icon, title]) => <button key={id} className={`jn-tab-${id}`}
        aria-pressed={tab === id} onClick={() => turn(id)}>
        <Icon size={16}/>{title}{id === "waiting" && pending > 0 && <b>{pending}</b>}
      </button>)}
    </nav>
    <button className="icon jn-close" onClick={close} aria-label="合上手帐"><X size={21}/></button>
    {tab === "keepsakes" ? <Keepsakes {...book}/> : <>
      <section className="jn-page jn-left">
        {picking ? <Projects selected={wing} wings={plan.wings}
          choose={w => { select(w.project.id); pick(false) }}/> : <>
          <button className="jn-title" onClick={() => pick(true)} aria-label={`切换项目，${wing.project.name}`}>
            <span>{wing.project.name}</span><ChevronDown size={20}/>
          </button>
          <div className="jn-scroll jn-chart">
            <CampusMap wing={wing} current={here === wing ? area : undefined} team={team} go={go}/>
            <div className="jn-actions">
              {here === wing ? <span><MapPin size={16}/>{areas[area]}</span>
                : <button onClick={() => select(here.project.id)}><MapPin size={16}/>我的位置</button>}
              <button onClick={() => create(wing.project.id)}><PenLine size={17}/>新会话</button>
            </div>
          </div>
        </>}
      </section>
      <Directory key={tab === "waiting" ? "pending" : "all"} waiting={tab === "waiting"} selected={wing} book={book}/>
    </>}
    <div aria-hidden className="jn-binding"><i/><i/><i/></div>
  </div>
}
