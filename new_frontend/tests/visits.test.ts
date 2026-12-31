import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distance } from '../src/world/geometry'
import { Play, type Event } from '../src/world/play'
import { staff } from './fixtures'

const a = { id: 'a', name: 'a', path: '' }
const zero = { x: 0, y: 0 }
function trial() {
  const events: Event[] = []
  const game = new Play((e) => {
    if (e.type !== 'sound' || e.kind !== 'step') events.push(e)
  })
  function run(seconds: number, stop?: () => boolean) {
    for (let i = 0; i < Math.round(seconds * 60) && !stop?.(); i++) game.tick(1 / 60, false, zero)
  }
  return { game, events, run }
}

test('visitors can catch a colleague before, during and after a flight of stairs', () => {
  for (const start of [35, 36, 37, 38]) {
    const { game, events, run } = trial()
    const team = staff('a', 11)
    team[10].state = 'idle'
    game.sync([a], team)
    run(start + 1 / 60)
    game.go('a11')
    const spoken = () => events.some((e) => e.type === 'person' && e.id === 'a11')
    run(20, spoken)
    const person = game.life.staff.get('a11')!
    assert.ok(spoken(), 'lost the visitor starting at ' + start)
    assert.equal(person.level, game.hero.level)
    assert.ok(distance(person, game.hero) <= 24)
    assert.ok(!person.path[0]?.stair)
  }
})

test('a queued arrival must appear before an encounter can start', () => {
  const { game, events, run } = trial()
  game.sync([a], [])
  game.go({ x: 0, y: 128 })
  run(4)
  game.sync(
    [a],
    staff('a', 5).map((p) => ({ ...p, intern: true })),
  )
  const last = game.life.staff.get('a5')!
  game.go('a5')
  const spoken = () => events.some((e) => e.type === 'person' && e.id === 'a5')
  run(10, spoken)
  assert.ok(spoken())
  assert.ok(game.life.time >= last.entering)
  assert.ok(distance(game.hero, last) <= 24)
})

test('the shop aisle does not inherit a building boundary or trigger a phantom doorway', () => {
  const { game, events, run } = trial()
  game.sync([a, { ...a, id: 'b' }], [])
  const { x, y } = game.plan.shop
  game.go({ x: x - 8, y: y + 34 })
  run(15)
  assert.equal(game.location, '小卖部')
  events.length = 0
  for (const dx of [8, -8, 8, -8]) {
    game.go({ x: x + dx, y: y + 34 })
    run(0.5)
    assert.equal(game.hero.x, x + dx)
  }
  assert.ok(!events.some((e) => e.type === 'area' || e.type === 'sound'))
})

test('the counter and fruit case remain selectable while colleagues are shopping', () => {
  const { game, events, run } = trial()
  game.sync(
    [a],
    staff('a', 2).map((p) => ({ ...p, state: 'idle' })),
  )
  game.go(game.plan.wings[0].rooms.shop)
  const atCounter = () => [...game.life.staff.values()].every((p) => p.visit?.kind === 'shop' && !p.path.length)
  run(60, atCounter)
  assert.ok(atCounter())
  const { x, y } = game.plan.shop
  for (const [dx, dy, item] of [
    [-85, 53, 'berry'],
    [76, 57, 'bun'],
    [-106, 110, 'seed'],
  ] as const) {
    game.point({ x: x + dx, y: y + dy })
    run(3)
    assert.equal(game.hero.holding, item)
  }
  assert.ok(!events.some((e) => e.type === 'person'))
})

test('a new task interrupts an outing and a meeting never changes conversation state', () => {
  const { game, run } = trial()
  const team = staff('a', 4)
  team.forEach((p, i) => {
    p.state = i < 2 ? 'idle' : 'busy'
  })
  game.sync([a], team)
  assert.equal(game.life.meet('a'), true)
  run(16)
  for (const p of team.slice(2)) {
    const member = game.life.staff.get(p.id)!
    assert.equal(member.visit?.kind, 'meeting')
    assert.equal(member.path.length, 0)
    assert.equal(member.person.state, 'busy')
  }
  run(20)
  assert.ok(game.life.staff.get('a1')!.visit)
  game.sync(
    [a],
    team.map((p) => ({ ...p, state: 'waiting' })),
  )
  run(21)
  for (const [id, member] of game.life.staff) {
    assert.equal(member.visit, undefined)
    assert.equal(distance(member, game.plan.seats.get(id)!.work), 0)
    assert.equal(member.person.state, 'waiting')
  }
})

test('a roster change preserves the clicked rabbit as well as the held treat', () => {
  for (const beforeRelease of [true, false]) {
    const { game, events, run } = trial()
    const teams = [a, { ...a, id: 'b' }]
    game.sync(teams, staff('a', 2))
    game.go(game.plan.court)
    run(8)
    game.hero.holding = 'berry'
    const rabbit = game.animals.find((a) => a.kind === 'rabbit')!
    const tap = game.press({ x: rabbit.x, y: rabbit.y - 8 })
    if (!beforeRelease) game.point(tap)
    run(0.3)
    game.sync(teams, [...staff('a', 2), { ...staff('b', 1)[0], intern: true }])
    if (beforeRelease) game.point(tap)
    run(5)
    assert.equal(game.hero.holding, undefined)
    assert.ok(events.some((e) => e.type === 'discover' && e.kind === 'rabbit'))
  }
})

test('a tap on a cabinet still identifies the intended wing when an earlier one closes', () => {
  const { game, events, run } = trial()
  const teams = [a, { ...a, id: 'b' }, { ...a, id: 'c' }]
  game.sync(teams, [])
  const shelf = game.plan.items.find((p) => p.kind === 'bookcase' && p.project === 'b' && p.y < 0)!
  const tap = game.press({ x: shelf.x, y: shelf.y - 23 })
  game.sync(teams.slice(1), [])
  game.point(tap)
  run(8)
  assert.deepEqual(
    events.find((e) => e.type === 'files'),
    { type: 'files', project: 'b' },
  )
})

test('closing a wing next to the courtyard keeps a visitor on the same shopping trip', () => {
  const { game, run } = trial()
  const buildings = ['a', 'b', 'c', 'd'].map((id) => ({ ...a, id }))
  const team = buildings.flatMap(({ id }) => staff(id, 1))
  team[3].state = 'idle'
  game.sync(buildings, team)
  game.go(game.plan.wings[0].rooms.shop)
  const member = game.life.staff.get('d1')!
  const inCourt = () =>
    member.visit?.kind === 'shop' &&
    member.y > game.plan.court.y &&
    member.x > game.plan.court.x &&
    member.x < game.plan.court.x + 90
  run(75, inCourt)
  assert.ok(inCourt())
  const dx = member.x - game.plan.court.x,
    dy = member.y - game.plan.court.y
  const visitor = game.hero.x - game.plan.shop.x
  const trip = member.visit!
  const target = { ...member.path.at(-1)! }
  game.sync(
    buildings.filter((p) => p.id !== 'c'),
    team.filter((p) => p.project !== 'c'),
  )
  assert.ok(game.life.staff.get('d1') === member)
  assert.equal(member.visit, trip)
  assert.equal(game.hero.x - game.plan.shop.x, visitor)
  assert.equal(member.x - game.plan.court.x, dx)
  assert.equal(member.y - game.plan.court.y, dy)
  run(16, () => !member.path.length)
  assert.equal(member.path.length, 0)
  assert.equal(member.visit?.kind, 'shop')
  assert.equal(distance(member, target), 0)
  const counter = game.plan.items.find((a) => a.kind === 'market')!
  assert(member.y - 34 > counter.y && member.y - counter.y < 48)
  assert(Math.abs(member.x - counter.x) <= counter.width / 2 + 8)
  assert(game.scene.floor.free(member))
})
