import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Play, type Event } from '../src/world/play'
import { distance } from '../src/world/geometry'
import { sceneScale, wheelSteps } from '../src/world/zoom'
import { addressOf } from '../src/world/address'
import { wingOn } from '../src/world/plan'
import { staff } from './fixtures'

const still = { x: 0, y: 0 }
function game() {
  const g = new Play(() => {})
  g.sync(
    Array.from({ length: 6 }, (_, i) => ({ id: 'team' + i, name: 'room', path: '' })),
    staff('team5', 12),
  )
  assert(g.arrive(addressOf(g.plan, { x: 0, y: 40 })))
  return g
}

test('one wheel notch is one physical pixel, respecting trackpad deltas and browser zoom', () => {
  const steps: number[] = []
  const zoom = wheelSteps((d) => steps.push(d))
  let consumed = false
  function scroll(deltaY: number, timeStamp: number, extra: Partial<WheelEvent> = {}) {
    consumed = false
    zoom({
      deltaX: 0,
      deltaY,
      deltaMode: 0,
      timeStamp,
      preventDefault() {
        consumed = true
      },
      ...extra,
    } as WheelEvent)
    return consumed
  }
  assert(scroll(-120, 1))
  assert(scroll(3, 12, { deltaMode: 1 }))
  assert(!scroll(110, 20, { ctrlKey: true }))
  assert(!scroll(110, 40, { metaKey: true }))
  assert(!scroll(20, 50, { deltaX: 60 }))
  scroll(-50, 55)
  scroll(-22, 90)
  scroll(20, 100)
  scroll(-70, 120)
  scroll(-5, 500)
  scroll(50, 810, { view: { devicePixelRatio: 2 } as Window })
  assert.deepEqual(steps, [1, -1, 1, -1])
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    let scale = sceneScale(1360, 890, dpr)
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 27; i++) {
        const next = sceneScale(1360, 890, dpr, scale + dir / dpr)
        const step = Math.round((next - scale) * dpr)
        assert(step === dir || step === 0)
        assert.equal(next * dpr, Math.round(next * dpr))
        assert(next >= 1 && next <= 890 / 144)
        scale = next
      }
    }
  }
})

test('mouse clicks retarget without losing a frame or resetting stride while the button is down', () => {
  const g = game()
  for (let i = 0; i < 6; i++) {
    const next = g.press({ x: g.hero.x + 165, y: i % 2 ? 49 : 38 })
    assert(next)
    const stride = g.hero.stride
    g.point(next, 'dash')
    assert.equal(g.hero.stride, stride)
    for (let j = 0; j < 5; j++) {
      const before = g.hero.x
      if (j === 2) {
        // Sampling a touch or missing the garden must not kill a mouse route.
        g.press({ x: 0, y: 40 })
        g.point({ x: -90000, y: 400 }, 'dash')
      }
      g.tick(1 / 60, false, still)
      assert(g.hero.x > before + 15)
      assert.equal(g.hero.pose, 'walk')
    }
  }
  const dest = { ...g.hero.path.at(-1)! }
  for (let i = 0; i < 12; i++) g.tick(1 / 60, false, still)
  assert.equal(g.hero.pose, 'stand')
  assert(distance(g.hero, dest) < 0.001)
})

test('a 180-pixel dash finishes quickly and keeps a visible path at 20, 30 and 60 fps', () => {
  for (const rate of [20, 30, 60]) {
    const g = game()
    const goal = { x: 180, y: 40 }
    g.point(goal, 'dash')
    let n = 0
    for (; g.hero.path.length && n < rate; n++) {
      const before = g.hero.x
      g.tick(1 / rate, false, still)
      assert(g.hero.x > before && g.hero.x - before <= 28.0001)
    }
    assert(n >= 6 && n / rate <= 0.35)
    assert(distance(g.hero, goal) < 0.01)
  }
})

test('a redirected dash follows open segments and cannot cross or skip a flight of stairs', () => {
  const g = game()
  const room = wingOn(g.plan, 'team5', 2)!
  g.go(room.rooms.work, 'dash')
  let climbing = 0
  let jumped = false
  for (let i = 0; i < 1200 && g.hero.path.length; i++) {
    const before = { ...g.hero }
    const stair = g.hero.path[0].stair
    if (stair && ++climbing === 4) g.go(room.rooms.study, 'dash')
    const previous = g.hero.travel
    g.tick(i % 4 === 1 ? 0.8 : 1 / 60, false, still)
    if (!stair) {
      assert(g.scene.floor.clear(before, g.hero))
      assert(g.hero.travel - previous <= 28.00001)
    } else assert(g.hero.travel - previous <= 5.41)
    if (g.hero.level !== before.level) {
      assert(stair && g.hero.level === 2)
      jumped = true
    }
  }
  assert(jumped && climbing > 16)
  assert.equal(g.hero.path.length, 0)
  assert(distance(g.hero, room.rooms.study) < 0.01)
})

test('holding a direction while crossing a narrow doorway slides around each post', () => {
  for (const row of [0, 96]) {
    for (const sign of [-1, 1]) {
      const g = game()
      const y = row ? row - 1 : row + 1
      assert(g.arrive(addressOf(g.plan, { x: 0, y })))
      g.keys.add(sign > 0 ? 'd' : 'a')
      for (let i = 0; i < 20; i++) {
        const old = { ...g.hero }
        g.tick(1 / 60, false, still)
        assert(g.scene.floor.free(g.hero))
        assert(g.hero.travel > old.travel, JSON.stringify({ row, sign, x: g.hero.x, y: g.hero.y }))
      }
      assert(g.hero.x * sign > 45)
      assert(g.hero.y >= 9 && g.hero.y < 88)
    }
  }
})

test('the three shop counters serve from the aisle and stop offering an item already in hand', () => {
  const g = game()
  for (const [kind, item] of [
    ['market', 'bun'],
    ['pastry', 'berry'],
    ['produce', 'seed'],
  ]) {
    assert(g.arrive({ project: '', level: 1, room: 'shop', dx: 0, dy: 0 }))
    const stall = g.scene.items.find((o) => o.kind === kind)!
    g.point({ x: stall.x, y: stall.y - 24 }, 'dash')
    for (let i = 0; i < 60; i++) g.tick(1 / 60, false, still)
    assert.equal(g.hero.holding, item)
    assert(g.hero.y >= stall.y + 20)
    assert.notEqual(g.focus, stall)
    const before = g.hero.travel
    g.point({ x: stall.x, y: stall.y - 12 }, 'dash')
    for (let i = 0; i < 25; i++) g.tick(1 / 60, false, still)
    assert.equal(g.hero.travel, before)
    assert.equal(g.hero.holding, item)
  }
})

test('a long journey clears intermediate names and shows the destination on entry', () => {
  const areas: Extract<Event, { type: 'area' }>[] = []
  const g = new Play((e) => {
    if (e.type === 'area') areas.push(e)
  })
  g.sync(
    ['a', 'b'].map((id) => ({ id, name: id, path: '' })),
    [],
  )
  g.tick(1 / 60, false, still)
  g.go({ x: 82, y: -324 }, 'dash')
  for (let i = 0; i < 180 && g.hero.path.length; i++) g.tick(1 / 60, false, still)
  assert.equal(g.location, '花园')
  assert(areas.some((e) => e.passing))
  assert.deepEqual(
    areas.filter((e) => !e.passing).map((e) => e.label),
    ['a · 办公室', '花园'],
  )
})

test('a click wins over a held direction and a fresh direction can interrupt it', () => {
  const g = game()
  g.keys.add('d')
  g.tick(1 / 60, false, still)
  g.point({ x: -100, y: 40 }, 'dash')
  for (let i = 0; i < 2; i++) {
    const x = g.hero.x
    g.tick(1 / 60, false, still)
    assert(g.hero.x < x)
  }
  g.keys.delete('d')
  for (let i = 0; i < 35 && g.hero.path.length; i++) g.tick(1 / 60, false, still)
  assert.equal(g.hero.x, -100)
  assert.equal(g.hero.pose, 'walk')
  g.point({ x: -180, y: 40 }, 'dash')
  g.tick(1 / 60, false, still)
  const last = g.hero.x
  g.keys.add('shift')
  g.keys.add('d')
  g.tick(1 / 60, false, still)
  assert(Math.abs(g.hero.x - last - 245 / 60) < 0.001)
  assert(!g.hero.path.length)
})

test('a colleague clicked during a stride still opens after key release', () => {
  const events: Event[] = []
  const g = new Play((e) => events.push(e))
  g.sync([{ id: 'p', name: 'p', path: '' }], staff('p', 2))
  g.keys.add('arrowright')
  g.tick(1 / 60, false, still)
  g.point('p1', 'dash')
  for (let i = 0; i < 2; i++) g.tick(1 / 60, false, still)
  g.keys.delete('arrowright')
  for (let i = 0; i < 120; i++) g.tick(1 / 60, false, still)
  assert.deepEqual(
    events.filter((e) => e.type === 'person'),
    [{ type: 'person', id: 'p1' }],
  )
})

test('touching a bird or another pet does not cut a shared meal short', () => {
  const g = game()
  const { garden, plan } = g
  const pets = garden.visible(plan, 0)
  garden.touch(
    pets.find((a) => a.kind === 'bird')!,
    g.hero,
    0,
    true,
  )
  const flock = (time: number) => garden.visible(plan, time).filter((a) => a.kind === 'bird')
  assert.equal(flock(2).length, 5)
  garden.touch(flock(2)[2], g.hero, 2)
  assert.equal(flock(3).length, 5)
  garden.touch(
    pets.find((a) => a.kind === 'cat')!,
    g.hero,
    3,
  )
  assert.equal(flock(4).length, 5)
  assert.equal(flock(8).length, 1)
})
