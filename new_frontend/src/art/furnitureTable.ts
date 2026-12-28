import { mug, stained, type Brush, type Painter } from './furniturePixels'
export const table: Painter = (pen, v) => {
  const style = v % settings.length
  const { box, sprite } = style % 2 ? stained(pen, { h: 'o', H: 'h', o: 'b', b: 'm', m: 'd' }) : pen
  for (const x of [6, 29])
    sprite(x, 14, ['mbbbd', 'mhobd', 'mhobd', '.obm.', '.obm.', '.obm.', 'myaam', 'mbbmd'])
  box('d', 11, 15, 18, 2)
  // 从后沿到前沿，每行两端的收进量。
  const inset = [
    [13, 8, 5, 3, 2, 1, 0, 0, 1, 2, 3, 5, 8, 13],
    [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2],
    [7, 5, 3, 1, 0, 0, 0, 0, 0, 0, 1, 3, 5, 7],
  ][style % 3]
  inset.forEach((dx, y) => box('d', dx, y + 3, 40 - 2 * dx))
  inset.forEach((dx, y) => box('b', dx, y + 2, 40 - 2 * dx))
  inset.forEach((dx, y) => box('m', dx, y, 40 - 2 * dx))
  inset.forEach((dx, y) => {
    if (y > 0 && y < 13) {
      const lip = Math.max(dx + 1, inset[y - 1], inset[y + 1])
      box(y === 12 ? 'H' : 'h', lip, y, 40 - 2 * lip)
    }
  })
  box('H', 13, 1, 14)
  box('H', 5, 3, 10)
  box('o', 2, 8, 36)
  box('H', 8, 11, 24)
  settings[style](pen)
}

function books({ sprite }: Brush, x: number) {
  sprite(x, 3, [
    '...uuuuuuuu..',
    '..rRRRRRRRr..',
    '.nryrrYYrrr~.',
    '.crRRrrrrru~.',
    '.cPpppppptu~~',
    '.cbbbbbbbbb~~',
    '.cSSsssssn~~.',
    '.nPPPPpptn~~.',
    '.nnnnnnnnn~~.',
  ])
}

function biscuit(pen: Brush, x: number) {
  const { sprite } = pen
  sprite(x, 6, [
    '...ttttttt...',
    '.pWPPPPPPptt.',
    'PWPpppppppPpt',
    'pPPPPPPPPpptt',
    '.tttttttttt~~',
    '...~~~~~~~~~.',
  ])
  mug(pen, x + 2, 5)
  sprite(x + 8, 6, ['.ay..', 'Yyya.', 'yaba~', '.aa~~'])
}

function posy({ sprite }: Brush, x: number) {
  sprite(x, 0, [
    '...Rr..W...',
    '..RYR.WYW..',
    '...rg..g.Rr',
    '.lg.G.g.RYr',
    '..gLGggG.g.',
    '....cicC...',
    '....IIcC...',
    '...iIiccC..',
    '...iIiccC..',
    '...ciccCC~.',
    '....CCCC~~~',
  ])
}

const settings: ((pen: Brush) => void)[] = [
  (pen) => {
    books(pen, 7)
    biscuit(pen, 22)
  },
  (pen) => {
    posy(pen, 4)
    pen.sprite(20, 2, [
      '......grr....',
      '.....rRuu....',
      '...WPPPPpp...',
      '..WPPPPPPpt..',
      '..Hhhhhhhob..',
      '.pRrrrrrrubp.',
      'WPYhhhhhhobPt',
      'pWPpppppppPpt',
      '.pPPPPPPPPpt.',
      '..ttttttttt~~',
    ])
    mug(pen, 15, 6)
  },
  (pen) => {
    pen.box('d', 9, 2, 22, 11)
    pen.box('P', 10, 2, 20, 9)
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 6; x++) pen.box((x + y) % 2 ? 'm' : 'h', 11 + x * 3, 3 + y * 2, 3, 2)
    }
    for (const [x, y] of [
      [12, 3],
      [18, 3],
      [24, 5],
      [15, 7],
      [21, 9],
      [27, 9],
    ]) {
      pen.sprite(x, y - 1, ['.P.', 'WWp', 'ttt'], y < 6 ? { W: 'n', P: 'S', p: 'N', t: 'D' } : undefined)
    }
    mug(pen, 3, 6, true)
    mug(pen, 31, 5)
  },
  (pen) => {
    biscuit(pen, 6)
    pen.sprite(21, 3, [
      '.puuuuuuuuuuu.',
      'uWWPPPPpWPPPpu',
      'uPssssPpPssPpu',
      'uPPPPPPpPPPPpu',
      'uPsssPPpPssspp',
      'uPPPPPPpPPPPpp',
      'uppppttrpppppt',
      '..uuuuuruuuuu~',
      '.......r~~~~~.',
    ])
  },
  (pen) => {
    books(pen, 23)
    posy(pen, 11)
    mug(pen, 4, 6, true)
  },
  (pen) => {
    pen.sprite(12, 2, [
      '....aaa.......',
      '...aYYYya.....',
      '..WPPPPPPp.nn.',
      '..pccccccpN.sn',
      'ipIIIIiicC..sn',
      '.ciIiiiccC.nN.',
      '..iIiiiccCNn..',
      '..ciiccCCn~~..',
      '...CCCCnn~~~..',
      '....~~~~~~....',
    ])
    mug(pen, 6, 5)
    mug(pen, 28, 7, true)
  },
]
