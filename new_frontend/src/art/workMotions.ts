import { pixels, stamp } from './gardenPixels'

const ink = {
  k: '#47302b',
  b: '#995438',
  o: '#d89957',
  g: '#ffd66f',
  w: '#fffbdb',
  c: '#7acdd2',
  r: '#d75a45',
  n: '#435668',
  s: '#83969c',
  m: '#dde0d6',
  d: '#436861',
  l: '#8ee3bc',
  a: '#653b2c',
  t: '#f4c598',
}

// Tools are anchored to the visible outside hand. The seated back sprite
// masks the inner sleeve, but leaves a four-pixel working arc on either side.
export function handTool(ctx: CanvasRenderingContext2D, kind: number, t: number, key: number) {
  const p = pixels(ctx, (key & 1) === 1)
  const turn = (Math.floor(t * 6) + (key % 11)) % 10
  const raised = turn >= 2 && turn <= 5
  const x = 8
  if (kind === 6) {
    // The mouse hand shifts sideways between bursts of typing.
    const offset = [0, 0, 1, 2, 3, 3, 2, 1, 0, 0][turn]
    const u = x + offset,
      v = -19 - (raised ? 2 : 0)
    stamp(p, ink, u, v - 3, ['.nnn.', 'nsmsn', 'nmwmn', 'nmmmn', '.sss.'])
    stamp(p, ink, u - 1, v, ['.att.', 'atttb', '.ttta', '.mwm.', '.nsn.'])
    if (turn === 5) stamp(p, ink, u + 2, v - 7, ['..g.', '.wg.', '...g'])
    return
  }
  const lift = kind === 1 ? [0, 1, 3, 5, 5, 5, 4, 2, 0, 0][turn] : raised ? 2 : 0
  const y = -19 - lift
  if (kind === 0) {
    stamp(
      p,
      ink,
      x,
      y - 8,
      raised
        ? ['....g..', '...gwg.', '....g..', '...b...', '..bo...', '..b....', '.bo....', '.b.....', 'g......']
        : [
            '........',
            '........',
            '......g.',
            '.....gwg',
            '.....bg.',
            '....bo..',
            '..bb....',
            '.bo.....',
            'g.......',
          ],
    )
    if (raised) stamp(p, ink, x + 2 + turn, y - 9 - turn, ['..w..', '.wgw.', '..w..'])
  } else if (kind === 1) {
    stamp(
      p,
      ink,
      x,
      y - 8,
      raised
        ? ['...ddd..', '...dwd..', '...dcd..', '..dwcdd.', '.dwcllsd', '.dllwcld', '.dslclsd', '..ddddd.']
        : ['....dd..', '...ocd..', '...swcd.', '...sccc.', '..sllss.', '..dlwls.', '.dlcls..', '..ddd...'],
    )
    if (raised) {
      stamp(p, ink, x + 3, y - 10 - turn, ['.c.', 'c.w', '.c.'])
      p('#fffadb', x + 1, y - 8 - turn)
      p('#cdfff0', x + 6, y - 7 - turn, 2)
      p('#d0b995', x, y + 1, 2, lift)
    }
  } else if (kind === 2) {
    stamp(
      p,
      ink,
      x,
      y - 7,
      raised
        ? ['..nnnnn', '..smmns', '..nnann', '....b..', '...bo..', '..bo...', '.bo....', 'bo.....']
        : ['........', '........', '........', '.....ns.', '....nmn.', '...bbsn.', '.bbo.ns.', 'bo......'],
    )
    if (turn === 6) stamp(p, ink, x + 5, y - 10, ['.g..w', '..w..', 'g...g'])
  } else if (kind === 3) {
    stamp(p, ink, x, y - 8, [
      '.....ow',
      '....ogw',
      '...omww',
      '..omw..',
      '..mw...',
      '.bb....',
      '.b.....',
      'b......',
    ])
  } else if (kind === 4) {
    stamp(p, ink, x, y - 7, [
      '.....r.',
      '....rw.',
      '....m..',
      '...sg..',
      '..bo...',
      '..b....',
      '.bo....',
      'bo.....',
    ])
  } else {
    stamp(p, ink, x, y - 8, [
      '...n..n',
      '...m..m',
      '...smms',
      '...nssn',
      '...nsn.',
      '..nsn..',
      '.nsn...',
      'nsn....',
    ])
    if (turn === 1 || turn === 6) stamp(p, ink, x + 3, y - 10, ['w...g', '..w..', 'g..w.'])
  }
  stamp(p, ink, x - 1, y, ['.tt.', 'attb', '.aa.'])
}

// A folded note leaving a finished desk lasts for one short arc. It carries
// no text and is never sent over the network.
export function paperGlider(ctx: CanvasRenderingContext2D, age: number, key: number) {
  const p = pixels(ctx, (key & 1) === 0)
  const f = age / 1.65
  const x = Math.round(6 + f * 28)
  const y = Math.round(-23 - 11 * Math.sin(f * Math.PI) + 18 * f * f)
  ctx.save()
  ctx.globalAlpha = Math.min(1, f * 7, (1 - f) * 6)
  stamp(
    p,
    ink,
    x,
    y,
    f < 0.45
      ? ['www......', '.wwwwww..', '..mtwwwwo', '...mbom..', '...mo....']
      : ['.......om', '...wwwwb.', 'wwwmwwb..', '.ommtb...', '...ob....'],
  )
  ctx.restore()
}
