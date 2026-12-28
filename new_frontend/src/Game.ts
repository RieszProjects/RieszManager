import type { Profile } from "./avatar";
import type { Person } from "./feed";
import { camera, paint, scenery } from "./scene";
import { clamp, motion, distance, Office, pos, type Body, type Room, type Target, type Spot } from "./world";
import { PIXELS } from "./actors";
import { cue } from "./sound";
import { pathTo, walkable } from "./path";

export interface Events {
  ready: () => void;
  room: (r: Room) => void;
  near: (target?: Target) => void;
  interact: (target: Target) => void;
  note: (text: string) => void;
}

const isMove = (code: string) => /^Key[WASD]$|^Arrow/.test(code);
export class Game {
  world = new Office();
  player: Body = { ...pos("office", 0, 114), pose: "idle", face: "front", path: [] };
  paused = false;
  boost = 0;
  private time = 0;
  private stepAt = 0;
  private last = 0;
  private frame = 0;
  private keys = new Set<string>();
  private targets: Target[] = [];
  private focus?: Target;
  private hover = "";
  private aim?: Target;
  private camera = camera(1, 1, this.player, 1);
  private art?: Awaited<ReturnType<typeof scenery>>;
  private c: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  private emit: Events;
  profile: Profile;
  private resize: ResizeObserver;
  private closed = false;
  private shown = false;
  private stick?: { id: number; x: number; y: number; dx: number; dy: number };
  constructor(canvas: HTMLCanvasElement, profile: Profile, events: Events) {
    this.canvas = canvas;
    this.c = canvas.getContext("2d", { alpha: false })!;
    this.emit = events;
    this.profile = profile;
    this.resize = new ResizeObserver(() => {
      const view = camera(canvas.clientWidth, canvas.clientHeight, this.player, 1);
      canvas.width = Math.round(view.w * PIXELS);
      canvas.height = Math.round(view.h * PIXELS);
    });
    this.resize.observe(canvas);
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointercancel", this.clear);
    window.addEventListener("keydown", this.keydown);
    window.addEventListener("keyup", this.keyup);
    window.addEventListener("blur", this.clear);
    scenery()
      .then((art) => {
        if (!this.closed) {
          this.art = art;
          this.frame = requestAnimationFrame(this.draw);
        }
      })
      .catch(() => events.note("场景加载失败，请刷新页面"));
  }
  sync(people: Person[]) {
    this.world.sync(people, this.time);
  }
  stop() {
    this.closed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.canvas.removeEventListener("pointerdown", this.down);
    this.canvas.removeEventListener("pointermove", this.move);
    this.canvas.removeEventListener("pointerup", this.up);
    this.canvas.removeEventListener("pointercancel", this.clear);
    window.removeEventListener("keydown", this.keydown);
    window.removeEventListener("keyup", this.keyup);
    window.removeEventListener("blur", this.clear);
  }
  private clear = () => {
    this.stick = undefined;
    this.keys.clear();
  };
  private keydown = (e: KeyboardEvent) => {
    if (this.paused || e.altKey || e.metaKey || e.ctrlKey) return;
    if (isMove(e.code) || e.code.startsWith("Shift")) {
      e.preventDefault();
      this.keys.add(e.code);
    }
    if ((e.code === "KeyE" || e.code === "Space") && !e.repeat) {
      e.preventDefault();
      this.use();
    }
  };
  private keyup = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private point(e: PointerEvent) {
    const v = this.camera;
    return pos(this.player.room, e.offsetX / v.scale + v.x, e.offsetY / v.scale + v.y);
  }
  private hit(s: Spot) {
    return this.targets
      .filter((o) => Math.abs(o.x - s.x) <= o.w / 2 && s.y >= o.y - o.h - 8 && s.y <= o.y + 20)
      .sort((a, b) => Number(b.kind === "person") - Number(a.kind === "person") || b.y - a.y)[0];
  }
  private down = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || this.paused) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.stick = { id: e.pointerId, x: e.offsetX, y: e.offsetY, dx: 0, dy: 0 };
  };
  private move = (e: PointerEvent) => {
    if (this.stick?.id === e.pointerId) {
      this.stick.dx = e.offsetX - this.stick.x;
      this.stick.dy = e.offsetY - this.stick.y;
    } else if (e.pointerType === "mouse") {
      this.hover = this.hit(this.point(e))?.id || "";
      this.canvas.style.cursor = this.hover ? "pointer" : "crosshair";
    }
  };
  private up = (e: PointerEvent) => {
    if (this.stick?.id !== e.pointerId) return;
    const { dx, dy } = this.stick;
    this.stick = undefined;
    if (Math.hypot(dx, dy) > 9 || this.paused) return;
    const s = this.point(e);
    const hit = this.hit(s);
    if (hit?.kind === "desk" || hit?.kind === "person") {
      this.find(hit.id);
      return;
    }
    if (hit && distance(this.player, hit) < 67) {
      this.use(hit);
      return;
    }
    this.aim = hit;
    const aim = hit ? pos(s.room, hit.x, hit.y + 20) : s;
    this.player.path = pathTo(this.world, this.player, aim);
  };
  use(hit = this.focus) {
    if (!hit || this.paused) return;
    this.aim = undefined;
    this.player.path = [];
    if (hit.kind === "door") this.enter(hit.id as Room);
    else if (hit.kind === "desk") this.find(hit.id);
    else this.emit.interact(hit);
  }
  enter(room: Room) {
    cue("door");
    this.clear();
    this.aim = undefined;
    this.hover = "";
    this.targets = [];
    this.player = {
      ...pos(room, 0, room === "garden" ? 100 : room === "archive" ? 192 : 116),
      pose: "idle",
      path: [],
      face: "front",
    };
    this.emit.room(room);
    this.focus = undefined;
    this.emit.near();
  }
  find(id: string) {
    const w = this.world.workers.get(id);
    if (!w || w.leaving) {
      this.emit.note("这位同事已下班");
      return;
    }
    if (w.room !== this.player.room) this.enter(w.room);
    if (distance(w, this.player) > 470) {
      Object.assign(this.player, { x: 0, y: w.y });
    }
    this.aim = { ...pos(w.room, w.x, w.y), id, kind: "person", label: "", w: 42, h: 76 };
    const dx = w.x > 0 ? -51 : 51;
    const goal = pos(w.room, w.x + dx, w.y + 12);
    this.player.path = pathTo(this.world, this.player, goal);
  }
  private walk(dt: number) {
    const p = this.player,
      keys = this.keys;
    const axis = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    let dx = axis("KeyD", "ArrowRight") - axis("KeyA", "ArrowLeft");
    let dy = axis("KeyS", "ArrowDown") - axis("KeyW", "ArrowUp");
    if (this.stick && Math.hypot(this.stick.dx, this.stick.dy) > 9) ({ dx, dy } = this.stick);
    const speed = this.boost > 0 || keys.has("ShiftLeft") || keys.has("ShiftRight") ? 290 : 185;
    if (dx || dy) {
      this.aim = undefined;
      p.path = [];
      const d = Math.hypot(dx, dy);
      p.face = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? "front" : "back") : dx > 0 ? "right" : "left";
      p.pose = "walk";
      for (const key of ["x", "y"] as const) {
        const n = p[key] + ((key === "x" ? dx : dy) / d) * speed * dt;
        if (walkable(this.world, { ...p, [key]: n })) p[key] = n;
      }
    } else if (motion(p, dt, speed * 1.2)) p.pose = "walk";
    else {
      p.pose = "idle";
      if (this.aim && !this.paused) {
        const target = this.targets.find(
          (a) => a.kind === this.aim!.kind && a.id === this.aim!.id && distance(a, this.aim!) < 85,
        );
        const old = this.aim;
        this.aim = undefined;
        if (target && distance(p, target) < 72) {
          if (target.kind === "person") p.face = target.x > p.x ? "right" : "left";
          this.use(target);
        } else if (old.kind === "person") this.find(old.id);
      }
    }
    if (p.pose === "walk" && this.time >= this.stepAt) {
      cue("step");
      this.stepAt = this.time + 0.29;
    }
    p.y = Math.min(p.y, this.world.bottom[p.room]);
  }
  private draw = (stamp: number) => {
    this.frame = requestAnimationFrame(this.draw);
    if (stamp - this.last < 1000 / 50) return;
    const dt = clamp((stamp - this.last) / 1000, 0, 0.12);
    this.last = stamp;
    const { canvas, c, player: p } = this;
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    this.time += dt;
    this.boost = Math.max(0, this.boost - dt);
    this.world.tick(this.time, dt);
    if (this.paused && this.shown) {
      this.clear();
      return;
    }
    for (let left = dt; left > 0; left -= 0.04) this.walk(Math.min(left, 0.04));
    const v = (this.camera = camera(canvas.clientWidth, canvas.clientHeight, p, 1));
    const dpr = canvas.width / canvas.clientWidth,
      k = PIXELS;
    c.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
    this.targets = paint(c, this.art!, v, this.world, p, this.profile, this.time, this.hover);
    if (!this.shown) {
      this.shown = true;
      this.emit.ready();
    }
    const s = this.stick;
    if (s && Math.hypot(s.dx, s.dy) > 9) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#133a3699";
      c.beginPath();
      c.arc(s.x, s.y, 36, 0, Math.PI * 2);
      c.fill();
      const f = 32 / Math.max(32, Math.hypot(s.dx, s.dy));
      c.fillStyle = "#fff4d9df";
      c.beginPath();
      c.arc(s.x + f * s.dx, s.y + f * s.dy, 15, 0, Math.PI * 2);
      c.fill();
    }
    const next = this.targets
      .filter((a) => distance(a, p) < 60)
      .sort(
        (a, b) => (a.kind === "desk" ? 100 : 0) - (b.kind === "desk" ? 100 : 0) || distance(a, p) - distance(b, p),
      )[0];
    if (next?.id !== this.focus?.id || next?.kind !== this.focus?.kind || next?.label !== this.focus?.label) {
      this.focus = next;
      this.emit.near(next);
    }
  };
}
