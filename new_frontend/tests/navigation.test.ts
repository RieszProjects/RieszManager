import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distance, type Point } from '../src/world/geometry'
import { Play } from '../src/world/play'
import { span, wingAt } from '../src/world/plan'

const projects = ['A', 'B', 'C', 'D'].map((id) => ({ id, name: id, path: id }))
const still = { x: 0, y: 0 }

function start() {
  const game = new Play(() => {})
  game.sync(projects, [])
  return game
}

// Sample actual displacements, including the frame that leaves a fast straight
// stretch. A single frame must never cut through the inside of a corner.
function walk(game: Play, goal: Point, dt = 1 / 30, check?: (before: Point, after: Point) => void) {
  const h = game.hero
  for (let i = 0; i < 600 && h.path.length; i++) {
    const before = { x: h.x, y: h.y }
    game.tick(dt, false, still)
    const step = distance(before, h)
    const straight =
      (before.y === h.y && game.plan.campus.rows.some((r) => h.y === r.y + 40 || h.y === r.path)) ||
      (before.x === h.x && game.plan.campus.lanes.includes(h.x))
    assert.ok(step <= (straight ? 18 : 175 * Math.min(dt, 0.05)) + 1e-6, `step ${step} at ${before.x},${before.y}`)
    assert.ok(game.scene.floor.clear(before, h), `blocked at ${h.x},${h.y}`)
    check?.(before, h)
  }
  assert.equal(h.path.length, 0)
  assert.ok(distance(h, goal) < 0.01, `at ${h.x},${h.y}, expected ${goal.x},${goal.y}`)
}

test('diagonal floor taps cross the project boundary directly in both directions', () => {
  const g = start()
  const left = { x: span / 2 - 27, y: 24 }
  const right = { x: span / 2 + 41, y: 73 }
  g.go(left)
  walk(g, left)
  for (const goal of [right, left]) {
    const direct = distance(g.hero, goal)
    const travel = g.hero.travel
    g.point(g.press(goal))
    walk(g, goal, 1 / 60, (a, b) => assert.ok(distance(b, goal) < distance(a, goal)))
    assert.ok(Math.abs(g.hero.travel - travel - direct) < 0.01)
  }
})

test('a stalled frame cannot skip the hall turn or jump through the study doorway', () => {
  const g = start()
  const goal = g.plan.wings[3].rooms.study
  g.go(goal)
  // Both doors line up with the ends of the express leg.
  walk(g, goal, 0.4, (a, b) => assert.ok(a.x === b.x || a.y === b.y, 'cut across a hall turn'))
})

test('normal and fast movement keep the frame limit even after a pause', () => {
  for (const [keys, y, speed] of [
    [['s'], 0, 175],
    [['arrowdown', 'shift'], 0, 245],
    [[], 0.5, 45],
    [[], 0.75, 91.875],
    [[], 1, 168],
  ] as const) {
    const g = start()
    g.keys = new Set(keys)
    g.stick.y = y
    for (const dt of [1 / 60, 0.5]) {
      const from = g.hero.y
      g.tick(dt, false, still)
      assert.ok(Math.abs(g.hero.y - from - speed * Math.min(0.05, dt)) < 1e-6, `speed ${speed}, dt ${dt}`)
    }
  }
})

test('a floor tap keeps its offset in C when B disappears before release or during travel', () => {
  for (const releaseFirst of [false, true]) {
    const g = start()
    const [a, , c, d] = projects
    const office = g.plan.byProject.get(c.id)!
    const dest = { x: office.x + 8, y: office.y - 107 }
    const tap = g.press(dest)
    if (releaseFirst) {
      g.point(tap)
      for (let i = 0; i < 10; i++) g.tick(0.05, false, still)
      assert.ok(g.hero.y > -100 && g.hero.x < span / 2)
    }
    g.sync([a, c, d], [])
    if (!releaseFirst) g.point(tap)
    const moved = g.plan.byProject.get(c.id)!
    walk(g, { x: moved.x + 8, y: moved.y - 107 })
    assert.equal(wingAt(g.scene, g.hero).project.id, 'C')
  }
})

test('deleting B while crossing its hall still leads to the study in C', () => {
  const g = start()
  const [a, b, c, d] = projects
  g.go(g.plan.wings[2].rooms.study)
  for (let i = 0; i < 100 && g.hero.x < span - 40; i++) g.tick(0.05, false, still)
  assert.equal(wingAt(g.scene, g.hero).project.id, b.id)
  g.sync([a, c, d], [])
  walk(g, g.plan.byProject.get(c.id)!.rooms.study)
})

test('removing the destination stops the walk even if D takes its coordinates', () => {
  const g = start()
  const [a, b, , d] = projects
  g.go(g.plan.wings[2].rooms.study)
  for (let i = 0; i < 20; i++) g.tick(0.05, false, still)
  const { x, y } = g.hero
  assert.ok(x > 0 && x < span / 2)
  g.sync([a, b, d], [])
  for (let i = 0; i < 120; i++) g.tick(0.05, false, still)
  assert.equal(distance(g.hero, { x, y }), 0)
  assert.equal(g.hero.path.length, 0)
})

test('the connected garden reaches the central court and the far wing without going indoors', () => {
  const g = start()
  const garden = g.plan.wings[0].rooms.garden
  g.go(garden)
  walk(g, garden)
  const far = g.plan.wings[1].rooms.garden
  g.go(far)
  walk(g, far, 0.2, (a, b) => {
    assert.ok(b.x > a.x)
    assert.equal(b.y, garden.y)
  })
  g.go(g.plan.court)
  walk(g, g.plan.court, 1 / 30, () => assert(['花园', '中央庭院'].includes(g.location)))
  assert.equal(g.location, '中央庭院')
})
