import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bookmark, resume } from '../src/useVisit'
import { addressOf } from '../src/world/address'
import { distance } from '../src/world/geometry'
import { areaAt, wingAt, wingOn } from '../src/world/plan'
import { Play } from '../src/world/play'
import { staff } from './fixtures'

const list = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: 'Room ' + i, path: String(i) }))
const id = list[2].id
const zero = { x: 0, y: 0 }
function enter(projects = list, count = 17) {
  const game = new Play(() => {})
  game.sync(projects, projects.some((p) => p.id === id) ? staff(id, count) : [])
  return game
}

test('reopening a project after reordering preserves the floor and both local coordinates', () => {
  const g = enter()
  const w = wingOn(g.plan, id, 2)!
  assert(g.arrive(addressOf(g.plan, w.rooms.work)))
  g.keys.add('a')
  g.keys.add('s')
  for (let i = 0; i < 6; i++) g.tick(0.016, false, zero)
  const record = bookmark(g)
  assert.deepEqual(Object.keys(JSON.parse(record)).sort(), ['dx', 'dy', 'level', 'project', 'room'])
  const next = enter([list[2], ...list.filter((p) => p.id !== id)])
  assert(resume(next, record))
  const current = wingAt(next.scene, next.hero)
  assert.equal(current.project.id, id)
  assert.equal(current.level, 2)
  assert.notEqual(current.y, w.y)
  assert.notEqual(current.x, w.x)
  assert(Math.abs(next.hero.x - current.x - (g.hero.x - w.x)) < 0.001)
  assert(Math.abs(next.hero.y - current.y - (g.hero.y - w.y)) < 0.001)
  assert.equal(next.hero.path.length, 0)
})

test('restoring from a staircase uses its landing instead of the final destination', () => {
  const g = enter(list, 23)
  const w = wingOn(g.plan, id, 3)!
  assert(g.arrive(addressOf(g.plan, g.plan.wings[2].rooms.work)))
  g.go(w.rooms.tea)
  for (let i = 0; i < 200 && !g.hero.path[0]?.stair; i++) g.tick(0.02, false, zero)
  assert(g.hero.path[0]?.stair)
  g.tick(0.025, false, zero)
  const next = enter(list, 23)
  assert(resume(next, bookmark(g)))
  assert.equal(next.hero.level, 2)
  assert.equal(next.scene.wings[0].project.id, id)
  assert(next.scene.floor.free(next.hero))
  assert.equal(next.hero.path.length, 0)
})

test('a lost floor, missing project or broken storage cannot strand the visitor', () => {
  const g = enter()
  assert(g.arrive(addressOf(g.plan, wingOn(g.plan, id, 2)!.rooms.work)))
  const saved = bookmark(g)
  const shorter = enter(list, 1)
  assert(resume(shorter, saved))
  assert.equal(shorter.hero.level, 1)
  assert.equal(wingAt(shorter.scene, shorter.hero).project.id, id)
  const missing = enter(list.slice(3))
  for (const bad of [
    saved,
    'null',
    '[',
    'true',
    '{}',
    '{"room":"__proto__"}',
    JSON.stringify({ ...JSON.parse(saved), level: 0 }),
    JSON.stringify({ ...JSON.parse(saved), dx: null }),
  ]) {
    assert.equal(resume(missing, bad), false)
    assert(missing.scene.floor.free(missing.hero))
  }
  const point = shorter.plan.wings[2].rooms.work
  for (const dx of [576, 1e90]) {
    assert(resume(shorter, JSON.stringify({ ...addressOf(shorter.plan, point), dx })))
    assert(distance(shorter.hero, point) < 1)
  }
})

test('shared spaces survive a move of the fountain and the loss of a neighbouring office', () => {
  for (const room of ['court', 'shop'] as const) {
    const g = enter(list.slice(0, 1))
    assert(g.arrive({ project: '0', level: 1, room, dx: 4, dy: 3 }))
    const next = enter(list.slice(1))
    assert(resume(next, bookmark(g)))
    assert.equal(next.hero.x - next.plan.court.x, 4)
    assert.equal(next.hero.y - g.hero.y, next.plan.court.y - g.plan.court.y)
    assert.equal(addressOf(next.plan, next.hero).room, room)
  }
  const g = enter(list.slice(0, 1))
  assert(g.arrive(addressOf(g.plan, g.plan.wings[0].rooms.garden)))
  assert(distance(g.plan.court, g.hero) < 0.01)
})

test('a deliberate map jump avoids passers-by, keeps gifts and cancels an earlier route', () => {
  const g = enter()
  const w = wingOn(g.plan, id, 2)!
  const colleague = g.life.staff.get(w.members[0])!
  Object.assign(colleague, w.rooms.work)
  g.hero.holding = 'berry'
  g.go(g.plan.wings[9].rooms.study)
  assert(g.hero.path.length)
  assert(g.arrive(addressOf(g.plan, w.rooms.work)))
  assert(g.scene.floor.free(g.hero))
  assert(distance(g.hero, colleague) >= 15)
  assert.equal(g.hero.level, 2)
  assert.equal(areaAt(w, g.hero), 'work')
  assert.equal(g.camera.x, g.hero.x)
  assert.equal(g.camera.y, g.hero.y - 12)
  assert.equal(g.hero.holding, 'berry')
  assert.equal(g.hero.path.length, 0)
  const before = bookmark(g)
  assert(!g.arrive({ project: id, level: 12, room: 'work', dx: 0, dy: 0 }))
  assert.equal(bookmark(g), before)
})
