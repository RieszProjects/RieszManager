import { HEIGHT, portrait, costumes } from "./actors";
import { employee, nameTag, type Avatar, type Profile } from "./avatar";
import {
  clamp,
  doors,
  fixtures,
  pos,
  type Body,
  type Office,
  type Prop,
  type Room,
  type Target,
  type Worker,
} from "./world";

type Ctx = CanvasRenderingContext2D;
export async function scenery() {
  const load = async (file: string) => {
    const image = new Image();
    image.src = "/" + file;
    await image.decode();
    return image;
  };
  const [office, props, garden, studio, lounge, archive, grove, objects] = await Promise.all(
    [
      "hall.webp",
      "fixtures.webp",
      "courtyard.webp",
      "studio.webp",
      "lounge.webp",
      "archive.webp",
      "grove.webp",
      "objects.webp",
    ].map(load),
  );
  await costumes;
  return { office, props, garden, studio, lounge, archive, grove, objects };
}
type Art = Awaited<ReturnType<typeof scenery>>;
export function camera(width: number, height: number, p: Body, zoom: number) {
  const scale = Math.max(width / 728, height / 505) * zoom;
  const w = width / scale,
    h = height / scale;
  const x = clamp(p.x, Math.min(0, w / 2 - 360), Math.max(0, 360 - w / 2));
  const y =
    p.room === "garden"
      ? clamp(p.y - h * 0.15, -180 + h / 2, 327 - h / 2)
      : Math.max(-180 + h / 2, p.y - h * 0.11);
  return { x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h, scale };
}
type Camera = ReturnType<typeof camera>;
function shadow(c: Ctx, x: number, y: number, w: number, h: number) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const radial = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  radial.addColorStop(0, "#34190973");
  radial.addColorStop(0.68, "#34190944");
  radial.addColorStop(1, "#34190900");
  c.fillStyle = radial;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}
function label(
  c: Ctx,
  x: number,
  y: number,
  text: string,
  style: "wood" | "staff" | "intern" | "alert" | "plain",
) {
  c.save();
  const wood = style === "wood";
  c.font = (wood ? "bold 11px" : "bold 10px") + " sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const w = Math.ceil(c.measureText(text).width / 2) + 7;
  c.fillStyle = wood
    ? "#5e3621"
    : style === "intern"
      ? "#354965"
      : style === "alert"
        ? "#a03e21"
        : style === "plain"
          ? "#593b26ac"
          : "#164939";
  c.strokeStyle = wood ? "#f7cc7c" : "#fff0bdca";
  c.lineWidth = wood ? 1.5 : 0.8;
  c.beginPath();
  c.roundRect(x - w, y - 9, w * 2, 18, wood ? 3 : 6);
  c.fill();
  c.stroke();
  c.fillStyle = "#fff8da";
  c.fillText(text, x, y + 0.6);
  c.restore();
}

function prop(c: Ctx, im: HTMLImageElement, p: Prop) {
  const { x, y, w, h, tile } = p;
  shadow(c, x + 2, y - 3, w * 0.46, h * 0.09);
  const n = im.width / 4;
  c.drawImage(
    im,
    Math.round((tile % 4) * n),
    Math.round(Math.floor((tile % 16) / 4) * n),
    Math.floor(n),
    Math.floor(n),
    Math.round(x - w / 2),
    y - h,
    w,
    h,
  );
}

function background(c: Ctx, art: Art, v: Camera, room: Room, t: number) {
  const garden = room === "garden";
  if (garden) {
    c.drawImage(art.garden, -375, -223, 750, 550);
  } else {
    const img = art[room];
    const line = { office: 0.66, lounge: 0.698, studio: 0.68, archive: 0.68 }[room];
    // Keep the round clock, doors and arches at their original aspect ratio.
    const width = Math.round((180 * img.width) / (img.height * line));
    for (const direction of [-1, 0, 1]) {
      c.save();
      c.translate(direction * width, 0);
      if (direction) c.scale(-1, 1);
      c.drawImage(img, 0, 0, img.width, img.height * line, -width / 2, -180, width, 180);
      c.restore();
    }
    c.drawImage(img, 0, img.height * line, img.width, img.height * (1 - line), -375, 0, 750, 122);
    for (let y = 122 + Math.max(0, Math.floor((v.y - 122) / 108)) * 108; y < v.y + v.h; y += 108)
      c.drawImage(img, 0, img.height * 0.76, img.width, img.height * 0.24, -375, y, 750, 108);
    const colors = { office: "#326459", lounge: "#a45232", studio: "#435776", archive: "#7e4335" };
    c.fillStyle = "#502d1a88";
    c.fillRect(-48, 2, 96, v.y + v.h);
    c.fillStyle = colors[room];
    c.fillRect(-46, 2, 92, v.y + v.h);
    c.fillStyle = "#f6cc86ab";
    for (const side of [-1, 1]) {
      c.fillRect(41 * side, 3, 2, v.y + v.h);
      c.fillRect(38 * side, 3, 1, v.y + v.h);
    }
    c.strokeStyle = "#ffe09e77";
    for (let i = Math.max(30, Math.floor(v.y / 60) * 60 - 30); i < v.y + v.h + 20; i += 60) {
      c.save();
      c.translate(0, i);
      c.rotate(Math.PI / 4);
      c.strokeRect(-14, -14, 28, 28);
      c.strokeRect(-11, -11, 22, 22);
      c.fillRect(-3, -3, 6, 6);
      c.restore();
    }
  }
  for (let i = 0; i < 54; i++) {
    const x = Math.sin(i * 772) * 346 + Math.sin(t * 0.6 + i) * 9;
    const y = ((i * 127 + 4200 - (garden ? -1 : 1) * t * (5 + (i % 5))) % 550) - 170;
    c.fillStyle = garden ? "#ffeaabcc" : "#fffdbec7";
    c.fillRect(x, y, garden ? 3 : 1.3, 1.6);
  }
}

export function pets(t: number): Target[] {
  return [
    {
      ...pos("garden", -92 + Math.sin(t * 0.46) * 38, 124 + Math.cos(t * 0.72) * 15),
      id: "cat",
      kind: "object",
      w: 52,
      h: 44,
      label: "橘猫",
    },
    {
      ...pos("garden", 91 + Math.cos(t * 0.72) * 31, 187 + Math.sin(t) * 21),
      id: "bunny",
      kind: "object",
      w: 46,
      h: 46,
      label: "白兔",
    },
  ];
}
function sprite(c: Ctx, art: Art, index: number, x: number, y: number, width: number, height: number) {
  const top = [0, 134, 272, 426],
    row = Math.floor(index / 4),
    k = art.grove.width / 640;
  c.drawImage(
    art.grove,
    (index % 4) * 160 * k,
    top[row] * k,
    160 * k,
    (top[row + 1] - top[row]) * k,
    Math.round(x - width / 2),
    Math.round(y - height),
    width,
    height,
  );
}

function pet(c: Ctx, art: Art, p: Target, t: number) {
  const cat = p.id === "cat";
  const speed = cat ? Math.cos(t * 0.46) : -Math.sin(t * 0.72);
  const walking = Math.abs(speed) > 0.56;
  const frame = walking ? 2 + (Math.floor(t * 5) % 2) : Math.floor(t * 2) % 2;
  shadow(c, p.x, p.y + 2, 15, 5);
  c.save();
  c.translate(p.x, p.y + 3);
  if (walking && speed < 0) c.scale(-1, 1);
  sprite(c, art, (cat ? 0 : 4) + frame, 0, !cat && frame === 2 ? -4 : 0, cat ? 30 : 23, cat ? 25 : 21);
  c.restore();
}

function deskChair(d: Prop): Prop {
  return { ...d, tile: 2, y: d.y + 9, w: 50, h: 54 };
}
function drawBody(c: Ctx, w: Body, a: Avatar, t: number, player = false) {
  shadow(c, w.x, w.y, 15, 4.5);
  if (player) {
    c.strokeStyle = "#fff1a1";
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(w.x, w.y, 22, 8, 0, 0, Math.PI * 2);
    c.stroke();
  }
  portrait(c, a, w.x, w.y, HEIGHT, t, w.pose, w.face);
  if (player) {
    const y = w.y - HEIGHT - 7 + Math.sin(t * 4) * 2;
    c.fillStyle = "#ffcf5c";
    c.strokeStyle = "#6c361d";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(w.x - 6, y - 6);
    c.lineTo(w.x + 6, y - 6);
    c.lineTo(w.x, y + 2);
    c.closePath();
    c.fill();
    c.stroke();
  }
}
function caption(c: Ctx, w: Worker, a: Avatar, t: number) {
  const style = w.data.waiting ? "alert" : w.data.intern ? "intern" : "staff";
  label(
    c,
    w.x,
    w.y - (w.pose === "type" ? 114 : w.pose === "rest" ? 86 : 100),
    (w.data.waiting ? "! " : w.data.intern ? "✧ " : "") + nameTag(a.name),
    style,
  );
  if (w.leaving || ((w.pose === "talk" || w.pose === "coffee") && Math.sin(t + w.seed) > 0.65)) {
    label(c, w.x + (w.x > 0 ? 31 : -31), w.y - 83, w.leaving ? "再见" : w.pose === "talk" ? "…" : "♨", "plain");
  } else if (w.pose === "type") {
    c.fillStyle = "#baf693";
    for (let i = 0; i < 3; i++)
      c.fillRect(w.x + 20, w.y - 59 + i * 3, 3 + ((Math.floor(t * 8) + i * 5) % 10), 1.5);
  }
}

export function paint(
  c: Ctx,
  art: Art,
  v: Camera,
  office: Office,
  p: Body,
  profile: Profile,
  t: number,
  hover: string,
) {
  const { room } = p;
  c.imageSmoothingEnabled = true;
  background(c, art, v, room, t);
  const tasks: { y: number; draw: () => void }[] = [];
  const labels: (() => void)[] = [];
  const targets: Target[] = [];
  const visible = (o: Body | Prop) =>
    o.room === room && o.y >= v.y - 28 && o.y < v.y + v.h + 105 && Math.abs(v.x + v.w / 2 - o.x) < v.w / 2 + 90;
  const place = (pr: Prop) => {
    tasks.push({ y: pr.y, draw: () => prop(c, pr.tile >= 16 ? art.objects : art.props, pr) });
  };
  for (const d of office.desks) {
    if (!visible(d)) continue;
    const worker = office.workers.get(d.id!)!;
    place(d);
    if (worker.pose !== "type" || worker.room !== d.room || Math.abs(worker.x - d.x) > 12) place(deskChair(d));
    const name = nameTag(employee(worker.data, profile).name);
    targets.push({ ...d, h: 103, id: d.id!, kind: "desk", label: name });
    if (
      !worker.leaving &&
      (!worker.data.busy ||
        worker.room !== d.room ||
        Math.abs(worker.x - d.x) > 36 ||
        Math.abs(worker.y - d.y) > 45)
    )
      labels.push(() => label(c, d.x, d.y - 95, name, "plain"));
  }
  if (room === "lounge") {
    const taken = new Set(
      [...office.workers.values()].filter((w) => w.pose === "rest").map((w) => w.x + "," + w.y),
    );
    for (let y = 160; y < Math.min(office.bottom.lounge - 55, v.y + v.h + 104); y += 128) {
      if (y < v.y) continue;
      for (const k of [-1, 1]) {
        for (const x of [102 * k, 246 * k])
          if (!taken.has(x + "," + y)) place({ ...pos(room, x, y), tile: 20, w: 73, h: 68 });
        place({ ...pos(room, 174 * k, y - 5), tile: 9, w: 65, h: 51 });
      }
    }
  }
  if (room === "garden") {
    const sign = pos(room, -78, 53);
    targets.push({ ...sign, id: "projects", kind: "object", label: "项目办公室", w: 68, h: 76 });
    tasks.push({ y: 53, draw: () => sprite(c, art, 9, sign.x, sign.y, 89, 83) });
    labels.push(() => label(c, sign.x, -32, "项目办公室", "wood"));
    tasks.push({ y: 172, draw: () => sprite(c, art, 11, 210, 172, 88, 95) });
  }
  if (room === "office" || room === "studio") {
    const y = office.bottom[room] - 52;
    tasks.push({
      y,
      draw: () => {
        shadow(c, 173, y - 9, 77, 14);
        sprite(c, art, 8, 173, y, 159, 114);
        sprite(c, art, 11, -266, y, 99, 99);
      },
    });
    const board = pos(room, -139, y);
    targets.push({ ...board, id: "projects", kind: "object", label: "项目办公室", w: 69, h: 86 });
    tasks.push({ y, draw: () => sprite(c, art, 9, board.x, y, 89, 84) });
    labels.push(() => label(c, board.x, y - 88, "项目办公室", "wood"));
  }
  for (const f of fixtures) {
    if (!visible(f)) continue;
    place(f);
    if (f.id && f.label) targets.push({ ...f, id: f.id, label: f.label, kind: "object" });
  }
  for (const w of office.workers.values()) {
    if (!visible(w)) continue;
    const a = employee(w.data, profile);
    tasks.push({ y: w.y, draw: () => drawBody(c, w, a, t + (w.seed % 63)) });
    if (Math.abs(p.x - w.x) > 50 || w.y < p.y - 15 || w.y > p.y + 114) labels.push(() => caption(c, w, a, t));
    if (!w.leaving)
      targets.push({
        ...pos(room, w.x, w.y),
        kind: "person",
        label: nameTag(a.name),
        id: w.data.id,
        w: 55,
        h: w.pose === "type" ? 120 : 105,
      });
  }
  if (room === "garden")
    for (const animal of pets(t)) {
      targets.push(animal);
      tasks.push({ y: animal.y, draw: () => pet(c, art, animal, t) });
    }
  tasks.push({ y: p.y + 2, draw: () => drawBody(c, p, profile.player!, t, true) });
  if (p.path.length) {
    const end = p.path[p.path.length - 1];
    c.strokeStyle = "#fff6c1";
    c.beginPath();
    c.ellipse(end.x, end.y, 10 + Math.sin(t * 6) * 2, 5, 0, 0, Math.PI * 2);
    c.stroke();
  }
  tasks.sort((a, b) => a.y - b.y).forEach((task) => task.draw());
  labels.forEach((fn) => fn());
  for (const door of doors(room)) {
    targets.push(door);
    if (
      [p, ...targets.filter((a) => a.kind === "person")].some(
        (a) => Math.abs(a.x - door.x) < 54 && Math.abs(a.y - door.y) < 77,
      )
    )
      continue;
    label(
      c,
      clamp(door.x, -320, 320),
      door.y - 36,
      (door.x === 0 ? "↑ " : door.x < 0 ? "‹ " : "") + door.label + (door.x > 0 ? " ›" : ""),
      "wood",
    );
  }
  for (const a of targets)
    if (
      a.kind === "object" &&
      a.id !== "projects" &&
      (a.id === hover || a.id === "board" || a.id === "coffee" || (a.id === "files" && a.x === 0))
    ) {
      label(c, a.x, a.y - a.h - 5, a.label, "wood");
    }
  return targets;
}
