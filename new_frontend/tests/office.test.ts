import { test } from "node:test";
import assert from "node:assert/strict";
import { identity } from "../src/avatar";
import { Office, distance, entry, pos } from "../src/world";
import { pathTo, walkable } from "../src/path";

function person(i: number, intern = false, busy = false) {
  return {
    id: "p" + i,
    title: "同事" + i,
    intern,
    busy,
    waiting: false,
    mtime: 0,
    sessionId: "p" + i,
    harness: "codex",
  };
}
function simulate(office: Office, start: number, end: number) {
  for (let t = start; t < end; t += 0.04) office.tick(t, 0.04);
}
test("稳定形象和工位，与更新顺序和忙闲无关", () => {
  const office = new Office();
  const people = Array.from({ length: 1000 }, (_, i) => person(i));
  office.sync(people, 0);
  const seats = office.desks;
  assert.equal(new Set(seats.map((s) => s.x + "," + s.y)).size, 1000);
  office.sync(people.reverse(), 1);
  assert.deepEqual(office.desks, seats);
  for (const p of people) {
    const a = identity(p.id);
    assert.deepEqual(identity(p.id), a);
    assert.equal(a.name.length, 3);
  }
});
test("实习生进门、工作、休息、复工、离开和折返", () => {
  const office = new Office();
  office.sync([], 0);
  const intern = { ...person(1, true, true), mtime: Date.now() / 1000 };
  office.sync([intern], 1);
  const w = office.workers.get(intern.id)!;
  assert.equal(distance(w, entry), 0);
  simulate(office, 1, 8);
  assert.equal(distance(w, w.seat), 0);
  office.sync([{ ...intern, busy: false }], 8);
  simulate(office, 8, 19);
  assert.equal(distance(w, w.rest), 0);
  office.sync([intern], 19);
  simulate(office, 19, 30);
  assert.equal(distance(w, w.seat), 0);
  office.sync([], 30);
  assert.equal(w.leaving, true);
  simulate(office, 30, 31);
  office.sync([intern], 31);
  assert.equal(w.leaving, false);
  simulate(office, 31, 38);
  assert.equal(distance(w, w.seat), 0);
  office.sync([], 38);
  simulate(office, 38, 47);
  assert.equal(distance(w, entry), 0);
  assert.equal(office.workers.size, 0);
  assert.equal(office.desks.length, 0);
});
test("扩建和回收实习工位不会影响主办公室", () => {
  const office = new Office();
  office.sync([person(0), ...Array.from({ length: 50 }, (_, i) => person(i + 1, true, true))], 0);
  assert.equal(office.workers.size, 51);
  assert.ok(office.bottom.studio > 1800);
  const limit = office.bottom.office;
  office.sync([person(0)], 1);
  simulate(office, 1, 25);
  assert.equal(office.bottom.office, limit);
  assert.ok(office.bottom.studio < 400);
});
test("从过道到各排的路径不穿过工位", () => {
  const office = new Office();
  office.sync(
    Array.from({ length: 32 }, (_, i) => person(i)),
    0,
  );
  for (const w of office.workers.values()) {
    const start = pos("office", -246, 42);
    const path = pathTo(office, start, w.seat);
    assert.ok(distance(path.at(-1)!, w.seat) < 10);
    let last = start;
    for (const dest of path) {
      const n = Math.ceil(distance(last, dest) / 2);
      for (let i = 0; i <= n; i++)
        assert.ok(
          walkable(
            office,
            pos("office", last.x + ((dest.x - last.x) * i) / n, last.y + ((dest.y - last.y) * i) / n),
          ),
        );
      last = dest;
    }
  }
});

import { employee, nameTag } from "../src/avatar";
test("员工跟随会话标题，实习生保持姓名，空别名恢复默认", () => {
  const p = person(3);
  const profile = { player: null, staff: {} };
  assert.equal(employee(p, profile).name, p.title);
  assert.equal(employee({ ...p, title: "新标题" }, profile).name, "新标题");
  assert.equal(employee({ ...p, intern: true }, profile).name, identity(p.id).name);
  assert.equal(employee(p, { player: null, staff: { [p.id]: { ...identity(p.id), name: "" } } }).name, p.title);
  assert.equal(nameTag("项目资料归档与核对"), "项目资料归档…");
});
