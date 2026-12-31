import { useLayoutEffect } from 'react'
import { readLocal, writeLocal } from './storage'
import { tenant, type Address } from './world/address'
import { areas } from './world/plan'
import type { Play } from './world/play'

// If the tab closes on the stairs, resume at the next safe landing. The
// unfinished route should never be mistaken for the last position.
export function bookmark(game: Play) {
  return JSON.stringify(game.position)
}

export function resume(game: Play, record: string) {
  let address: Address
  try {
    address = JSON.parse(record)
  } catch {
    return false
  }
  if (
    !address ||
    typeof address.project !== 'string' ||
    (address.neighbor !== undefined && typeof address.neighbor !== 'string') ||
    typeof address.room !== 'string' ||
    (!Object.hasOwn(areas, address.room) && address.room !== 'court') ||
    !Number.isSafeInteger(address.level) ||
    address.level < 1 ||
    !Number.isFinite(address.dx) ||
    !Number.isFinite(address.dy)
  )
    return false
  const { level, room } = address
  const project = tenant(game.plan, address)
  const wing = game.plan.byProject.get(project)
  const shared = room === 'court' || room === 'shop'
  if (shared ? level !== 1 : !wing) return false
  if (shared || (wing && level <= wing.total)) {
    if (game.arrive(address)) return true
    if (game.arrive({ ...address, dx: 0, dy: 0 })) return true
  }
  return game.arrive({ project, level: 1, room: 'work', dx: 0, dy: 0 })
}

export function useVisit(game: Play, username: string | null, ready: boolean) {
  useLayoutEffect(() => {
    if (!ready || !username) return
    const key = 'studio:position:1:' + username
    let last = readLocal(key)
    if (last) resume(game, last)
    const save = () => {
      // A temporary empty catalogue must not replace a real saved visit.
      if (!game.plan.wings[0].project.id) return
      const record = bookmark(game)
      if (last !== record && writeLocal(key, record)) last = record
    }
    // Background tabs must not overwrite a later visit in the active tab.
    const hidden = () => {
      if (document.hidden) save()
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) save()
    }, 2500)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', save)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [game, username, ready])
}
