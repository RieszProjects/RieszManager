import type { Brush } from './furniturePixels'

export function gramophone({ sprite, box }: Brush, time: number, active: boolean) {
  sprite(5, 20, [
    '..mmmmmmmmmmmmmmmmmmmmmm..',
    '.mhoooooooooooooooooooobm.',
    'mhoooooooooooooooooooooobm',
    'mhoooooooooooooooooooooobm',
    'mhhhhhhhhhhhhhhhhhhhhhhhom',
    'mbbbbbbbbbbbbbbbbbbbbbbmmm',
    '.mobmmmmmmmmmmmmmmmmmmbbm.',
    '.mhbooooooaaaaaaoooobbobm.',
    '.mhbbbbbbbaYyyAabbbbbbobm.',
    'mhooooooooooooooooooooobbm',
    '.mmmmmmmmmmmmmmmmmmmmmmmm.',
  ])
  sprite(7, 19, [
    '....NNNNNNNNNN....',
    '..NNnnnnnnnnnnNN..',
    'NNnNNNNNyyNNNNNnnN',
    'NnnNNNayWyaaNNnnNN',
    '.NNnnnnnnnnnnnnNN.',
    '...NNNNNNNNNNNN...',
  ])
  const angle = time * (active ? 8 : 1.2)
  box('S', 15 + Math.round(Math.cos(angle) * 6), 22 + Math.round(Math.sin(angle) * 2), 2)
  sprite(20, 15, [
    '.......ayyam',
    '.......aYyam',
    '.......aYyaA',
    '.....ayYyaa.',
    '....ayaaaA..',
    '...ayA.aya..',
    '..ayA..aAa..',
    '.aYam.......',
    '.AAA........',
  ])
  // 喇叭口以深色同心层表现凹面，外侧折边朝右下收束到弯管。
  sprite(3, 1, [
    '.......aaaaaa..............',
    '....aayYYWWYYaa............',
    '..ayYWYyyyyyyyyya..........',
    '.aYYyaaaaaaaaayYYa.........',
    '.yYaaAmmmmAAaayyYya........',
    'aYyaAmmddmmAAaayYYya.......',
    'yWyaAmmdddmmAAayyYyya......',
    'yYyaAmmdddmmAAayyYyyya.....',
    'aYyaaAmmmmAAaayyYYayyya....',
    '.yYyaaaAAaaaayyYYyaaayya...',
    '.aYYyyyyyyyyyyYYyaaaayyyya.',
    '..ayYYYYYYYYYYyyaaayyyyYyya',
    '....aayyyyyyaaaayyyyyaaaaya',
    '.......aaaaayyyyyyaaaA..aya',
    '............aaaaaaAA....aya',
  ])
  if (!active) return
  for (let i = 0; i < 2; i++) {
    const dy = Math.floor((time * 5 + i * 3) % 7)
    sprite(
      26 + i * 4 + Math.round(Math.sin(time * 4 + i)),
      6 + 3 * i - dy,
      ['..jjj', '..j.f', '..j..', 'lfj..', 'jj...'],
      i ? { j: 'u', f: 'r', l: 'R' } : undefined,
    )
  }
}

export function bust({ sprite, box }: Brush, time: number, active: boolean) {
  sprite(7, 0, [
    '....ee..........ee....',
    '...eWPe........eWPe...',
    '...eWWPe......eWPPte..',
    '...eWpWPe....eWppPte..',
    '...eWppPe....eWppPte..',
    '...eWppWPe..eWpppPte..',
    '....eWpWPe..eWppPte...',
    '....eWPWPPppPPppPte...',
    '.....eWWWWWWWPPPte....',
    '....eWWWWWWWWPPPPte...',
    '...eWWWWWWWPPPPPPPte..',
    '...eWWWWWPPPPPPPPPte..',
    '..eWWWWPPPPPPPPPPPpte.',
    '..eWWWWPPPPPPPPPPPpte.',
    '..eWPPPPPPWWPPPPPPpte.',
    '..eWPPPPPWmbWPPPPPpte.',
    '...eWPPPWWWWWWPPPPte..',
    '....epPPPPPPPPPPpte...',
    '.....etpppppppppte....',
    '.....eWPtpppppptpe....',
    '....eWPWPPttttPPpte...',
    '...eWPPWPWWPPPPpppte..',
    '..eWWPPWWPPWPPPppppte.',
    '.eWWPPWPPPWWPPPppptte.',
    '.eWPPWPPPWWPPPpppptte.',
    '.eWPPPPPWWPPPppppttte.',
    '..etppppppppttttttte..',
    '....eeeeeeeeeeeeee....',
  ])
  const blink = active && time % 1.1 < 0.29
  for (const x of [13, 21]) {
    if (blink) sprite(x - 1, 12, ['.mm.', 'm..m'])
    else sprite(x, 12, ['Wm', 'dm', 'me'])
  }
  sprite(11, 19, [
    'yya........ayy',
    '.yYa......aya.',
    '...aya..aya...',
    '.....ayya.....',
    '.....yIca.....',
    '.....accA.....',
    '......AA......',
  ])
  sprite(21, 6, ['....yY.', '...ya..', 'yY.ayyY', '.aya...', '..ayya.', '...a...'])
  if (active) {
    sprite(16, 16, ['m..m', '.mm.'])
    box('R', 11, 15, 2)
    box('R', 23, 15, 2)
    sprite(28, 5 + Math.round(Math.sin(time * 6)), ['rr.rr', 'rRrrr', '.rrr.', '..r..'])
  } else if (time % 4 < 0.45) {
    sprite(23, 6, ['.Y.', 'YWY', '.Y.'])
  }
}

export function railway({ sprite, box }: Brush, time: number, active: boolean) {
  // 轨道后侧的微缩村庄先画，车轮落在前侧两根钢轨之间。
  box('G', 2, 19, 32, 9)
  box('l', 3, 19, 30, 8)
  box('g', 3, 21, 30, 3)
  sprite(16, 5, [
    '....u.....mbm.',
    '...uRr....mhm.',
    '..uWRrr...mhm.',
    '.uWWRrrr..mhm.',
    'uWWPrrrrrrrrru',
    'mPPPhbbbbbbbbm',
    'mPmmhhbmmobmmm',
    'mPYyhobYYobYym',
    'mPYyhooooooobm',
    'mhhhhhhbbhbbbm',
    'mbbbbbbbbbbbbm',
  ])
  for (const [x, y] of [
    [2, 10],
    [26, 9],
    [10, 6],
  ]) {
    sprite(x, y, [
      '....G....',
      '...GlG...',
      '...Llg...',
      '..Gllgg..',
      '.GLllggG.',
      '...lgG...',
      '..Lllgg..',
      '.LllgggG.',
      'GggggggGG',
      '....m....',
    ])
  }
  sprite(2, 20, [
    '...nnnnnnnnnnnnnnnnnnnnnnnnnn...',
    '.nsS........................Ssn.',
    'ns............................sn',
    'nS............................Sn',
    'ns............................sn',
    '.nsS........................Ssn.',
    '...nSSSSSSSSSSSSSSSSSSSSSSSSn...',
    '....nnnnnnnnnnnnnnnnnnnnnnnn....',
  ])
  const angle = time * (active ? 3.2 : 0.65)
  const x = 6 + Math.round(Math.sin(angle) * 4)
  sprite(x, 12, [
    '.uuuuuuuuu......NNNNN...',
    'uRRrrrrrrru.....nyyyN...',
    '.ruuuuuuur.......nnN....',
    '.rPIiruIir..aya..nnN....',
    '.rIicruicr..aya..nyN....',
    '.ricCruccrNNNNNNNNNNN...',
    '.ruuuuuuurffffjfffjnnN..',
    '.rRrrrrrurjLLljLLljnYYa.',
    '.rRryyrrurjffjjffjjnYya.',
    '.urrrrrruujjjjjjjjjnnN..',
    'NuuuuuuuuNNNNNNNNNNNNNu.',
    '.NNNNNNNNNrrrrrrrrrrrru.',
    '..NsnN..NsnN..NsnN.NsnN.',
    '..NyNN..NyNN..NyNN.NyNN.',
    '...NN....NN....NN...NN..',
  ])
  box('S', x + 3, 24 + Math.round((Math.sin(angle * 5) + 1) / 2), 7)
  if (!active) return
  for (let i = 0; i < 3; i++) {
    const rise = (time * 10 + i * 4) % 12
    sprite(
      x + 16 - Math.floor(rise * 0.75),
      11 - Math.floor(rise),
      rise < 4 ? ['.W.', 'WPp'] : ['..WW.', '.WWWP', 'WWWPp', '.Ppp.'],
    )
  }
}
