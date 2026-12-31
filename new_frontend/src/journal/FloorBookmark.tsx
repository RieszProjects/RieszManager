import { useRef, useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight, UsersRound } from "lucide-react"
import type { Wing } from "../world/plan"
import { capacity } from "../world/levels"
import "./floors.css"

export function FloorBookmark({ wing, staff, choose }: { wing: Wing; staff: number; choose: (level: number) => void }) {
  const { level, total } = wing
  const [open, expand] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  function turn(next: number) {
    choose(next)
    if (open) {
      expand(false)
      trigger.current?.focus()
    }
  }
  return (
    <div
      className="jn-floors"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation()
          expand(false)
          trigger.current?.focus()
        }
      }}
    >
      <div className="jn-bookmark">
        <button aria-label="预览较低一层" disabled={level === 1} onClick={() => turn(level - 1)}>
          <ChevronLeft size={18} />
        </button>
        <button
          ref={trigger}
          aria-expanded={open}
          onClick={() => expand(!open)}
          aria-label={`选择楼层，${level} 楼，共 ${total} 层，正式员工 ${staff}/${capacity}`}
        >
          <b>{level} 楼</b>
          <ChevronDown size={15} />
          <small>
            <UsersRound size={14} />
            {staff}/{capacity}
          </small>
        </button>
        <button aria-label="预览较高一层" disabled={level === total} onClick={() => turn(level + 1)}>
          <ChevronRight size={18} />
        </button>
      </div>
      {open && (
        <div className="jn-floor-list jn-scroll">
          {Array.from({ length: total }, (_, i) => (
            <button key={i} aria-pressed={level === i + 1} autoFocus={level === i + 1} onClick={() => turn(i + 1)}>
              {i + 1} 楼
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
