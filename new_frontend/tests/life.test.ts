import { sceneAt } from '../src/world/plan'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Person } from '../src/data'
import { distance } from '../src/world/geometry'
import { Life } from '../src/world/life'

const projects = [{ id: 'a', name: '甲', path: '' }]
function roster(count: number, state: Person['state']): Person[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    session: String(i),
    project: 'a',
    intern: i % 4 === 0,
    state,
    title: '',
    harness: '',
    model: '',
    effort: '',
    cwd: '',
    access: '',
    excerpt: '',
  }))
}

test('workers enter through the doorway and clear the painted tabletops on both legs of a break', () => {
  for (const count of [4, 15]) {
    const life = new Life()
    life.sync(projects, roster(count, 'waiting'))
    const { items, seats } = life.plan
    const tables = items.filter((p) => p.kind === 'table')
    for (const state of ['idle', 'waiting'] as const) {
      life.sync(projects, roster(count, state))
      for (let frame = 0; frame < 1500; frame++) {
        life.tick(1 / 60)
        for (const a of life.staff.values()) {
          assert.ok(sceneAt(life.plan, a).floor.free(a))
          if (Math.abs(a.y - 96) < 24) assert.equal(a.x, 168)
          for (const t of tables) if (a.y >= t.y - 22 && a.y < t.y) assert.ok(Math.abs(a.x - t.x) >= t.width / 2 + 5)
        }
      }
      for (const [id, seat] of seats)
        assert.equal(distance(life.staff.get(id)!, state === 'idle' ? seat.tea : seat.work), 0)
    }
  }
})
