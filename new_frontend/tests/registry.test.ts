import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project } from '../src/data'
import { crest } from '../src/art/insignia'
import { glyphs } from '../src/art/glyphs'
import { allot } from '../src/world/campus'
import { layout } from '../src/world/plan'
import { Play } from '../src/world/play'
import { readAssignments, identities, Register, workshops } from '../src/world/register'
import type { Wing } from '../src/world/plan'
import { staff } from './fixtures'

const project = (i: number): Project => ({ id: 'unit-' + i, name: '同名项目', path: '/sample/' + i })
const sample = Array.from({ length: 19 }, (_, i) => project(i))
const room = (w: Wing) => [w.project.id, w.lot.index, w.seed, w.badge, w.theme]
const desks = (g: Play) =>
  Array.from(g.plan.seats, ([id, s]) => [id, s.project, s.level, s.slot, s.internSlot]).sort()

// Render the actual badge, including outlines and all overlaps. A unique
// serial number alone cannot prove that two visible seals differ.
function print(badge: number) {
  const image = Array<string>(21 * 21).fill('')
  crest(
    (ink, x, y, w = 1, h = 1) => {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) image[(y + j) * 21 + x + i] = ink
    },
    10,
    10,
    badge,
  )
  return image.join(',')
}

test('individual silhouettes precede colour variations, with no identical rendered badges', () => {
  // Include the first extensions beyond the standard enamel and rim combinations.
  const projects = Array.from({ length: 4096 }, (_, i) => project(i))
  const ids = identities(projects)
  const badges = Array.from(ids.values(), (v) => v.badge)
  assert.equal(new Set(badges.slice(0, glyphs.length).map((b) => b % glyphs.length)).size, glyphs.length)
  assert.equal(new Set(badges.map(print)).size, projects.length)
  const counts = workshops.map((_, i) => Array.from(ids.values()).filter((w) => w.theme === i).length)
  assert(Math.max(...counts) - Math.min(...counts) <= 1)
  assert.deepEqual(ids, identities(projects.reverse()))
})

test('projects keep their identities and rooms after growth, a vacancy, renaming and reloading', () => {
  const memory = new Map<string, string>()
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => memory.get(k) ?? null,
        setItem: (k: string, v: string) => memory.set(k, v),
      },
    })
    const register = new Register('visitor-1')
    const g = new Play(() => {})
    const original = sample.slice(0, 3)
    const workers = staff(original[0].id, 13)
    const trainee = { ...workers[0], id: 'apprentice', intern: true, mentor: workers[12].id }
    const people = [...workers, trainee]
    g.sync(original, people, register)
    const oldRooms = g.plan.wings.map(room)
    const oldDesks = desks(g)
    g.sync(sample.slice().reverse(), people.slice().reverse(), register)
    assert.deepEqual(g.plan.wings.slice(0, 3).map(room), oldRooms)
    assert.deepEqual(desks(g), oldDesks)
    const renamed = sample.map((p) => ({ ...p, name: '新名称' }))
    g.sync(renamed.slice(1), [], register)
    g.sync(renamed.slice(1).concat(project(500)), [], register)
    const all = renamed.concat(project(500))
    g.sync(all, people, register)
    const current = g.plan.byProject.get(original[0].id)!
    assert.equal(current.badge, oldRooms[0][3])
    assert.equal(current.theme, oldRooms[0][4])
    assert.equal(current.project.name, '新名称')
    assert.equal(new Set(g.plan.wings.map((w) => w.lot.index)).size, all.length)
    assert.equal(new Set(g.plan.wings.map((w) => w.badge)).size, all.length)
    const next = new Play(() => {})
    const saved = new Register('visitor-1')
    next.sync(all.slice().reverse(), workers.slice().reverse(), saved)
    next.sync(all, people.slice().reverse(), saved)
    assert.deepEqual(next.plan.wings.map(room).sort(), g.plan.wings.map(room).sort())
    assert.deepEqual(desks(next), oldDesks)
    assert.equal(next.plan.seats.get(trainee.id)?.level, 2)
    assert.equal(new Register('visitor-2').saved.offices.size, 0)
    assert(![...memory.values()].join('').includes('新名称'))
    assert(![...memory.values()].join('').includes('/sample/'))
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('broken records and a browser without storage still allow a new office to open', () => {
  assert(!readAssignments('[]'))
  assert(!readAssignments('{'))
  const rows = readAssignments(
    JSON.stringify({
      buildings: [
        ['a', -1, 2, 12, 0],
        ['b', 1, 13, 12, 0],
        ['c', 1, 15, 78, 1],
        ['d', 4, 99, 12, 2],
        ['e', 5, 23, 14, 11],
      ],
      stations: [
        ['closed', 'lost', 1, 0],
        ['overflow', 'b', 1e10, 0],
        ['correct', 'b', 1, 8],
      ],
    }),
  )
  assert.deepEqual([...rows!.offices.keys()], ['b'])
  assert.deepEqual([...rows!.seats.keys()], ['correct'])
  const g = new Play(() => {})
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('Storage disabled')
      },
    })
    g.sync(sample, [], new Register('storage-disabled'))
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
  assert.equal(g.plan.wings.length, sample.length)
})

test('cold registration is independent of fetch order and a live lot beats a stale claim', () => {
  const plan = layout(sample, [])
  const reversed = layout(sample.slice().reverse(), [])
  assert.deepEqual(plan.wings.map(room).sort(), reversed.wings.map(room).sort())
  const duplicate = readAssignments(JSON.stringify({ buildings: [[sample[1].id, 0, 21, 4, 2]], stations: [] }))
  const previous = layout([sample[0]], [])
  const lots = allot(sample.slice().reverse(), previous, duplicate)
  assert.equal(lots.at(-1)?.index, 0)
  assert.equal(new Set(lots.map((l) => l.index)).size, sample.length)
})
