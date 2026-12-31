import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Play, type Event } from '../src/world/play'
import { areaAt, wingAt, sceneAt, layout, wallHeight, type Area } from '../src/world/plan'
import { distance, type Point } from '../src/world/geometry'
import type { Person } from '../src/data'
import { gait } from '../src/art/humanLegs'

const still = { x: 0, y: 0 }
const projects = ['春', '秋', '夏'].map((id) => ({ id, name: id, path: id }))
const employee = (id: number): Person => ({
  id: String(id),
  project: '春',
  title: '研究',
  intern: id % 4 === 0,
  session: String(id),
  harness: '',
  model: '',
  effort: '',
  cwd: '',
  access: '',
  state: id % 2 ? 'idle' : 'busy',
  excerpt: '',
})
const team = Array.from({ length: 8 }, (_, i) => employee(i))
const place = (game: Play) => areaAt(wingAt(game.plan, game.hero), game.hero)
function run(game: Play, frames: number) {
  for (let i = 0; i < frames; i++) {
    const before = { x: game.hero.x, y: game.hero.y }
    game.tick(1 / 60, false, still)
    assert.ok(distance(before, game.hero) <= (game.keys.size ? 175 / 60 + 1e-6 : 3))
    assert.ok(game.plan.floor.clear(before, game.hero), JSON.stringify([before, game.hero]))
    assert.ok(game.plan.floor.free(game.hero))
  }
}
test('keyboard alone crosses thresholds into every room, retraces and reaches another project', () => {
  const g = new Play(() => {})
  g.sync(projects, team)
  function walkTo(key: string, goal: number, area: Area) {
    const axis = key === 'a' || key === 'd' ? 'x' : 'y'
    g.keys.add(key)
    for (let i = 0; i < 600 && Math.abs(g.hero[axis] - goal) > 1.5; i++) run(g, 1)
    g.keys.clear()
    assert.ok(Math.abs(g.hero[axis] - goal) <= 1.5, `${axis}=${g.hero[axis]}, expected ${goal}`)
    assert.equal(place(g), area)
  }
  walkTo('s', 40, 'hall')
  walkTo('a', -224, 'hall')
  walkTo('w', -24, 'archive')
  walkTo('s', 40, 'hall')
  walkTo('d', 224, 'hall')
  walkTo('w', -24, 'study')
  walkTo('s', 40, 'hall')
  const { tea, lobby } = g.plan.wings[0].rooms
  walkTo('a', tea.x, 'hall')
  walkTo('s', 116, 'tea')
  walkTo('w', 40, 'hall')
  walkTo('d', lobby.x, 'hall')
  walkTo('s', 116, 'lobby')
  walkTo('w', 40, 'hall')
  walkTo('a', 0, 'hall')
  walkTo('s', 360, 'garden')
  walkTo('w', 40, 'hall')
  walkTo('d', 576, 'hall')
  walkTo('w', -68, 'work')
  assert.equal(wingAt(g.plan, g.hero).project.id, '秋')
})
test('every work and break position reachable, including extended rows', () => {
  for (const count of [1, 8, 25, 50]) {
    const plan = layout(
      projects,
      Array.from({ length: count }, (_, i) => employee(i)),
    )
    assert.equal(plan.seats.size, count)
    for (const [id, a] of plan.seats) {
      const { floor } = sceneAt(plan, a.work)
      assert.equal(floor, sceneAt(plan, a.tea).floor)
      assert.ok(floor.free(a.work) && floor.free(a.tea), 'seat ' + id + '/' + count)
      const route = floor.route(a.tea, a.work)
      assert.ok(route.length && distance(route.at(-1)!, a.work) < 1, 'walk ' + id + '/' + count)
      let prev: Point = a.tea
      for (const point of route) {
        assert.ok(floor.clear(prev, point))
        prev = point
      }
    }
  }
})
test('mail, work and breaks are continuous, not recreated on server resort', () => {
  const events: Event[] = [],
    g = new Play((e) => events.push(e))
  g.sync(projects, team.slice(1))
  g.sync(projects, team)
  const a = g.life.staff.get('0')!
  assert.equal(a.y, 128)
  run(g, 650)
  assert.equal(a.pose, 'type')
  assert.equal(distance(a, g.plan.seats.get('0')!.work), 0)
  g.sync(
    [...projects].reverse(),
    team.map((p) => ({ ...p, state: 'idle' })),
  )
  assert.equal(a, g.life.staff.get('0'))
  run(g, 900)
  assert.equal(distance(a, g.plan.seats.get('0')!.tea), 0)
  g.go('0')
  run(g, 600)
  assert.ok(events.some((e) => e.type === 'person' && e.id === '0'))
  assert.ok(distance(a, g.hero) >= 14)
  g.sync(projects, team.slice(1))
  assert.equal(a.action, 'leave')
  run(g, 800)
  assert.ok(!g.life.staff.has('0'))
})
test('plant foot remains at its world coordinate throughout the contact phase', () => {
  for (const dir of ['left', 'down', 'up', 'right'] as const) {
    const n = dir === 'left' || dir === 'right' ? 8 : 6
    for (let i = 0; i < n; i++) {
      const support = gait(dir, i, true).foot(true)
      assert.equal(support.advance + i, n / 2)
      assert.equal(support.raise, 0)
    }
  }
})
test('archive aisle stays inside the archive', () => {
  const plan = layout(projects, team)
  const w = plan.wings[0],
    start = { x: -169, y: -100 }
  const route = plan.floor.route(start, w.rooms.archive)
  assert.ok(route.length)
  assert.ok(
    route.every((p) => areaAt(w, p) === 'archive'),
    JSON.stringify(route),
  )
})
test('fast long-hall travel is continuous, stops at the named project and ignores the outside lawn', () => {
  const g = new Play(() => {})
  const offices = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: '工坊' + i, path: '' }))
  g.sync(offices, [])
  g.go({ x: 0, y: g.plan.campus.north - 40 })
  assert.equal(g.hero.path.length, 0)
  const goal = g.plan.wings[29].rooms.work
  g.go(goal)
  const crossed = new Set<string>()
  for (let i = 0; i < 1200 && g.hero.path.length; i++) {
    const last = { ...g.hero }
    g.tick(1 / 60, false, still)
    crossed.add(wingAt(g.plan, g.hero).project.id)
    const express =
      (last.y === g.hero.y && g.plan.campus.rows.some((r) => last.y === r.y + 40 || last.y === r.path)) ||
      (last.x === g.hero.x && g.plan.campus.lanes.includes(last.x))
    assert.ok(distance(g.hero, last) <= (express ? 20.01 : 3))
    assert.ok(g.plan.floor.clear(last, g.hero), JSON.stringify([last, g.hero]))
  }
  assert.ok(crossed.has(offices[0].id) && crossed.size > 1)
  assert.equal(wingAt(g.plan, g.hero).project.id, offices.at(-1)!.id)
  assert.ok(distance(goal, g.hero) < 1)
})
test('intern arrivals queue and cross the centre of the entrance', () => {
  const game = new Play(() => {})
  game.sync(projects, [])
  const entrants = [0, 4, 8].map(employee)
  game.sync(projects, entrants)
  const seen = new Set<string>()
  for (let i = 0; i < 650; i++) {
    game.tick(1 / 60, false, still)
    const line = [...game.life.staff.values()].filter((a) => a.entering <= game.life.time && Math.abs(a.y) < 20)
    for (const a of line) {
      assert.ok(Math.abs(a.x - 224) <= 9)
      seen.add(a.person.id)
      for (const b of line) if (a !== b) assert.ok(distance(a, b) > 17)
    }
  }
  assert.equal(seen.size, 3)
})

test('seated colleagues reserve their side of the sofa, including on the way back', () => {
  const g = new Play(() => {})
  const seated = [employee(1), employee(3)]
  g.sync(projects, seated.slice(0, 1))
  const colleague = g.life.staff.get('1')!
  const sofa = g.plan.items.find((p) => p.kind === 'sofa' && p.x === colleague.x + 8 && p.y === colleague.y - 3)!
  assert(sofa)
  g.point({ x: sofa.x + 18, y: sofa.y - 12 })
  run(g, 330)
  assert.equal(g.hero.pose, 'sit')
  assert.equal(g.hero.x, sofa.x + 8)
  assert.ok(distance(g.hero, colleague) >= 16)
  g.sync(projects, seated)
  run(g, 80)
  assert.notEqual(g.hero.pose, 'sit')
  for (const a of g.life.staff.values()) assert.ok(distance(g.hero, a) >= 14)
  g.point({ x: sofa.x + 18, y: sofa.y - 12 })
  run(g, 200)
  assert.notEqual(g.hero.pose, 'sit')
})

test('directory trips clear occupied sofas and take the corridor between projects', () => {
  for (const id of ['1', '3']) {
    let picked = ''
    const g = new Play((e) => {
      if (e.type === 'person') picked = e.id
    })
    g.sync(
      projects,
      [employee(1), employee(3)].map((p) => ({ ...p, project: '秋' })),
    )
    g.go(id)
    for (let i = 0; i < 360 && !picked; i++) {
      const last = { ...g.hero }
      g.tick(1 / 60, false, still)
      assert.ok(g.plan.floor.clear(last, g.hero), JSON.stringify([last, g.hero]))
      for (const a of g.life.staff.values()) assert.ok(distance(g.hero, a) >= 14)
    }
    assert.equal(picked, id)
  }
})

test('furniture and shadows stay clear of the entire south wall when either lounge grows', () => {
  for (const n of [0, 1, 5, 6, 7, 11, 12, 13, 50, 101]) {
    const plan = layout(
      projects,
      Array.from({ length: n }, (_, i) => employee(i)),
    )
    for (const a of plan.items) {
      const wing = wingAt(plan, a)
      if (!a.project || a.y < wing.y + 96 || a.y > wing.y + wing.bottom) continue
      assert.ok(a.y + 6 <= wing.y + wing.bottom + 6 - wallHeight, JSON.stringify({ n, a }))
    }
  }
})

test('visitors stop at the outside armrest and cannot walk into either sitter', () => {
  const resting = Array.from({ length: 8 }, (_, i) => ({ ...employee(i), state: 'idle' as const }))
  for (const p of resting) {
    const g = new Play(() => {})
    g.sync(projects, resting)
    const a = g.life.staff.get(p.id)!
    Object.assign(g.hero, g.plan.wings[0].rooms.tea)
    const seat = g.plan.seats.get(a.person.id)!
    g.go(a.person.id)
    run(g, 260)
    assert.ok(distance(g.hero, seat.visitor) < 1, a.person.id)
    g.keys.add(seat.visitor.x < seat.tea.x ? 'd' : 'a')
    run(g, 60)
    g.keys.clear()
    assert.ok(distance(g.hero, a) >= 14)
  }
})
