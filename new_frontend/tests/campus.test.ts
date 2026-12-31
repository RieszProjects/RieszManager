import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distance, type Point } from '../src/world/geometry'
import { layout, sceneAt, wingAt, wingOn } from '../src/world/plan'
import { Play } from '../src/world/play'
import { route } from '../src/world/travel'
import { addressOf } from '../src/world/address'
import { staff } from './fixtures'

const projects = Array.from({ length: 30 }, (_, id) => ({
  id: 'p' + id + '-',
  name: 'Office ' + id,
  path: String(id),
}))
const zero = { x: 0, y: 0 }

test('all projects have distinct footprints and open streets leading to one court and shop', () => {
  for (const count of [1, 2, 3, 6, 10, 30]) {
    const list = projects.slice(0, count)
    const plan = layout(
      list,
      list.flatMap((p) => staff(p.id, 11)),
    )
    const { wings, campus } = plan
    assert.equal(new Set(wings.map((w) => [w.x, w.y].join())).size, count)
    assert.equal(plan.items.filter((a) => a.kind === 'fountain').length, 1)
    assert.equal(plan.items.filter((a) => a.kind === 'market').length, 1)
    if (count >= 3) assert(campus.rows.length >= 2)
    for (const row of campus.rows) {
      for (const y of [row.y + 40, row.path])
        assert(plan.floor.clear({ x: campus.left + 24, y }, { x: campus.right - 24, y }))
    }
    for (const x of campus.lanes)
      assert(plan.floor.clear({ x, y: campus.north + 24 }, { x, y: campus.south - 24 }))
    for (const w of wings) {
      const upstairs = wingOn(plan, w.project.id, 2)!
      for (const p of [w.rooms.work, w.rooms.tea, upstairs.rooms.work, upstairs.rooms.study]) {
        const host = wingAt(plan, p)
        if (p === w.rooms.tea) {
          assert.equal(host.common, w.common)
          assert.equal(host.project.id, w.common.tea.host)
        } else assert.equal(host, w)
        assert.equal(sceneAt(plan, p).level, p.level ?? 1)
      }
      const steps = route(plan, upstairs.rooms.work, plan.court)
      assert(steps.some((s) => s.stair))
      assert(distance(steps.at(-1)!, plan.court) < 0.01)
      steps.forEach((s, i) => {
        if (!s.stair) assert(sceneAt(plan, s).floor.clear(steps[i - 1] ?? upstairs.rooms.work, s))
      })
    }
  }
})

test('greenways join the road grid without a detour through the nearest wing', () => {
  const plan = layout(projects.slice(0, 10), [])
  const [a, , , d] = plan.wings
  for (const [from, to, max] of [
    [{ x: -360, y: 250 }, d.rooms.work, 1662],
    [plan.wings[9].rooms.work, { x: -360, y: 1634 }, 1398],
    [{ x: 0, y: -870 }, a.rooms.work, 1758],
  ] as const) {
    for (const [start, goal] of [
      [from, to],
      [to, from],
    ]) {
      const steps = route(plan, start, goal)
      assert(distance(steps.at(-1)!, goal) < 0.01)
      const path = steps.reduce((sum, p, i) => sum + distance(p, steps[i - 1] ?? start), 0)
      assert(path <= max + 0.001, 'unnecessary backtrack: ' + path)
    }
  }
})

test('an obscured road is still an option, an office corridor behind a wall is not', () => {
  for (const [size, start, pick, limit] of [
    [4, { x: 0, y: -304 }, 3, 2650],
    [6, { x: 0, y: 416 }, 3, 1860],
    [2, { x: 130, y: 409 }, 1, 1470],
  ] as const) {
    const plan = layout(projects.slice(0, size), [])
    const dest = size === 2 ? plan.wings[pick].rooms.meeting : plan.wings[pick].rooms.work
    assert(plan.floor.free(start))
    for (const [from, to] of [
      [start, dest],
      [dest, start],
    ]) {
      const steps = route(plan, from, to)
      assert(distance(steps.at(-1)!, to) < 0.01)
      const length = steps.reduce((sum, p, i) => sum + distance(steps[i - 1] ?? from, p), 0)
      assert(length <= limit, 'road detour: ' + length)
      if (size === 4) assert(!steps.some((p) => p.x === 0 && p.y === 40))
      if (size === 6) assert(!steps.some((p) => p.y < start.y))
      if (size === 2) assert(!steps.some((p) => p.x < 0))
    }
  }
})

test('turning onto the next flight works without releasing W, standing still never reverses a flight', () => {
  const game = new Play(() => {})
  const list = projects.slice(0, 4),
    id = list[2].id
  game.sync(list, staff(id, 21))
  const office = game.plan.byProject.get(id)!
  assert(game.arrive(addressOf(game.plan, office.rooms.work)))
  const run = (n: number) => {
    for (let i = 0; i < n; i++) game.tick(1 / 60, false, zero)
  }
  game.keys.add('w')
  run(156)
  assert.equal(game.hero.level, 2)
  game.keys.add('d')
  run(155)
  assert.equal(game.hero.level, 3)
  assert.equal(game.scene.wings[0].project.id, id)
  assert(game.scene.floor.free(game.hero))
})

test('deleting the tenants at the perimeter cannot move the fence through a pedestrian', () => {
  for (const size of [6, 10, 30]) {
    const list = projects.slice(0, size)
    for (const east of [true, false]) {
      const g = new Play(() => {})
      g.sync(list, [])
      const { campus } = g.plan
      const x = campus.lanes.at(east ? -1 : 0)!
      const position = { x, y: 40 }
      assert(g.arrive(addressOf(g.plan, position)))
      g.sync(list.slice(0, 2), [])
      assert.equal(distance(g.hero, position), 0)
      assert.deepEqual(g.plan.campus.lanes, campus.lanes)
      assert.equal(g.plan.campus.north, campus.north)
      assert.equal(g.plan.campus.south, campus.south)
      g.keys.add(east ? 'a' : 'd')
      for (let i = 0; i < 35; i++) g.tick(1 / 60, false, zero)
      assert(distance(g.hero, position) > 60)
      assert(g.scene.floor.free(g.hero))
      g.sync(list, [])
      assert.equal(g.plan.wings.at(-1)!.project.id, list.at(-1)!.id)
      assert(g.scene.floor.free(g.hero))
    }
  }
})

test('when a seated visitor loses the chair the sitting pose ends', () => {
  const game = new Play(() => {})
  const list = projects.slice(0, 3)
  game.sync(list, [])
  const chair = game.plan.items.find((p) => p.project === list[2].id && p.kind === 'sofa')!
  assert(game.arrive(addressOf(game.plan, game.plan.wings[2].rooms.tea)))
  game.point({ x: chair.x, y: chair.y - 4 })
  for (let i = 0; i < 360 && game.hero.pose !== 'sit'; i++) game.tick(1 / 60, false, zero)
  assert.equal(game.hero.pose, 'sit')
  game.sync(list.slice(0, 2), [])
  game.tick(1 / 60, false, zero)
  assert.equal(game.hero.pose, 'stand')
  assert(game.scene.floor.free(game.hero))
})

test('crossing a side entrance near the doorpost slides to the opening', () => {
  const game = new Play(() => {})
  game.sync(projects.slice(0, 6), [])
  const p: Point = { x: 846, y: 14 }
  assert(game.arrive(addressOf(game.plan, p)))
  game.keys.add('d')
  for (let i = 0; i < 40; i++) {
    game.tick(1 / 60, false, zero)
    assert(game.scene.floor.free(game.hero))
  }
  assert(game.hero.x > 890)
})

test('expanding the north block keeps a visitor in a southern office and preserves the clicked destination', () => {
  const list = projects.slice(0, 6)
  const g = new Play(() => {})
  g.sync(list, [])
  const old = g.plan.wings[2]
  assert(g.arrive(addressOf(g.plan, old.rooms.work)))
  g.go(old.rooms.study)
  for (let i = 0; i < 15; i++) g.tick(0.025, false, zero)
  const oldY = g.hero.y
  const team = staff(list[0].id, 42).map((p) => ({ ...p, intern: true }))
  g.sync(list, team)
  const now = g.plan.wings[2]
  assert(now.y > old.y)
  assert(Math.abs(now.y - old.y - (g.hero.y - oldY)) < 1e-5)
  for (let i = 0; i < 300 && g.hero.path.length; i++) g.tick(0.025, false, zero)
  assert(distance(now.rooms.study, g.hero) < 0.01)
})
