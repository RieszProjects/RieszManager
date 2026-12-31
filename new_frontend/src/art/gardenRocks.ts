import type { Plot } from './gardenPixels'

export function bamboo(p: Plot, variant: number, time: number) {
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 4,
      top = -33 - ((variant + i * 17) % 26)
    const light = i % 2 === 1
    const sway = Math.round(Math.sin(time * 1.4 + i + variant) * 1.2)
    for (let y = 0; y > top; y -= 8) {
      const u = x + Math.round((-y / 54) * ((i - 2) * 3 + sway))
      p('#354c34', u, y - 8, 3, 9)
      p(light ? '#9cad4a' : '#6b883d', u + 1, y - 7, 1, 7)
      p('#d5cb73', u, y - 7, 2)
      if (y > -18) continue
      for (const dir of [-1, 1]) {
        if ((i + y + variant + dir) % 3 === 0) continue
        const up = (y / 8 + i + dir + variant) % 2 === 0 ? -1 : 1
        for (let j = 0; j < 10; j++) {
          const v = y - 6 + Math.floor((j * j) / 19) + Math.floor((up * j) / 3)
          const len = j < 6 ? 3 : j < 8 ? 2 : 1
          p('#345740', u + dir * (j + 1), v, 1, len)
          if (j < 8) p(light ? '#87ad58' : '#618c4a', u + dir * (j + 1), v, 1, len - 1)
          if (j < 4) p('#b4c865', u + dir * j, v)
        }
      }
    }
  }
}

export function rock(p: Plot, v: number) {
  for (const [x, y, w, h] of [
    [-8, -4, 7, 19],
    [6, -3, 7, 26],
    [1, -19, 8, 14],
    [0, -1, 11, 5],
    [11, -2, 5, 10],
  ]) {
    for (let i = 0; i < h; i++) {
      const width = Math.max(2, Math.round(w * (0.72 + 0.14 * Math.cos(i * 0.56 + v) + 0.06 * Math.sin(i * 2))))
      const u = x + Math.round(Math.sin((v + i) / 5) * 1.5)
      p('#464d47', u - width, y - i, 2 * width)
      p('#777f73', u - width + 1, y - i, Math.floor(width * 1.35))
      p('#aaa78c', u - width + 1, y - i, Math.floor(width * 0.64))
      if (i > h - 4) p(i === h - 1 ? '#d1c7a3' : '#999f73', u - width + 1, y - i, width)
      if (i === h - 3 || i === h - 4) p('#728747', u - width - 1, y - i, width)
    }
  }
  for (let i = 0; i < 8; i++) {
    const x = ((v * 3 + i * 13) % 27) - 14
    p('#506932', x, -3, 2, 3)
    p('#aabb5c', x - 1, -4, 2, 2)
  }
}
