import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Play } from '../src/world/play'
import { addressOf } from '../src/world/address'
import { type Item } from '../src/world/plan'
import { distance, type Point } from '../src/world/geometry'
import { staff } from './fixtures'

const projects = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, path: '' }))

function game() {
  const g = new Play(() => {})
  g.sync(projects, [])
  return g
}

function place(g: Play, spot: Point) {
  assert(g.arrive(addressOf(g.plan, spot)))
  assert(distance(g.hero, spot) < 0.5)
}

function tick(g: Play) {
  g.tick(1 / 60, false, { x: 0, y: 0 })
}

function hold(g: Play, from: Point, key: string, frames = 30) {
  place(g, from)
  g.keys.add(key)
  for (let i = 0; i < frames; i++) tick(g)
  g.keys.clear()
  return { x: g.hero.x, y: g.hero.y }
}

// Exercise the same picking, steering and route replacement as a real click.
// The trail also catches a short route that cuts through the table.
function click(g: Play, from: Point, to: Point, maxRatio = 2) {
  place(g, from)
  const hit = g.press(to)
  assert(hit && typeof hit === 'object' && 'room' in hit, 'Expected open floor')
  g.point(hit, 'dash')
  const trail = [from]
  while (g.hero.path.length && trail.length < 240) {
    tick(g)
    trail.push({ x: g.hero.x, y: g.hero.y })
  }
  assert(distance(g.hero, to) < 1)
  assert(g.hero.travel <= distance(from, to) * maxRatio)
  return trail
}

function bothWays(g: Play, x: number, y0: number, y1: number) {
  const top = { x, y: y0 },
    bottom = { x, y: y1 }
  const down = hold(g, top, 's', Math.ceil(((y1 - y0) * 60) / 175))
  const up = hold(g, bottom, 'w', Math.ceil(((y1 - y0) * 60) / 175))
  assert(down.y >= y1 - 1 && up.y <= y0 + 1)
  assert.equal(down.x, x)
  assert.equal(up.x, x)
}

for (const occupied of [false, true])
  test('pass between whiteboard and chair on either side, occupied=' + occupied, () => {
    const g = game()
    const signs = new Set<number>()
    for (const board of g.plan.items.filter((i) => i.kind === 'presentation')) {
      const wing = g.plan.byProject.get(board.project)!
      const x = wing.rooms.meeting.x
      const side = Math.sign(board.x - x)
      if (signs.has(side)) continue
      signs.add(side)
      if (occupied) {
        const members = staff(board.project, 4).map((p) => ({ ...p, state: 'busy' as const }))
        g.sync(projects, members)
        assert(g.life.meet(board.project))
        for (let i = 0; i < 1800 && [...g.life.staff.values()].some((a) => a.path.length); i++) tick(g)
        assert(
          [...g.life.staff.values()].some(
            (a) => a.visit?.kind === 'meeting' && !a.path.length && a.x === x + side * 18 && a.y === board.y + 6,
          ),
        )
      }
      bothWays(g, x + side * 38, board.y - 24, board.y + 6)
      const inFront = { x: board.x - side * 18, y: board.y + 6 }
      // The floor immediately above an occupied chair is behind the speaker's head.
      const above = { x: x + side * (occupied ? 38 : 22), y: board.y - 24 }
      if (occupied) assert.equal(typeof g.press({ x: x + side * 22, y: above.y }), 'string')
      for (const [from, to] of [
        [inFront, above],
        [above, inFront],
      ]) {
        assert(click(g, from, to, 2.2).every((p) => p.y < board.y + 12))
      }
    }
    assert.equal(signs.size, 2)
  })

function shopItem(g: Play, kind: Item['kind']) {
  return g.plan.items.find((i) => i.kind === kind && !i.project && i.y >= g.plan.shop.y)!
}

test('walk and click through the gap between shop table and sofa', () => {
  const g = game(),
    table = shopItem(g, 'table'),
    sofa = shopItem(g, 'sofa')
  const x = (table.x + table.width / 2 + sofa.x - sofa.width / 2) / 2
  const a = { x, y: sofa.y - 28 },
    b = { x, y: table.y + 10 }
  bothWays(g, x, a.y, b.y)
  click(g, a, b, 1.1)
  click(g, b, a, 1.1)
})

test('paired desk aisle and mirrored sofa-to-wall aisles are usable', () => {
  const g = game()
  const desks = g.plan.items.filter((i) => i.kind === 'desk' && !i.compact)
  const left = desks.find((i) => desks.some((j) => j.x - i.x === 60 && Math.abs(j.y - i.y) <= 8))!
  const right = desks.find((i) => i.x - left.x === 60 && Math.abs(left.y - i.y) <= 8)!
  const mid = left.x + 30
  click(
    g,
    { x: mid - 16, y: Math.min(left.y, right.y) - 30 },
    { x: mid + 14, y: Math.max(left.y, right.y) + 26 },
    1.6,
  )
  const tea = g.plan.wings[0].common.tea
  for (const side of [-1, 1]) {
    const sofa = g.plan.items.find(
      (i) => i.kind === 'sofa' && i.x === tea.x + side * 72 && i.project === tea.host,
    )!
    const x = sofa.x + side * (sofa.width / 2 + 6.5)
    click(g, { x: x - side * 5, y: sofa.y - 24 }, { x, y: sofa.y + 16 }, 1.8)
  }
})

test('solid walls, tabletops and whiteboard still block direct movement', () => {
  const g = game()
  const table = g.plan.items.find((i) => i.kind === 'conference')!
  const { x, y } = table
  const wall = g.plan.byProject.get(table.project)!.y + 216
  assert(hold(g, { x: x + 60, y: wall + 20 }, 'w').y > wall)
  assert(hold(g, { x, y: y + 41 }, 's').y < wall + 160)
  for (const side of [-1, 1]) {
    const stop = hold(g, { x: x + side * 96, y: y - 15 }, side < 0 ? 'a' : 'd')
    assert(Math.abs(stop.x - x) < 120)
  }
  const cross = click(g, { x: x + 60, y: wall + 18 }, { x: x + 60, y: wall - 24 }, 4)
  assert(cross.some((p) => Math.abs(p.x - x) < 26 && Math.abs(p.y - wall) < 12))
  const around = click(g, { x: x - 62, y: y - 20 }, { x: x + 62, y: y - 20 })
  assert(around.every((p) => Math.abs(p.x - x) > 30 || p.y <= y - 22 || p.y >= y - 4))
  const board = g.plan.items.find((i) => i.kind === 'presentation')!
  assert(hold(g, { x: board.x, y: board.y + 8 }, 'w').y > board.y - 4)
  const desk = g.plan.items.find((i) => i.kind === 'desk' && !i.compact)!
  for (const item of [board, desk, table, shopItem(g, 'table')])
    assert(hold(g, { x: item.x, y: item.y - 34 }, 's').y < item.y - 5)
})
