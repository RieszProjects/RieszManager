import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decor } from '../src/art/decor'
import { distance } from '../src/world/geometry'
import { displayName, identity } from '../src/world/identity'
import { Life } from '../src/world/life'
import { layout, sceneAt } from '../src/world/plan'
import { approach, canUse } from '../src/world/navigation'
import { walkingFloors } from '../src/world/travel'
import { staff } from './fixtures'

const projects = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, name: id, path: '' }))

test('six projects get different interiors that survive activity sorting and changes of staff', () => {
  const empty = layout(projects, [])
  const occupied = layout(
    [...projects].reverse(),
    projects.flatMap((p) => staff(p.id, 11)),
    empty,
  )
  const reloaded = layout([...projects].reverse(), [])
  const exhibits = new Set<number>()
  for (const { id } of projects) {
    const original = empty.byProject.get(id)!
    const building = occupied.byProject.get(id)!
    assert.equal(building.seed, original.seed)
    assert.equal(reloaded.byProject.get(id)!.seed, original.seed)
    exhibits.add(building.seed % 6)
    const first = decor(building.seed, 1),
      second = decor(building.seed, 2)
    assert.equal(first.paper, second.paper)
    assert.equal(first.panel, second.panel)
    assert.notEqual(first.painting, first.companion)
    assert.notEqual(first.motif, second.motif)
    const desks = (plan: typeof empty) =>
      plan.items
        .filter((p) => p.project === id && p.kind === 'desk' && p.y < building.y)
        .map((p) => [p.x, p.y, p.width])
    assert.equal(desks(empty).length, 10)
    assert.deepEqual(desks(occupied), desks(empty))
  }
  assert.equal(exhibits.size, projects.length)
})

test('both orientations leave a route to each assigned seat and a clear view of the display', () => {
  const life = new Life()
  life.sync(
    projects,
    projects.flatMap((p) => staff(p.id, 20)),
  )
  const { plan } = life
  const floors = walkingFloors(life)
  for (const seat of plan.seats.values()) {
    const floor = sceneAt(plan, seat.tea).floor
    const path = floor.route(seat.tea, seat.work)
    assert.ok(path.length && distance(path.at(-1)!, seat.work) === 0)
  }
  for (const scene of [plan, ...[...plan.upstairs.values()].flat()]) {
    for (const room of scene.wings) {
      const display = scene.items.find((p) => p.project === room.project.id && p.kind === 'curio')!
      const stop = approach(life, floors, room.rooms.work, display).at(-1)!
      assert.ok(stop && canUse(life, stop, display))
      assert.ok(Math.abs(stop.x - display.x) >= 29 || stop.y - display.y >= 34)
    }
  }
})

test('an intern keeps a name and station through turnover; the parent title is only a label', () => {
  const life = new Life()
  const [owner] = staff('a', 1)
  owner.title = '秋季调研'
  const interns = staff('a', 7).map((p) => ({ ...p, id: 'intern-' + p.id, intern: true, mentor: owner.id }))
  const last = interns.at(-1)!
  const blank = { askEnabled: false }
  life.sync(projects, [owner, ...interns])
  const seat = life.plan.seats.get(last.id)!
  const initial = identity(last, blank)
  assert.equal(identity(owner, blank).name, owner.title)
  for (const p of interns) assert.match(identity(p, blank).name, /^\p{Script=Han}{3,}$/u)
  assert.equal(displayName(last, blank, life.staff), initial.name + '（秋季调研）')
  life.sync(projects, [{ ...owner, title: '冬季调研' }, last])
  assert.deepEqual(life.plan.seats.get(last.id), seat)
  assert.deepEqual(identity(last, blank), initial)
  assert.equal(displayName(last, blank, life.staff), initial.name + '（冬季调研）')
  const local = { ...blank, people: { [last.id]: { ...initial, name: '阿宁' } } }
  assert.equal(displayName(last, local, life.staff), '阿宁（冬季调研）')
  assert.equal(identity(last, local).name, '阿宁')
})

test('translated given names keep their original slot and the parent keeps its title', () => {
  const life = new Life()
  const owner = { ...staff('a', 1)[0], title: 'sample-title' }
  const intern = { ...owner, id: 'intern-421', intern: true, mentor: owner.id }
  life.sync(projects, [owner, intern])
  const profile = { askEnabled: false }
  assert.equal(displayName(intern, profile, life.staff), '远山艾莉娅（sample-title）')
  const saved = { ...identity(intern, profile), name: 'Aria' }
  assert.equal(
    displayName(intern, { ...profile, people: { [intern.id]: saved } }, life.staff),
    'Aria（sample-title）',
  )
})
