import assert from 'node:assert/strict'
import { test } from 'node:test'
import { staff } from './fixtures'
import { distance } from '../src/world/geometry'
import type { Actor } from '../src/world/life'
import { areaAt, wingAt, wingOn } from '../src/world/plan'
import { Play } from '../src/world/play'

const projects = ['A', 'B', 'C'].map((id) => ({ id, name: id, path: id }))
const still = { x: 0, y: 0 }

// Observe the actor, not the scheduled waypoints. Each floor change must take
// place on the shared landing, even for staff who advance through a turn.
function trace(g: Play, actor: Actor, done: () => boolean, sample?: () => void) {
  const levels = [actor.level]
  for (let frame = 0; frame < 800 && !done(); frame++) {
    const { x, y, level } = actor
    g.tick(0.05, false, still)
    assert.ok(distance({ x, y }, actor) <= (actor === g.hero ? 20 : 2.61))
    sample?.()
    if (actor.level !== level) {
      const center = wingAt(g.plan, actor)
      assert.ok(Math.abs(actor.x - center.x) < 3 && actor.y < center.y - 240, `changed at ${actor.x},${actor.y}`)
      levels.push(actor.level)
    }
  }
  assert.ok(done(), `stopped at ${actor.x},${actor.y} on floor ${actor.level}`)
  return levels
}

test('ten desks per floor, stable assignments on refresh and vacancies filled downstairs', () => {
  const g = new Play(() => {})
  const team = staff('A', 21)
  const child = { ...team[0], id: 'child', session: 'child', intern: true, mentor: 'A11' }
  g.sync(projects, [...team.slice(0, 10), { ...child, mentor: 'A1' }])
  assert.equal(g.plan.wings[0].total, 1)
  g.sync(projects, [...team, child])
  const seats = g.plan.seats
  assert.equal(g.plan.wings[0].total, 3)
  for (const [i, p] of team.entries()) assert.equal(seats.get(p.id)?.level, 1 + Math.floor(i / 10))
  assert.equal(seats.get(child.id)?.level, 2)

  const trainee = g.life.staff.get(child.id)!
  assert.deepEqual(
    trace(g, trainee, () => !trainee.path.length),
    [1, 2],
  )
  assert.equal(distance(trainee, seats.get(child.id)!.work), 0)

  const hire = { ...team[0], id: 'hire', session: 'hire' }
  g.sync(projects, [hire, child, ...team.slice(1).reverse()])
  assert.deepEqual(g.plan.seats.get(hire.id)?.work, seats.get('A1')!.work)
  for (const p of team.slice(1)) assert.deepEqual(g.plan.seats.get(p.id)?.work, seats.get(p.id)!.work)
})

test('walking onto stairs after an empty sync completes both flights once per held key', () => {
  const g = new Play(() => {})
  g.sync([], [])
  g.tick(0.05, false, still)
  g.sync(projects, staff('A', 11))
  for (const next of [2, 1]) {
    g.keys.add('w')
    const lanes = new Set<number>()
    const levels = trace(
      g,
      g.hero,
      () => g.hero.level === next && g.hero.y > -215,
      () => {
        if (g.hero.y < -225 && Math.abs(g.hero.x) > 12) lanes.add(Math.sign(g.hero.x))
      },
    )
    assert.deepEqual(levels, [3 - next, next])
    assert.deepEqual([...lanes], next === 2 ? [1, -1] : [-1, 1])
    for (let i = 0; i < 50; i++) {
      g.tick(0.05, false, still)
      assert.equal(g.hero.level, next)
      assert.ok(g.scene.floor.free(g.hero))
    }
    g.keys.clear()
    g.tick(0.05, false, still)
  }
})

test('a room trip keeps floor and project, then a directory visit goes via the ground hall', () => {
  const seen: string[] = []
  const g = new Play((e) => {
    if (e.type === 'person') seen.push(e.id)
  })
  const team = [...staff('A', 11), ...staff('C', 11)]
  const [a, , c] = projects
  g.sync(projects, team)
  g.go(wingOn(g.plan, 'C', 2)!.rooms.tea)
  g.tick(0.05, false, still)
  g.sync([a, c], [...team].reverse())
  assert.deepEqual(
    trace(g, g.hero, () => !g.hero.path.length),
    [1, 2],
  )
  const upper = wingOn(g.plan, 'C', 2)!
  assert.equal(g.scene.wings[0], upper)
  assert.ok(distance(g.hero, upper.rooms.tea) < 1)
  assert.equal(areaAt(upper, g.hero), 'tea')
  // The same coordinates on the ground floor belong to C1.
  assert.equal(g.press(g.plan.seats.get('C11')!.work), 'C11')

  g.go('A11')
  const halls = new Set<string>()
  let crossing = false
  const levels = trace(
    g,
    g.hero,
    () => seen.length > 0,
    () => {
      const wing = wingAt(g.scene, g.hero)
      if (areaAt(wing, g.hero) === 'hall') {
        assert.equal(g.hero.level, 1)
        halls.add(wing.project.id)
      }
      if (g.hero.y > g.plan.shop.y && g.hero.y < g.plan.shop.y + 50) {
        assert.equal(g.hero.level, 1)
        assert.ok(g.plan.campus.lanes.includes(g.hero.x))
        crossing = true
      }
    },
  )
  assert.deepEqual([...halls], ['C', 'A'])
  assert.ok(crossing)
  assert.deepEqual(levels, [2, 1, 2])
  assert.deepEqual(seen, ['A11'])
  assert.equal(g.scene.wings[0].project.id, 'A')
  const gap = distance(g.hero, g.life.staff.get('A11')!)
  assert.ok(gap >= 14 && gap <= 24)
})

test('status updates move upstairs staff between their own desks and lounge', () => {
  const g = new Play(() => {})
  const team = staff('A', 14)
  g.sync(projects, team)
  const upstairs = team.slice(10).map((p) => g.life.staff.get(p.id)!)
  for (const state of ['idle', 'waiting', 'busy'] as const) {
    g.sync(projects, team.map((p) => ({ ...p, state })).reverse())
    if (state !== 'busy') assert.ok(upstairs.every((a) => a.path.length > 0))
    for (let i = 0; i < 300 && upstairs.some((a) => a.path.length); i++) {
      g.tick(0.05, false, still)
      for (const a of upstairs) assert.equal(a.level, 2)
    }
    for (const a of upstairs) {
      assert.equal(g.life.staff.get(a.person.id), a)
      const seat = g.plan.seats.get(a.person.id)!
      assert.equal(distance(a, state === 'idle' ? seat.tea : seat.work), 0)
      if (state !== 'idle') assert.equal(a.pose, state === 'busy' ? 'type' : 'sit')
    }
  }
})

test('an intern walks from the entrance to the mentor’s third floor and back before removal', () => {
  const g = new Play(() => {})
  const team = staff('A', 21)
  const intern = { ...team[0], id: 'child', session: 'child', mentor: 'A21', intern: true }
  g.sync(projects, team)
  g.sync(projects, [...team, intern])
  const worker = g.life.staff.get(intern.id)!
  assert.equal(worker.y, 128)
  assert.deepEqual(
    trace(g, worker, () => !worker.path.length),
    [1, 2, 3],
  )
  assert.equal(distance(worker, g.plan.seats.get(intern.id)!.work), 0)
  assert.equal(areaAt(wingOn(g.plan, 'A', 3)!, worker), 'study')
  g.sync(projects, team)
  assert.deepEqual(
    trace(g, worker, () => !g.life.staff.has(intern.id)),
    [3, 2, 1],
  )
  assert.equal(worker.y, 128)
})

test('an expanding study keeps the visitor seated and the route to the newest bench open', () => {
  let met = ''
  const g = new Play((e) => {
    if (e.type === 'person') met = e.id
  })
  const team = staff('A', 11)
  g.sync(projects, team)
  g.go(wingOn(g.plan, 'A', 2)!.rooms.study)
  trace(g, g.hero, () => !g.hero.path.length)
  const sofa = g.scene.items.find((item) => item.kind === 'sofa' && item.x > 152)!
  g.point({ x: sofa.x, y: sofa.y - 12 })
  trace(g, g.hero, () => g.hero.pose === 'sit')
  const spot = { x: g.hero.x, y: g.hero.y }
  const interns = staff('i', 8).map((p) => ({ ...p, project: 'A', intern: true, mentor: 'A11' }))
  const north = g.scene.wings[0].east
  g.sync(projects, [...team, ...interns])
  assert.ok(g.scene.wings[0].east < north)
  for (let tick = 0; tick < 20; tick++) {
    g.tick(0.05, false, still)
    assert.equal(distance(g.hero, spot), 0)
    assert.equal(g.hero.pose, 'sit')
  }
  const last = interns.at(-1)!
  const colleague = g.life.staff.get(last.id)!
  trace(g, colleague, () => !colleague.path.length)
  assert.equal(distance(colleague, g.plan.seats.get(last.id)!.work), 0)
  g.go(last.id)
  trace(g, g.hero, () => met === last.id)
  assert.ok(distance(colleague, g.hero) <= 24)
})
