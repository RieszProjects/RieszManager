import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Play, type Event } from '../src/world/play'
import { bookmark, resume } from '../src/useVisit'
import { duckPond } from '../src/world/courtyard'
import { distance, type Point } from '../src/world/geometry'
import { staff } from './fixtures'

const projects = ['lily', 'aster'].map((id) => ({ id, name: id, path: '' }))
const tick = (g: Play, seconds: number, locked = false) => {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) g.tick(1 / 60, locked, { x: 0, y: 0 })
}
function go(g: Play, p: Point) {
  g.go(p, 'dash')
  for (let i = 0; i < 800 && g.hero.path.length; i++) tick(g, 1 / 60)
  assert(distance(g.hero, p) < 1)
}

test('a nearby worker hands off one page after a busy turn and still takes a break', () => {
  const events: Event[] = []
  const g = new Play((e) => events.push(e))
  const [p] = staff(projects[0].id, 1)
  const idle = { ...p, state: 'idle' as const }
  g.sync(projects, [idle])
  tick(g, 1)
  assert.equal(Boolean(g.paper.duck), false)
  g.sync(projects, [{ ...p, state: 'busy' }])
  const worker = g.life.staff.get(p.id)!
  for (let i = 0; i < 2400 && worker.seated < 1; i++) tick(g, 1 / 60)
  assert.equal(worker.seated, 1)
  assert(g.arrive({ project: p.project, room: 'work', level: 1, dx: 0, dy: 0 }))
  g.sync(projects, [idle])
  const sheet = g.paper.duck
  assert(sheet && distance(sheet, worker) <= 12)
  g.sync([...projects].reverse(), [idle])
  assert.equal(g.paper.duck, sheet)
  tick(g, 1)
  assert.equal(worker.pose, 'sit')
  tick(g, 25)
  assert.equal(distance(worker, g.plan.seats.get(p.id)!.tea), 0)
  assert(
    !events.some((e) => e.type === 'person' || e.type === 'new' || e.type === 'notice' || e.type === 'discover'),
  )
})

test('a printer waits for the visitor to stop beside the tray', () => {
  const g = new Play(() => {})
  g.sync(projects, [])
  const printer = g.scene.items.find((i) => i.kind === 'printer')!
  const side = Math.sign(g.plan.byProject.get(printer.project)!.x - printer.x)
  const nearby = { x: printer.x + side * 44, y: printer.y + 5 }
  go(g, nearby)
  tick(g, 1)
  assert.equal(g.paper.duck, undefined)
  go(g, { ...nearby, x: printer.x + side * 22 })
  tick(g, 0.15)
  assert.equal(g.paper.duck, undefined)
  tick(g, 0.5)
  assert.ok(g.paper.duck)
})

test('a stationary printer visitor gets a follower that settles, goes through doors and climbs stairs', () => {
  const g = new Play(() => {})
  const team = staff(projects[0].id, 12)
  g.sync(projects, team)
  const w = g.plan.byProject.get(team[0].project)!
  const printer = g.plan.items.find((i) => i.kind === 'printer' && i.project === team[0].project)!
  g.point(g.press({ ...printer, y: printer.y - 8 }), 'dash')
  tick(g, 7)
  const duck = g.paper.duck!
  assert(duck.still > 4 && g.scene.floor.free(duck))
  assert(distance(g.hero, duck) >= 12)
  const age = duck.age
  tick(g, 1, true)
  assert.equal(duck.age, age)
  go(g, { x: w.x, y: w.y + 40 })
  tick(g, 1)
  assert.equal(g.paper.duck, duck)
  assert(duck.still < 2 && distance(g.hero, duck) < 28)
  g.go(g.plan.upstairs.get(team[0].project)![0].wings[0].rooms.work)
  const levels = new Set<number>()
  for (let i = 0; i < 1200 && g.hero.path.length; i++) {
    tick(g, 1 / 60)
    levels.add(g.hero.level)
    assert(distance(g.hero, duck) < 60)
  }
  assert.deepEqual([...levels], [1, 2])
  tick(g, 1)
  assert(g.scene.floor.free(duck))
  assert.equal(g.paper.boat, undefined)
})

for (const size of [1, 2])
  test('the duckling boards at the bank, naps and wakes on a splash or return, offices=' + size, () => {
    const g = new Play(() => {})
    const list = projects.slice(0, size)
    g.sync(list, [])
    const printer = g.plan.items.find((i) => i.kind === 'printer')!
    go(g, {
      x: printer.x + Math.sign(g.plan.byProject.get(printer.project)!.x - printer.x) * 32,
      y: printer.y + 5,
    })
    tick(g, 2.5)
    const sheet = g.paper.duck!
    assert(sheet)
    const pond = duckPond(g.plan.shop)
    const bank = { x: pond.x + 51, y: pond.y + 6 }
    assert(g.arrive({ project: '', room: 'court', level: 1, dx: 0, dy: 0 }))
    go(g, bank)
    assert.equal(Boolean(g.paper.boat), false)
    tick(g, 2)
    const boat = g.paper.boat
    assert(boat && boat.color === sheet.color)
    assert(!g.paper.duck)
    const age = boat.age
    assert(g.arrive({ project: list[0].id, room: 'work', level: 1, dx: 0, dy: 0 }))
    tick(g, 6)
    assert.equal(boat.age, age)
    go(g, bank)
    tick(g, 11)
    assert(boat.age > 9 && !g.paper.awake)
    const pressed = g.press({ x: pond.x + 10, y: pond.y + 12 })
    assert(pressed && typeof pressed === 'object' && 'splash' in pressed)
    assert(!g.paper.awake)
    g.point(pressed)
    tick(g, 0.3)
    assert(g.paper.startled > 0 && g.paper.drift.y > 0 && g.paper.drift.x > 0)
    assert(distance(g.hero, bank) < 1)
    tick(g, 5)
    assert.equal(g.paper.awake, 0)
    go(g, { x: pond.x + 57, y: pond.y - 134 })
    go(g, bank)
    assert(g.paper.awake > 0 && g.paper.boat === boat)
    const land = g.press({ x: bank.x, y: bank.y + 6 })
    assert(land && typeof land === 'object' && 'room' in land)
  })

test('both banks and a pending walk stay anchored to the pond when the courtyard moves', () => {
  const g = new Play(() => {})
  const one = projects.slice(0, 1)
  function bank(side: number) {
    const pond = duckPond(g.plan.shop)
    return { x: pond.x + side * 52, y: pond.y }
  }
  for (const side of [1, -1]) {
    g.sync(one, [])
    go(g, bank(side))
    const saved = bookmark(g)
    g.sync(projects, [])
    assert(distance(g.hero, bank(side)) < 1)
    assert(resume(g, saved))
    assert(distance(g.hero, bank(side)) < 1)
    const right = g.plan.wings.find((w) => w.x > 0)!
    g.sync(
      projects.filter((p) => p.id !== right.project.id),
      [],
    )
    assert(distance(g.hero, bank(side)) < 1)
  }
  g.sync(projects, [])
  assert(g.arrive({ project: '', room: 'shop', level: 1, dx: 0, dy: 0 }))
  g.go(bank(1))
  tick(g, 0.2)
  assert(g.hero.path.length)
  g.sync(one, [])
  tick(g, 10)
  assert(distance(g.hero, bank(1)) < 1)
})

test('the handoff finishes behind a panel and a map visit on another storey starts a fresh trail', () => {
  const g = new Play(() => {})
  const people = staff(projects[0].id, 11).map((p) => ({ ...p, state: 'busy' as const }))
  g.sync(projects.slice(0, 1), people)
  const p = people[0]
  const room = { project: p.project, level: 1, room: 'work' as const, dx: 0, dy: 0 }
  assert(g.arrive(room))
  g.sync(projects.slice(0, 1), [{ ...p, state: 'idle' }, ...people.slice(1)])
  const sheet = g.paper.duck!
  assert(sheet && sheet.age === 0)
  tick(g, 5, true)
  assert(sheet.still > 0 && distance(sheet, g.hero) < 28 && distance(g.life.staff.get(p.id)!, sheet) > 40)
  tick(g, 5)
  const before = { x: g.hero.x, y: g.hero.y }
  assert(g.arrive({ ...room, level: 2 }))
  assert.equal(distance(before, g.hero), 0)
  tick(g, 0.05)
  assert.equal(sheet.still, 0)
  assert(sheet.lift > 0)
  tick(g, 1)
  assert(g.scene.floor.free(sheet) && distance(sheet, g.hero) < 28)
})
