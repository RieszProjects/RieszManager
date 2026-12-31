import { type Ref } from 'react'
import { Segments } from '../Segments'
import { Postage } from '../journal/MapSymbols'
import { Crest } from '../journal/Crest'
import { workshops } from '../world/register'
import type { Wing } from '../world/plan'
import { MapIcon } from './MapIcon'
import './index.css'

export function findOffices(wings: Wing[], query: string) {
  const text = query.trim().toLowerCase()
  return new Set(
    wings.filter(({ project: p }) => !text || [p.name, p.path].some((s) => s.toLowerCase().includes(text))),
  )
}

export function SearchPage({
  value,
  change,
  field,
  onFocus,
  enter,
}: {
  value: string
  change: (s: string) => void
  field?: Ref<HTMLInputElement>
  onFocus?: () => void
  enter?: () => void
}) {
  return (
    <label className="guide-query atlas-query">
      <MapIcon kind="search" />
      <input
        ref={field}
        value={value}
        placeholder="找办公室"
        aria-label="搜索项目或路径"
        onChange={(e) => change(e.target.value)}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') enter?.()
          if (e.key === 'Escape' && value) {
            e.stopPropagation()
            change('')
            e.currentTarget.blur()
          }
        }}
      />
      {value && (
        <button aria-label="清空" onClick={() => change('')}>
          <MapIcon kind="cross" />
        </button>
      )}
    </label>
  )
}

type Props = {
  wings: Wing[]
  matches: Set<Wing>
  query: string
  selected?: Wing
  marked?: Wing
  visit: (wing: Wing) => void
  floors?: (wing: Wing) => void
  highlight?: (wing?: Wing) => void
}

export function OfficeIndex({ wings, matches, query, selected, marked, visit, floors, highlight }: Props) {
  const names = new Set<string>(),
    duplicates = new Set<string>()
  for (const {
    project: { name },
  } of wings) {
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  return (
    <>
      {Array.from(matches, (w) => {
        const { project: p } = w
        const here = selected?.project.id === p.id
        const path = !!query.trim() || duplicates.has(p.name)
        return (
          <div
            key={p.id}
            className="atlas-row guide-card"
            data-mark={here || marked === w}
            onPointerEnter={() => highlight?.(w)}
            onPointerLeave={() => highlight?.()}
            onFocus={() => highlight?.(w)}
            onBlur={() => highlight?.()}
          >
            <button
              onClick={() => visit(w)}
              title={p.name + ' · ' + p.path}
              aria-current={here ? 'page' : undefined}
            >
              {selected ? (
                <span className="guide-seal">
                  <Postage wing={w} />
                  <Crest badge={w.badge} />
                </span>
              ) : (
                <Crest badge={w.badge} />
              )}
              <span className="guide-caption">
                <strong>{p.name}</strong>
                <small>{workshops[w.theme]}</small>
              </span>
              {here && <MapIcon kind="ribbon" />}
              {path && (
                <small className="guide-path">
                  <Segments text={p.path} />
                </small>
              )}
            </button>
            {floors && w.total > 1 && (
              <button className="atlas-count" aria-label={'楼层 · ' + p.name} onClick={() => floors(w)}>
                <span>{w.total} 层</span>
                <MapIcon kind="arrow" />
              </button>
            )}
          </div>
        )
      })}
      {!matches.size && <p>没有匹配的办公室</p>}
    </>
  )
}
