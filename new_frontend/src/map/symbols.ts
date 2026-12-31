import { stamp, type Plot } from '../art/gardenPixels'

const trees = [
  { k: '#496748', s: '#668954', a: '#87ac5f', d: '#adc86e', l: '#d6e797' },
  { k: '#416857', s: '#568662', a: '#7fa86f', d: '#9cc077', l: '#d6db88' },
  { k: '#617245', s: '#919848', a: '#b9b853', d: '#e3cb71', l: '#f5e5a1' },
]

export function tree(p: Plot, x: number, y: number, index: number) {
  const ink = trees[index % trees.length]
  p('#695639', x - 1, y - 3, 3, 5)
  p('#55533038', x - 4, y, 11, 2)
  stamp(p, ink, x - 6, y - 12, [
    '....kkkk.....',
    '..kkddldkk...',
    '.kdldldddak..',
    '.kdddadaadkk.',
    'kldalddaadask',
    'kddaaaadasssk',
    '.kaadasssssk.',
    'kaaassskssssk',
    'kasssskaksssk',
    '.kkskkssskkk.',
    '...kkkkkk....',
  ])
}

const stone = {
  k: '#8a6944',
  d: '#c9ab76',
  s: '#81c1bc',
  w: '#ffffdd',
  a: '#478391',
  h: '#efe1a7',
  r: '#af5037',
  l: '#ec8852',
  g: '#305749',
}
export function basin(p: Plot, x: number, y: number) {
  stamp(p, stone, x - 11, y - 13, [
    '...........w...........',
    '.........wswsw.........',
    '........w..s..w........',
    '..........whk..........',
    '.........khhhk.........',
    '.......khwssshhk.......',
    '......kddhhhhhddk......',
    '......skkddhddkks......',
    '....hhshhkhhkhhshhh....',
    '..khhwwsskwhkswwwwhhk..',
    '.khdssasskwhkssasssdhk.',
    'khdaswwsddddddsswwsadhk',
    'khdssassskkkksssaassdhk',
    'kdhhasssswwwwssssashhdk',
    '.kddhhhhssssssshhhhddk.',
    '..kkdddhhhhhhhhhdddkk..',
    '....kkkdddddddddkkk....',
    '.......kkkkkkkkk.......',
  ])
}
export function shopfront(p: Plot, x: number, y: number) {
  stamp(p, stone, x - 12, y - 8, [
    '...kkkkkkkkkkkkkkkkkk...',
    '..kllwwlllwwwwlllwwllk..',
    '..kllwwlllwwwwlllwwllk..',
    '.kllwwwlllwwwwlllwwwllk.',
    '.kllwwwlllwwwwlllwwwllk.',
    'krrrwwwrrrwwwwrrrwwwrrrk',
    'krrrhhhrrrhhhhrrrhhhrrrk',
    '.kkdkkkdkkdhhdkkdkkkdkk.',
    '...khhhhhhhhhhhhhhhhk...',
    '...khggggkhggggkhgggk...',
    '...khwssskhgdwgkhswwk...',
    '...khsswwkhgddgkhsssk...',
    '...khkkkkkhggggkhkkkk...',
    '...kddddddkggggkddddk...',
    '...kkkkkkkhhhhhkkkkkk...',
  ])
}
