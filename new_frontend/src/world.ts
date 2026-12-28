import type { Person } from "./feed";
import { hash, type Pose, type Face } from "./avatar";

export const places = { office: "办公室", lounge: "茶水间", studio: "实习室", archive: "仓库", garden: "花园" };
export type Room = keyof typeof places;
export interface Point {
  x: number;
  y: number;
}
export type Spot = Point & { room: Room };
export type Target = Spot & {
  id: string;
  label: string;
  kind: "person" | "object" | "desk" | "door";
  w: number;
  h: number;
};
export type Body = Spot & { face: Face; path: Spot[]; pose: Pose };
export type Worker = Body & {
  data: Person;
  seat: Spot;
  rest: Spot;
  leaving: boolean;
  next: number;
  seed: number;
  meeting?: number;
};
export type Prop = Spot & { tile: number; w: number; h: number; label?: string; id?: string };
export const entry: Spot = { room: "office", x: 0, y: 4 };
export const pos = (room: Room, x: number, y: number): Spot => ({ room, x, y });
export const distance = (a: Spot, b: Spot) => (a.room === b.room ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);
export const lanes = [-246, -102, 102, 246];
export const desk = (intern: boolean, n: number) =>
  pos(intern ? "studio" : "office", lanes[n % 4], 150 + Math.floor(n / 4) * 144);
export const rest = (n: number) => pos("lounge", lanes[n % 4], 160 + Math.floor(n / 4) * 128);
export const fixtures: Prop[] = [];
function prop(room: Room, tile: number, x: number, y: number, w: number, h: number, id?: string, label?: string) {
  fixtures.push({ room, tile, x, y, w, h, id, label });
}
for (const room of ["office", "studio"] as const) {
  prop(room, 3, -318, 23, 62, 69);
  prop(room, 10, 318, 27, 58, 71);
  prop(
    room,
    room === "office" ? 16 : 17,
    -200,
    16,
    68,
    70,
    room === "office" ? "printer" : "water",
    room === "office" ? "打印机" : "饮水机",
  );
  prop(
    room,
    room === "office" ? 11 : 14,
    186,
    22,
    76,
    75,
    room === "office" ? "board" : "globe",
    room === "office" ? "通讯录" : "地球仪",
  );
  prop(room, 15, -68, 15, 29, 64);
  prop(room, 15, 68, 15, 29, 64);
}
prop("lounge", 6, -218, 23, 96, 85, "coffee", "咖啡机");
prop("lounge", 17, 170, 20, 69, 73, "water", "饮水机");
prop("lounge", 3, 282, 27, 69, 68);
prop("lounge", 4, -315, 22, 77, 85);
prop("archive", 12, 0, 143, 86, 88, "files", "查阅文件");
for (const k of [-1, 1]) {
  prop("archive", 4, 260 * k, 18, 104, 110, "files", "查阅文件");
  prop("archive", 14, 142 * k, 18, 51, 66, "globe", "地球仪");
  for (const y of [114, 248])
    for (const x of [174, 278])
      prop(
        "archive",
        [13, 21, 22, 23][Number(x === 174) + 2 * Number(y === 114)],
        k * x,
        y,
        101,
        100,
        "files",
        "查阅文件",
      );
}
export const exits: Record<Room, Room[]> = {
  office: ["garden", "lounge", "studio"],
  studio: ["office", "archive"],
  lounge: ["office"],
  garden: ["office"],
  archive: ["office", "studio"],
};
export function doors(room: Room): Target[] {
  return exits[room].map((dest, i) => ({
    room,
    id: dest,
    kind: "door",
    label: places[dest],
    x: i === 0 ? 0 : i === 1 ? -320 : 320,
    y: i === 0 ? 8 : 56,
    w: 78,
    h: 62,
  }));
}
export function motion(body: Body, dt: number, speed: number) {
  const aim = body.path[0];
  if (!aim) return false;
  const d = distance(body, aim);
  if (d === Infinity || d <= dt * speed) {
    body.x = aim.x;
    body.y = aim.y;
    body.room = aim.room;
    body.path.shift();
  } else {
    const dx = aim.x - body.x,
      dy = aim.y - body.y;
    body.face = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? "front" : "back") : dx > 0 ? "right" : "left";
    body.x += (dx * speed * dt) / d;
    body.y += (dy * speed * dt) / d;
  }
  return true;
}

// The main aisle and the clear cross aisles in front of each row are shared
// by every desk, regardless of how far the office grows.
export function way(from: Spot, to: Spot): Spot[] {
  const points: Spot[] = [];
  const at = (room: Room, x: number, y: number) => {
    points.push(pos(room, x, y));
  };
  const aisle = (p: Spot) => (lanes.includes(p.x) && p.y >= 145 ? p.y + 30 : p.y);
  if (aisle(from) !== from.y) at(from.room, from.x, aisle(from));
  if (from.room !== to.room) {
    const side = (r: Room) => (r === "lounge" ? -322 : 322);
    at(from.room, 0, aisle(from));
    if (from.room !== "office") {
      at(from.room, 0, 5);
      at("office", side(from.room), 52);
    }
    if (to.room !== "office") {
      if (from.room === "office") at("office", 0, 52);
      at("office", side(to.room), 52);
      at(to.room, 0, 5);
    } else {
      at("office", 0, 52);
    }
  } else if (Math.abs(from.y - to.y) > 12) {
    at(from.room, 0, aisle(from));
  }
  at(to.room, 0, aisle(to));
  at(to.room, to.x, aisle(to));
  if (aisle(to) !== to.y) at(to.room, to.x, to.y);
  if (from.room === to.room && Math.abs(from.y - to.y) <= 12) return points.slice(-1);
  return points;
}

function free(slots: Set<number>) {
  let i = 0;
  while (slots.has(i)) i++;
  slots.add(i);
  return i;
}
export class Office {
  workers = new Map<string, Worker>();
  desks: Prop[] = [];
  occupied = { office: new Set<number>(), studio: new Set<number>() };
  bottom: Record<Room, number> = { office: 320, lounge: 320, studio: 320, archive: 320, garden: 313 };
  private initialized = false;
  private opened = Date.now() / 1000;
  private nextMeeting = 10;
  private seats = new Map<string, [number, number]>();

  sync(list: Person[], t: number) {
    const present = new Set(list.map((p) => p.id));
    const main = new Set<number>(),
      interns = new Set<number>(),
      lounge = new Set<number>();
    for (const [id, w] of this.workers) {
      if (!present.has(id) && !w.leaving) {
        if (!w.data.intern) {
          this.workers.delete(id);
          this.seats.delete(id);
          continue;
        }
        w.path = way(w, entry);
        w.leaving = true;
        w.meeting = undefined;
      }
      const [slot, chair] = this.seats.get(id)!;
      (w.data.intern ? interns : main).add(slot);
      lounge.add(chair);
    }
    for (const data of list) {
      const { id, busy, intern } = data;
      const prev = this.workers.get(id);
      if (prev) {
        if (prev.leaving || busy !== prev.data.busy) {
          prev.leaving = false;
          prev.meeting = undefined;
          prev.path = way(prev, busy ? prev.seat : prev.rest);
          prev.next = t + 12;
        }
        prev.data = data;
        continue;
      }
      const slot = free(intern ? interns : main),
        chair = free(lounge);
      this.seats.set(id, [slot, chair]);
      const seat = desk(intern, slot),
        couch = rest(chair);
      const dest = busy ? seat : couch;
      const arriving = this.initialized && intern && (t >= 3 || data.mtime >= this.opened);
      const seed = hash(id);
      this.workers.set(id, {
        ...(arriving ? entry : dest),
        seat,
        rest: couch,
        data,
        leaving: false,
        seed,
        path: arriving ? way(entry, dest) : [],
        next: t + 4 + (seed % 13),
        pose: "idle",
        face: "front",
      });
    }
    this.initialized = true;
    this.layout();
  }

  private layout() {
    this.desks = [];
    this.occupied.office.clear();
    this.occupied.studio.clear();
    this.bottom.office = this.bottom.studio = 240;
    this.bottom.lounge = 320;
    for (const w of this.workers.values()) {
      const { room, x, y } = w.seat;
      this.occupied[w.data.intern ? "studio" : "office"].add(this.seats.get(w.data.id)![0]);
      this.bottom[room] = Math.max(this.bottom[room], y + 206);
      this.bottom.lounge = Math.max(this.bottom.lounge, w.rest.y + 64);
      this.desks.push({
        room,
        x,
        y: y - 19,
        tile: [0, 1, 18, 19][(this.seats.get(w.data.id)![0] + Math.floor(this.seats.get(w.data.id)![0] / 4)) % 4],
        w: 108,
        h: 91,
        id: w.data.id,
      });
    }
  }

  // Small groups occasionally exchange papers. Meetings are purely visual.
  private gather(t: number) {
    this.nextMeeting = t + 36;
    for (const room of ["office", "studio"] as const) {
      const y = this.bottom[room] - 52;
      const members = [...this.workers.values()].filter(
        (w) =>
          w.room === room &&
          w.data.busy &&
          !w.data.waiting &&
          !w.leaving &&
          !w.path.length &&
          distance(w, w.seat) < 1,
      );
      if (members.length < 2) continue;
      const first = Math.floor((t / 36) * 5) % members.length;
      for (let i = 0; i < Math.min(3, members.length); i++) {
        const w = members[(first + i) % members.length];
        const dest = pos(room, [100, 246, 173][i], y + (i === 2 ? 22 : -72));
        w.path = way(w, dest);
        w.meeting = i;
        w.next = t + 12 + Math.abs(w.y - y) / 130;
      }
    }
  }
  tick(t: number, dt: number) {
    if (t >= this.nextMeeting) this.gather(t);
    let changed = false;
    for (const [id, w] of this.workers) {
      if (motion(w, dt, Math.min(780, 165 + Math.abs(w.path[0]?.y - w.y || 0) * 0.4))) {
        w.pose = w.meeting !== undefined ? "papers" : "walk";
        continue;
      }
      if (w.leaving) {
        this.seats.delete(id);
        this.workers.delete(id);
        changed = true;
        continue;
      }
      const { busy, waiting } = w.data;
      const atHome = distance(w, busy ? w.seat : w.rest) < 1;
      if (w.meeting !== undefined) {
        if (t < w.next && !waiting) {
          w.pose = Math.floor(t + w.meeting) % 3 === 0 ? "papers" : "talk";
          w.face = w.meeting === 0 ? "right" : w.meeting === 1 ? "left" : "back";
          continue;
        }
        w.meeting = undefined;
        w.path = way(w, w.seat);
        w.next = t + 16;
        continue;
      }
      const phase = (Math.floor(t / 4) + w.seed) % 7;
      w.pose = busy
        ? waiting
          ? "wait"
          : atHome
            ? "type"
            : phase === 1
              ? "papers"
              : "talk"
        : atHome
          ? "rest"
          : phase < 3
            ? "coffee"
            : "talk";
      w.face = w.pose === "type" ? "back" : w.pose === "talk" ? (w.x < 0 ? "right" : "left") : "front";
      if (t < w.next || waiting) continue;
      if (!atHome) {
        w.path = way(w, busy ? w.seat : w.rest);
        w.next = t + 14 + (w.seed % 23);
      } else {
        const side = Math.sign(w.x);
        const target = pos(w.room, side * 53, w.y + 25);
        if (w.seed % 4 === 0 && w.y < 340) {
          const machine = w.room === "lounge" ? -218 : -200;
          w.path = way(w, pos(w.room, machine, 53));
        } else if (
          ![...this.workers.values()].some(
            (other) => other !== w && distance(other.path.at(-1) ?? other, target) < 60,
          )
        ) {
          w.path = [pos(w.room, w.x, w.y + 30), pos(w.room, target.x, w.y + 30), target];
        }
        w.next = t + 5 + (w.seed % 3);
      }
    }
    if (changed) this.layout();
  }
}
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
