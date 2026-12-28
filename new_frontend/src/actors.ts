import { dye, outfit, skin, type Avatar, type Face, type Pose } from "./avatar";

export const PIXELS = 2;
export const HEIGHT = 88;
const cache = new Map<string, HTMLCanvasElement>();
const images = ["scholars", "staff", "seated", "break"].map((file) => {
  const im = new Image();
  im.src = "/" + file + ".webp";
  return im;
});
export const costumes = Promise.all(images.map((im) => im.decode()));
const rgb = (hex: string) => [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16));

// Normalize the 4x4 character sheets to one art grid. Map the artist's teal
// cloth, chestnut hair and skin ramps independently, retaining their shadows.
function frame(a: Avatar, col: number) {
  const key = [a.hair, a.dye, a.outfit, a.skin, col].join("/");
  const previous = cache.get(key);
  if (previous) return previous;
  const canvas = document.createElement("canvas");
  const seated = col >= 4;
  canvas.width = seated ? 142 : 112;
  canvas.height = seated ? 142 : 178;
  const c = canvas.getContext("2d")!;
  const row = a.hair % 8,
    im = images[seated ? (col >= 6 ? 3 : 2) : row >> 2];
  const w = im.width / 4,
    h = im.height / 4;
  const left = (seated ? (row % 2) * 2 + (col % 2) : col) * w,
    top = (seated ? row >> 1 : row % 4) * h;
  c.drawImage(im, left, top, w, h, 0, 0, canvas.width, canvas.height);
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height),
    p = pixels.data;
  const shirt = rgb(outfit[a.outfit % outfit.length]),
    hair = rgb(dye[a.dye % dye.length]),
    face = rgb(skin[a.skin % skin.length]);
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] < 28) {
      p[i + 3] = 0;
      continue;
    }
    const r = p[i],
      g = p[i + 1],
      b = p[i + 2];
    if (b > g * 1.4 && r > g * 1.4) {
      p[i + 3] = 0;
      continue;
    }
    const y = Math.floor(i / 4 / canvas.width) / canvas.height;
    const l = (r + g * 2 + b) / 4;
    if (l < 25) continue;
    let palette: number[] | undefined;
    let amount = 0;
    if (g > r * 1.05 && b > r && g > b * 0.8) {
      palette = shirt;
      amount = l / 87;
    } else if (r > g * 1.16 && g > b && r < 230 && y < (seated ? 0.32 : 0.22)) {
      palette = hair;
      amount = l / 116;
    } else if (r > 220 && g > 118 && r > g * 1.08 && b > 74 && b < 208 && y < 0.63) {
      palette = face;
      amount = l / 181;
    }
    if (!palette) continue;
    for (let k = 0; k < 3; k++)
      p[i + k] = p[i + k] * 0.16 + 0.84 * (palette[k] * Math.min(1, amount) + Math.max(0, amount - 1) * 95);
  }
  c.putImageData(pixels, 0, 0);
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(key, canvas);
  return canvas;
}

export function portrait(
  c: CanvasRenderingContext2D,
  a: Avatar,
  x: number,
  y: number,
  height: number,
  t = 0,
  pose: Pose = "idle",
  face: Face = "front",
) {
  const moving = pose === "walk";
  const stride = Math.sin(13 * t);
  const col = face === "back" ? 3 : face === "front" || !moving ? 0 : stride > 0 ? 1 : 2;
  const sitting = pose === "type" || pose === "rest";
  const bob = moving ? Math.round(Math.abs(stride) * 2) : Math.round(Math.sin(t * 3) * 0.65);
  c.save();
  c.translate(Math.round(x), Math.round(y) - bob);
  c.scale(((face === "left" ? -1 : 1) * height) / 154, height / 154);
  if (moving && col === 0) c.rotate(stride * 0.028);
  if (sitting) {
    const index = pose === "rest" ? (Math.sin(t * 0.54) > 0 ? 6 : 7) : Math.cos(t * 2.4) > 0.5 ? 4 : 5;
    c.drawImage(frame(a, index), -61, -124, 122, 131);
    c.restore();
    return;
  }
  c.drawImage(frame(a, col), -66, -166, 132, 178);
  const accessory = a.accessory % 5;
  if (accessory && col !== 3) {
    c.save();
    c.translate(col === 0 ? -10 : 0, -141);
    const color = ["", "#fffae3", "#bc4035", "#499acd", "#ffd56d"][accessory];
    c.fillStyle = "#69452e";
    c.fillRect(-4, -2, 9, 6);
    c.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      c.rotate(Math.PI * 0.4);
      c.fillRect(0, -2, accessory === 1 ? 3 : 5, 3);
    }
    c.fillStyle = "#ffe59c";
    c.fillRect(-1, -1, 3, 3);
    c.restore();
  }
  if (pose === "papers" || pose === "coffee" || pose === "wait") {
    c.translate(9, -74);
    if (pose === "papers") {
      c.rotate(-0.12);
      c.fillStyle = "#633d2b";
      c.fillRect(-18, -9, 29, 36);
      c.fillStyle = "#ffefca";
      c.fillRect(-16, -7, 25, 32);
      c.fillStyle = "#bba279";
      for (let n = 0; n < 4; n++) c.fillRect(-13, n * 5 - 2, 18, 2);
    } else {
      c.fillStyle = "#6b4932";
      c.fillRect(-9, 0, 18, 15);
      c.fillRect(8, 3, 6, 8);
      c.fillStyle = "#fff2d6";
      c.fillRect(-7, 2, 14, 11);
      c.fillStyle = "#9f562d";
      c.fillRect(-6, 2, 12, 3);
      c.fillStyle = "#fff9";
      c.fillRect(-1, -10 - (Math.floor(t * 6) % 4), 2, 8);
    }
  }
  c.restore();
}
