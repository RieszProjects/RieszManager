import type { ReactNode } from "react"
import type { Spot, Wing } from "../world/plan"

export function Destination({
  kind,
  label,
  current,
  visit,
  children,
}: {
  kind: string
  label: string
  current?: boolean
  visit: () => void
  children: ReactNode
}) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-current={current ? "location" : undefined}
      className={`jn-room jn-${kind}`}
      onClick={visit}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          visit()
        }
      }}
    >
      {children}
    </g>
  )
}

export function Stairs({ x, target, up, go }: { x: number; target: Wing; up: boolean; go: (point: Spot) => void }) {
  const direction = up ? "上楼" : "下楼"
  return (
    <Destination kind="stairs" label={`${direction}到 ${target.level} 楼办公室`} visit={() => go(target.rooms.work)}>
      <g transform={`translate(${x} -19)`}>
        <path className="jn-walls" d="M-46 26V-13Q-46 -24 -35 -24H35Q46 -24 46 -13V26" />
        <g stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" fill="none">
          <path fill="var(--paper)" d="M-36 13l5 -25h15l5 25Z" />
          <path d="M-35 7h23m-22 -5h21m-20 -5h19m-18 -5h17" />
          <path
            d="M-23 8V-7m-5 5 5 -5 5 5"
            transform={up ? undefined : "scale(1 -1)"}
            stroke="var(--red)"
            strokeWidth="2.6"
          />
        </g>
        <text x="15" y="6">
          {direction}
        </text>
      </g>
    </Destination>
  )
}

function Tree({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path
        fill="var(--foliage)"
        d="M-4 -3 Q-16 -4 -11 -15 Q-14 -22 -7 -23 C-7 -34 7 -36 8 -23 Q15 -21 11 -13 C16 -7 7 0 -4 -3Z"
      />
      <path fill="none" d="M0 4V-21M0 -10l-6 -6M0 -15l5 -5M-5 4h11" />
    </g>
  )
}

export function Garden() {
  return (
    <g className="jn-garden" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M173 170h15m-17 9h16m-13 10h15m-17 11h15m-13 10h15m-18 11h17m-16 12h15m-13 11h14" opacity=".5" />
      <Tree x={321} y={337} />
      <Tree x={342} y={352} />
      <path d="M173 251h15m-17 9h16m-13 10h15m-17 11h15m-13 10h15" />
      <path className="jn-dashes" d="M5 352H205M303 352H355M180 321h22" />
      <path d="M13 346l-7 6 7 6m334 -12 7 6-7 6" />
    </g>
  )
}

export function Court({ visit }: { visit: () => void }) {
  return (
    <Destination kind="court" label="中央庭院" visit={visit}>
      <rect className="jn-walls" x="207" y="252" width="94" height="65" rx="14" />
      <g
        className="jn-fountain"
        transform="translate(170 47) scale(.78)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <ellipse cx="107" cy="292" rx="24" ry="7" fill="var(--water)" />
        <path d="M83 292c0 15 48 15 48 0m-27 0 2-9h2l2 9zM95 278q12 13 24 0ZM107 278v-14m-3 11q-5 -15 -11 -3m17 3q4 -16 11 -4m-17 15q-10 -7 -13 3m19 -3q10 -7 13 3" />
      </g>
      <text x="254" y="309">
        中央庭院
      </text>
    </Destination>
  )
}
