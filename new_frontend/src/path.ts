import { clamp, fixtures, lanes, pos, type Office, type Spot } from "./world";

// Keep collision checks constant-time even when the room has hundreds of rows.
export function walkable(office: Office, { room, x, y }: Spot) {
  if (Math.abs(x) > 340 || y < 4 || y > office.bottom[room]) return false;
  if (room === "garden") return Math.abs(x) < (y < 16 ? 85 : 240) && y < 291;
  if (room === "office" || room === "studio") {
    const offset = office.bottom[room] - 52 - y;
    if (offset >= 0 && offset < 69 && (Math.abs(x - 173) < 80 || Math.abs(x + 139) < 32 || Math.abs(x + 266) < 38))
      return false;
  }
  if (
    room === "lounge" &&
    y >= 106 &&
    y < office.bottom.lounge - 59 &&
    (y - 106) % 128 < 55 &&
    Math.abs(x) > 72 &&
    Math.abs(x) < 277
  )
    return false;
  if ((room === "office" || room === "studio") && y >= 74 && (y - 74) % 144 < 65) {
    const index = Math.floor((y - 74) / 144);
    for (let i = 0; i < 4; i++) {
      const dx = Math.abs(x - lanes[i]);
      if (dx < 58 && office.occupied[room].has(index * 4 + i)) return false;
    }
  }
  return !fixtures.some(
    (f) => f.room === room && Math.abs(x - f.x) < f.w * 0.48 && y <= f.y && y >= f.y - f.h * 0.5,
  );
}

export function pathTo(office: Office, start: Spot, goal: Spot) {
  const { room } = start;
  const stride = 12,
    cols = 57;
  const first = Math.max(0, Math.floor((Math.min(start.y, goal.y) - 160) / stride));
  const rows = Math.ceil(Math.min(office.bottom[room], Math.max(start.y, goal.y) + 160) / stride) + 1 - first;
  const point = (n: number) => pos(room, ((n % cols) - 28) * stride, (Math.floor(n / cols) + first) * stride + 6);
  const node = (x: number, y: number) =>
    clamp(Math.round(x / stride) + 28, 0, cols - 1) +
    cols * clamp(Math.round((y - 6) / stride) - first, 0, rows - 1);
  const source = node(start.x, start.y);
  let end = source,
    best = Infinity;
  const queue = [source],
    parent = new Int32Array(rows * cols).fill(-1);
  parent[source] = source;
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i],
      p = point(cur);
    const d = Math.hypot(p.x - goal.x, p.y - goal.y);
    if (d < best) {
      best = d;
      end = cur;
    }
    if (best <= 9) break;
    for (const dir of [1, -1, cols, -cols]) {
      const n = cur + dir;
      if (parent[n] !== -1 || Math.abs((n % cols) - (cur % cols)) > 1 || !walkable(office, point(n))) continue;
      parent[n] = cur;
      queue.push(n);
    }
  }
  const path: Spot[] = [];
  let direction = 0;
  for (let n = end; n !== source; n = parent[n]) {
    const d = parent[n] - n;
    if (d !== direction) path.push(point(n));
    direction = d;
  }
  return path.reverse();
}
