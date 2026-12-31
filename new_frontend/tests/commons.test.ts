import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Play, type Event } from '../src/world/play'
import { addressOf } from '../src/world/address'
import { areaAt, sceneAt, wingAt } from '../src/world/plan'
import { distance } from '../src/world/geometry'
import { bookmark, resume } from '../src/useVisit'
import type { Person } from '../src/data'
import { staff } from './fixtures'

const projects = ['a-west', 'b-east', 'c-south', 'd-south-west'].map((id) => ({
  id,
  path: id,
  name: id.toUpperCase(),
}))
const pair = projects.slice(0, 2)
const team = (i: number, n: number, state: Person['state'] = 'busy') =>
  staff(projects[i].id, n).map((p) => ({ ...p, state }))
const tick = (g: Play, n = 1) => {
  for (let i = 0; i < n; i++) g.tick(1 / 60, false, { x: 0, y: 0 })
}
function pairGame(n = 4) {
  const events: Event[] = []
  const g = new Play((e) => events.push(e))
  const members = team(0, n)
  g.sync(pair, members.concat(team(1, 1)))
  tick(g)
  return { g, events, members }
}
function travel(g: Play) {
  for (let t = 0; t < 3600 && g.hero.path.length; t++) tick(g)
  assert.equal(g.hero.path.length, 0)
}

test('each side of a shared meeting table leaves space to walk up and talk', () => {
  const { g, events, members } = pairGame()
  assert(g.life.meet('a-west'))
  for (let i = 0; i < 30 * 60 && members.some((p) => g.life.staff.get(p.id)!.path.length); i++) tick(g)
  assert.equal(g.plan.items.filter((i) => i.kind === 'conference').length, 1)
  assert.equal(g.plan.items.filter((i) => i.kind === 'coffee').length, 1)
  for (const p of members) {
    const actor = g.life.staff.get(p.id)!
    assert.equal(actor.visit?.kind, 'meeting')
    assert(!actor.path.length)
    assert(g.arrive(addressOf(g.plan, g.plan.wings[0].rooms.meeting)))
    events.length = 0
    g.go(p.id, 'dash')
    travel(g)
    const d = distance(actor, g.hero)
    assert(d >= 15 && d <= 24, p.id + ' distance ' + d)
    assert(events.some((e) => e.type === 'person' && e.id === p.id))
  }
})

for (const delay of [2, 7.6, 22])
  test('workers keep a valid meeting when the neighbouring wing closes at ' + delay + 's', () => {
    const { g, members } = pairGame(3)
    assert.equal(g.plan.wings[0].common.lobby.host, pair[1].id)
    assert(g.life.meet('a-west'))
    tick(g, delay * 60)
    g.sync([pair[0]], members)
    const visited = new Set()
    for (let i = 0; i < 60 * 80; i++) {
      tick(g)
      for (const a of g.life.staff.values()) {
        assert(sceneAt(g.plan, a).floor.free(a), a.person.id + ' entered scenery at ' + a.x + ',' + a.y)
        if (!a.path.length && a.visit) {
          assert(Number.isFinite(a.until))
          assert.equal(areaAt(wingAt(g.plan, a), a), 'meeting')
          visited.add(a)
        }
      }
    }
    assert.equal(visited.size, 3)
    assert(Array.from(g.life.staff.values()).every((a) => !a.visit))
    assert(g.life.meet('a-west'))
  })

test('both neighbours use the meeting room and the coffee counter in turn', () => {
  const { g } = pairGame()
  g.sync(pair, [...team(0, 3), ...team(1, 3), ...team(0, 10, 'idle').slice(3), ...team(1, 10, 'idle').slice(3)])
  const meeting = new Set(),
    coffee = new Set()
  for (let i = 0; i < 240 * 60; i++) {
    tick(g)
    const active = new Set()
    for (const a of g.life.staff.values()) {
      if (a.visit?.kind === 'meeting') {
        active.add(a.person.project)
        if (!a.path.length) meeting.add(a.person.project)
      }
      if (a.visit?.kind === 'coffee' && !a.path.length) coffee.add(a.person.project)
    }
    assert(active.size <= 1)
  }
  assert.equal(meeting.size, 2)
  assert.equal(coffee.size, 2)
})

test('a coffee break, visiting the counter and a bookmark survive the loss of its physical host', () => {
  const { g } = pairGame()
  const workers = team(1, 6, 'idle')
  g.sync(pair, [...team(0, 1), ...workers])
  assert(g.arrive({ project: 'b-east', room: 'tea', level: 1, dx: 0, dy: 0 }))
  assert.equal(g.plan.wings[0].common.tea.host, pair[0].id)
  const record = bookmark(g)
  tick(g, 10 * 60)
  const person = Array.from(g.life.staff.values()).find((a) => a.visit?.kind === 'coffee')!
  assert(person)
  g.sync([pair[1]], workers)
  assert(resume(g, record))
  assert.equal(areaAt(wingAt(g.plan, g.hero), g.hero), 'tea')
  let served = false
  for (let i = 0; i < 1200; i++) {
    tick(g)
    if (person.visit?.kind === 'coffee' && !person.path.length) served = true
  }
  assert(served)
  assert.equal(person.visit, undefined)
})

test('shared shelves, counter and progress board operate on the visiting team', () => {
  const { g, events } = pairGame()
  for (const which of [0, 1]) {
    const w = g.plan.wings[which]
    assert(g.arrive(addressOf(g.plan, w.rooms.work)))
    tick(g)
    for (const kind of ['presentation', 'desk', 'bookcase']) {
      const obj = g.plan.items.find((i) => i.kind === kind && i.y > 100)!
      assert.equal(g.host(obj)?.id, w.project.id)
      events.length = 0
      g.point({ x: obj.x, y: obj.y - 8 }, 'dash')
      travel(g)
      const e = events.find((e) => e.type === 'notice' || e.type === 'new' || e.type === 'files')
      assert(e)
      if (e.type === 'notice') assert(e.label.startsWith(w.project.name))
      else assert('project' in e && e.project === w.project.id)
    }
  }
})

test('a new shop and expanding wings never put a walker inside a new room or its walls', () => {
  const { g } = pairGame()
  for (const [size, x, y] of [
    [1, 248, 360],
    [2, -168, 372],
    [3, 0, 920],
  ]) {
    const play = new Play(() => {})
    play.sync(projects.slice(0, size), [])
    assert(play.arrive(addressOf(play.plan, { x, y })))
    assert.equal(areaAt(wingAt(play.plan, play.hero), play.hero), 'garden')
    play.sync(projects.slice(0, size + 1), [...team(0, 18, 'idle'), ...team(1, 18, 'idle')])
    assert(play.scene.floor.free(play.hero))
    assert.equal(areaAt(wingAt(play.plan, play.hero), play.hero), 'garden')
    tick(play, 60)
    assert.equal(areaAt(wingAt(play.plan, play.hero), play.hero), 'garden')
  }
  g.sync(pair, team(0, 12))
  const w = g.plan.wings[0],
    point = { x: w.x + 202, y: w.y + w.east - 88 }
  assert(g.arrive(addressOf(g.plan, point)))
  g.sync(pair, [
    ...team(0, 12),
    ...team(0, 10).map((p) => ({ ...p, id: p.id + '-intern', mentor: 'a-west1', intern: true })),
  ])
  assert.equal(areaAt(wingAt(g.plan, g.hero), g.hero), 'garden')
})

test('following someone on the stairs waits at one landing without pacing back and forth', () => {
  const { g, events } = pairGame()
  g.sync(pair, [...team(0, 10, 'idle'), ...team(0, 12).slice(10)])
  assert(g.life.meet('a-west'))
  const who = g.life.staff.get('a-west11')!
  for (let i = 0; i < 1000 && !who.path[0]?.stair; i++) tick(g)
  assert(who.path[0]?.stair)
  g.go(who.person.id, 'dash')
  travel(g)
  const stop = { ...g.hero }
  let waiting = 0
  while (who.path[0]?.stair && waiting < 500) {
    assert(distance(g.hero, stop) < 0.01)
    tick(g)
    waiting++
  }
  tick(g, 80)
  assert(waiting > 5)
  assert(events.some((e) => e.type === 'person' && e.id === who.person.id))
})

test('a visitor in the placeholder grounds stays inside the new fence when the first offices arrive', () => {
  for (const [x, y] of [
    [0, 720],
    [192, 786],
    [-53, 774],
    [228, 358],
    [52, 366],
    [-268, -274],
    [0, -100],
  ]) {
    const g = new Play(() => {})
    g.sync([], [])
    assert(g.arrive(addressOf(g.plan, { x, y })))
    const area = areaAt(g.plan.wings[0], g.hero)
    g.sync(pair, [])
    assert(g.scene.floor.free(g.hero))
    assert.equal(areaAt(wingAt(g.plan, g.hero), g.hero), area)
    const start = { ...g.hero }
    for (const key of ['w', 'a', 's', 'd']) {
      g.keys.add(key)
      tick(g, 12)
      g.keys.clear()
      if (distance(start, g.hero) > 6) break
    }
    assert(distance(start, g.hero) > 6)
  }
})

test('a direct trip to the court leaves the previous front desk behind', () => {
  const { g } = pairGame()
  const desk = g.scene.items.find((a) => a.kind === 'desk' && a.y > 100)!
  assert.equal(desk.project, pair[1].id)
  assert(g.arrive(addressOf(g.plan, g.plan.wings[0].rooms.work)))
  tick(g)
  assert.equal(g.host(desk)?.id, pair[0].id)
  assert(g.arrive({ project: '', level: 1, room: 'court', dx: 0, dy: 0 }))
  tick(g)
  assert.equal(g.host(desk)?.id, desk.project)
})

test('a shared building keeps the selected team at reception and on a return visit', () => {
  const twins = pair.map((p) => ({ ...p, name: '同名', path: '/studio/' + p.id }))
  for (const room of ['lobby', 'meeting', 'tea'] as const)
    for (const source of twins) {
      const game = new Play(() => {})
      game.sync(twins, [])
      assert(game.arrive({ project: source.id, level: 1, room, dx: 0, dy: 0 }))
      tick(game)
      const record = bookmark(game)
      const restored = new Play(() => {})
      restored.sync([...twins].reverse(), [])
      assert(resume(restored, record))
      tick(restored)
      for (const g of [game, restored]) {
        const kind = room === 'tea' ? 'bookcase' : room === 'meeting' ? 'presentation' : 'desk'
        const item = g.plan.items.find((i) => i.kind === kind && areaAt(wingAt(g.plan, i), i) === room)!
        assert(item)
        assert.equal(g.host(item)?.id, source.id)
        assert.equal(g.position.room, room)
      }
      const remaining = twins.filter((p) => p !== source)
      restored.sync(remaining, [])
      assert(resume(restored, record))
      assert.equal(restored.position.room, room)
      assert.equal(restored.position.project, remaining[0].id)
    }
})
