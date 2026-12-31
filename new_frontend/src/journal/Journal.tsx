import { OfficeIndex, SearchPage, findOffices } from "../map/Index"
import { MapIcon } from "../map/MapIcon"
import type { Worker } from "../world/life"
import { sceneAt } from "../world/plan"
import { useEffect, useState } from "react"
import {
  Bookmark,
  BookUser,
  ChevronDown,
  Footprints,
  Map as JournalMap,
  MapPin,
  PenLine,
  Search,
  Stamp,
  X,
} from "lucide-react"
import type { Person } from "../data"
import { areaAt, areas, wingAt, wingOn, type Spot, type Plan, type Wing } from "../world/plan"
import { FloorBookmark } from "./FloorBookmark"
import { sharedRoom } from "../world/commons"
import { inCourt } from "../world/address"
import { CampusMap, type Landmark } from "./Map"
import { Keepsakes } from "./Keepsakes"
import { Portrait } from "../cards/Portrait"
import { Crest } from "./Crest"
import "./journal.css"

export type JournalProps = {
  plan: Plan
  staff: ReadonlyMap<string, Worker>
  position: Spot
  people: Person[]
  name: (p: Person) => string
  look: (p: Person) => string
  stamps: string[]
  sound: boolean
  toggle: () => void
  go: (target: Spot | string) => void
  contact: (id: string) => void
  badge: () => void
  home: () => void
  create: (project: string) => void
  logout: () => void
  close: () => void
}

const tabs = [
  ["map", JournalMap, "地图"],
  ["contacts", BookUser, "通讯录"],
  ["waiting", Bookmark, "待办"],
  ["keepsakes", Stamp, "随身"],
] as const
type Tab = (typeof tabs)[number][0]

function matches(query: string, ...fields: string[]) {
  const text = query.trim().toLowerCase()
  return !text || fields.some((value) => value.toLowerCase().includes(text))
}

function Lookup({ label, value, change }: { label: string; value: string; change: (text: string) => void }) {
  return (
    <label className="jn-lookup">
      <Search size={17} />
      <input
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation()
            if (!event.nativeEvent.isComposing) event.currentTarget.blur()
          }
        }}
      />
      {value && (
        <button className="icon" aria-label="清空" onClick={() => change("")}>
          <X size={16} />
        </button>
      )}
    </label>
  )
}

function Projects({ wings, selected, choose }: { wings: Wing[]; selected: Wing; choose: (wing: Wing) => void }) {
  const [query, search] = useState("")
  const rows = findOffices(wings, query)
  return (
    <>
      <button className="guide-back" onClick={() => choose(selected)}>
        <MapIcon kind="back" />
        返回手帐
      </button>
      <SearchPage value={query} change={search} />
      <div className="jn-scroll guide-shelf" key={query}>
        <OfficeIndex wings={wings} matches={rows} selected={selected} query={query} visit={choose} />
      </div>
    </>
  )
}

const states = { idle: "空闲", busy: "工作中", waiting: "等待确认" }

function Directory({
  waiting,
  selected,
  book,
  roomsById,
}: {
  waiting: boolean
  selected: Wing
  book: JournalProps
  roomsById: Map<string, Landmark>
}) {
  const { plan, people, name, go } = book
  const [local, setLocal] = useState(!waiting)
  const [query, search] = useState("")
  const projects = new Map(plan.wings.map((w) => [w.project.id, w.project.name]))
  const rows = people.filter(
    (p) =>
      (!waiting || p.state === "waiting") &&
      (!local || p.project === selected.project.id) &&
      (!query ||
        matches(query, name(p), p.title, projects.get(p.project) ?? "", p.cwd, p.harness, p.model, p.access)),
  )
  return (
    <section className="jn-page jn-right">
      <div className="jn-heading">
        <h2>
          {waiting ? "等待确认" : "通讯录"} <small>{rows.length}</small>
        </h2>
        <button className="jn-scope" aria-pressed={local} onClick={() => setLocal(!local)}>
          {local && <MapIcon kind="ribbon" />}只看本项目
        </button>
      </div>
      <Lookup label={local ? "搜索姓名或任务" : "搜索姓名、任务或项目"} value={query} change={search} />
      {local && <small className="jn-selected">{selected.project.name}</small>}
      <div className="jn-scroll" key={JSON.stringify([query, local && selected.project.id])}>
        {rows.map((p) => {
          const who = name(p)
          const level = book.staff.get(p.id)?.level ?? plan.seats.get(p.id)?.level
          const room = roomsById.get(p.id) ?? "work"
          const details = [p.harness, p.model, p.effort, p.access].filter(Boolean)
          return (
            <div className="jn-person" key={p.id}>
              <button className="jn-line" onClick={() => book.contact(p.id)}>
                <strong>
                  <Portrait look={book.look(p)} still />
                  <span>{who}</span>
                  <small data-state={p.state}>{states[p.state]}</small>
                </strong>
                {who !== p.title && <span>{p.title}</span>}
                <small>
                  <MapPin size={13} /> {!local && `${projects.get(p.project)} · `}
                  {room !== "court" && level && !sharedRoom(room, level) && `${level} 楼 · `}
                  {room === "court" ? "中央庭院" : areas[room]}
                  {p.intern && " · 实习生"}
                </small>
                {details.length > 0 && <small>{details.join(" · ")}</small>}
              </button>
              <button className="jn-visit" aria-label={`步行去找${who}`} title="步行去找" onClick={() => go(p.id)}>
                <Footprints size={18} />
              </button>
            </div>
          )
        })}
        {!rows.length && <p>{query ? "没有匹配的同事" : waiting ? "暂无需要确认的请求" : "暂无同事"}</p>}
      </div>
    </section>
  )
}

export function Journal(book: JournalProps) {
  const { plan, people, position, close, create, go } = book
  const [, redraw] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => redraw((t) => t + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const roomsById = new Map<string, Landmark>()
  function place(p: Spot): Landmark {
    const room = areaAt(wingAt(sceneAt(plan, p), p), p)
    return room === "garden" && inCourt(plan, p) ? "court" : room
  }
  for (const [id, a] of book.staff) roomsById.set(id, place(a))
  const ground = wingAt(plan, position)
  const here = wingOn(plan, ground.project.id, position.level ?? 1) ?? ground
  const area = place(position)
  // Keep the preview independent of movement and resolve it against each new layout.
  const [preview, select] = useState({ project: here.project.id, level: here.level })
  const [picking, pick] = useState(false)
  const [tab, turn] = useState<Tab>("map")
  const wing = wingOn(plan, preview.project, preview.level) ?? plan.byProject.get(preview.project) ?? here
  const samePlace =
    here === wing ||
    (wing.level === 1 &&
      here.level === 1 &&
      (area === "court" || area === "shop" || (sharedRoom(area, 1) && here.common === wing.common)))
  const view = (w: Wing) => select({ project: w.project.id, level: w.level })
  const pending = people.filter((p) => p.state === "waiting").length
  const team = people.filter((p) => p.project === wing.project.id)
  return (
    <div
      className="jn-book"
      data-tab={tab}
      role="dialog"
      aria-label="随身手帐"
      onClick={(event) => event.stopPropagation()}
    >
      <nav className="jn-tabs" aria-label="手帐页签">
        {tabs.map(([id, Icon, title]) => (
          <button key={id} className={`jn-tab-${id}`} aria-pressed={tab === id} onClick={() => turn(id)}>
            <Icon size={16} />
            {title}
            {id === "waiting" && pending > 0 && <b>{pending}</b>}
          </button>
        ))}
      </nav>
      <button className="icon jn-close" onClick={close} aria-label="合上手帐">
        <X size={21} />
      </button>
      {tab === "keepsakes" ? (
        <Keepsakes {...book} />
      ) : (
        <>
          <section className="jn-page jn-left">
            {picking ? (
              <Projects
                selected={wing}
                wings={plan.wings}
                choose={(w) => {
                  view(w)
                  pick(false)
                }}
              />
            ) : (
              <>
                <button
                  className="jn-title"
                  onClick={() => pick(true)}
                  aria-label={`切换项目，${wing.project.name}`}
                >
                  <Crest badge={wing.badge} />
                  <span>{wing.project.name}</span>
                  <ChevronDown size={20} />
                </button>
                <div className="jn-scroll jn-chart">
                  {wing.total > 1 && (
                    <FloorBookmark
                      key={wing.project.id}
                      wing={wing}
                      staff={team.filter((p) => !p.intern && plan.seats.get(p.id)?.level === wing.level).length}
                      choose={(level) => select({ project: wing.project.id, level })}
                    />
                  )}
                  <CampusMap
                    plan={plan}
                    wing={wing}
                    current={samePlace ? area : undefined}
                    team={team.filter((p) => book.staff.get(p.id)?.level === wing.level)}
                    go={go}
                    roomsById={roomsById}
                  />
                  <div className="jn-actions">
                    {samePlace ? (
                      <span>
                        <MapPin size={16} />
                        {area === "court" ? "中央庭院" : areas[area]}
                      </span>
                    ) : (
                      <button onClick={() => view(here)}>
                        <MapPin size={16} />
                        我的位置
                      </button>
                    )}
                    <button onClick={() => (wing.project.id ? create(wing.project.id) : book.home())}>
                      <PenLine size={17} />
                      {wing.project.id ? "新会话" : "工作台"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
          <Directory
            key={tab === "waiting" ? "pending" : "all"}
            waiting={tab === "waiting"}
            selected={wing}
            book={book}
            roomsById={roomsById}
          />
        </>
      )}
      <div aria-hidden className="jn-binding">
        <i />
        <i />
        <i />
      </div>
    </div>
  )
}
