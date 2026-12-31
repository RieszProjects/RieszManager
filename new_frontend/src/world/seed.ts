export function hash(s: string) {
  let n = 5381
  for (const c of s) n = (Math.imul(n, 33) ^ c.charCodeAt(0)) >>> 0
  return n
}
