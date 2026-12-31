import { stamp, type Plot } from './gardenPixels'

const ink = {
  k: '#382117',
  d: '#7c4b25',
  s: '#d88624',
  g: '#f5b82e',
  y: '#ffe047',
  h: '#fff6a1',
  w: '#fffef4',
  o: '#f57c26',
  r: '#c94d1e',
  p: '#f8968b',
}

const head = ['..dhd...', '.dhyyyd.', 'dhyyyyyd', 'dhyywkyd', 'dgyykky.', '.dgpyyy.']
const tailWag = ['d..', 'dh.']
const closedBill = ['ooo', 'rr.']
const openBill = ['.oo', 'r..', 'rr.']
const wingUp = ['.dd.', 'dhd.', 'dhyd', '.dhy']
const wingDown = ['.dd..', 'dhhy.', 'dhyyd', '.dgsd']
const swimBody = ['.d..........', 'dhydhyyyyyd.', 'dhyyhyygyyyd', '.dgyssyyggd.', '..ddssssdd..']
const sitBody = [
  '.dd.dhyyyyd..',
  'dhydhyyyyyyd.',
  'dhyyhyygyyyd.',
  '.dgyssyyggyd.',
  '..ddsssssdd..',
  '....ro.ro....',
]
const flapBody = ['.d..dhyyyyd..', 'dhdghyyyyyyd.', 'dhyyyyyyggyd.', '.dgyygyyggd..', '..ddssssdd...']
const napExhale = [
  '.....dhd.....',
  '...ddhyydd...',
  '..dhyyyyyyd..',
  '.dhyyhyykkyd.',
  'dhyyhgypyyoo.',
  'dgyyssyygyr..',
  '.dggsgggggd..',
  '..ddssssdd...',
]
const napInhale = [
  '.....dhd.....',
  '...ddhyydd...',
  '..dhyyyyyyd..',
  '.dhyyhyyyyyd.',
  'dhyyhgyykkyd.',
  'dgyyhyypyyoo.',
  '.dgyssyygyr..',
  '.dggsgggggd..',
  '..ddssssdd...',
]
const diveRump = [
  '..dhyyd...',
  '.dhyyyyd..',
  'ddhyyhyyd.',
  'dhyyhgyyyd',
  'dgyyggyyd.',
  'dgyysggyd.',
  'dgsyggggd.',
  'dgsgggggd.',
  '.dgsgggd..',
  '.ddsssdd..',
]
const diveFeet = [
  ['oo..', '.rr.', '....', '....', 'oo..', '.r..'],
  ['....', '.oo.', '.r..', 'oo..', '.r..'],
]

// Draws an animated golden duckling anchored at bottom-center (waterline when swimming).
export function duckling(
  p: Plot,
  x: number,
  y: number,
  pose: 'swim' | 'flap' | 'sit' | 'nap' | 'dive',
  right: boolean,
  t: number,
): void {
  const ox = Math.round(x)
  const oy = Math.round(y)
  const pen: Plot = (color, u, v, w = 1, h = 1) => p(color, ox + (right ? u : -u - w + 1), oy + v, w, h)
  const phase = (period: number) => ((t % period) + period) % period
  const drawHead = (hy: number, open: boolean, blink: boolean) => {
    stamp(pen, ink, -3, hy, head)
    stamp(pen, ink, 4, hy + (open ? 3 : 4), open ? openBill : closedBill)
    if (blink) stamp(pen, ink, 1, hy + 3, ['yy', 'kk'])
  }

  if (pose === 'nap') {
    const inhale = Math.sin(t * 2.4) > 0.2
    stamp(pen, ink, -6, inhale ? -9 : -8, inhale ? napInhale : napExhale)
    return
  }
  if (pose === 'dive') {
    const kick = Math.floor(t * 6) & 1
    stamp(pen, ink, -6, -10, diveFeet[kick])
    stamp(pen, ink, -4, -10, diveRump)
    stamp(pen, ink, kick ? -2 : -1, -11, ['dhd'])
    return
  }
  if (pose === 'flap') {
    const up = (Math.floor(t * 9) & 1) === 0
    if (up) stamp(pen, ink, -6, -11, wingUp)
    stamp(pen, ink, -6, -6, flapBody)
    stamp(pen, ink, -6, -1, [up ? '...ro...or...' : '....or.ro....'])
    drawHead(-11, true, false)
    if (!up) stamp(pen, ink, -6, -5, wingDown)
    return
  }
  const swim = pose === 'swim'
  const blink = phase(3.4) > 3.25
  const wag = swim ? Math.sin(t * 7) > 0.35 : phase(2.6) > 2.25
  stamp(pen, ink, -6, swim ? -5 : -6, swim ? swimBody : sitBody)
  if (wag) stamp(pen, ink, -6, swim ? -6 : -7, tailWag)
  drawHead(swim ? -9 : -11, false, blink)
}
