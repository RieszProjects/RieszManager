import type { Subject } from './decor'
import { stamp, type Plot } from './gardenPixels'

// 画芯为 30×10。每幅画独用小色板，句点透出底色。
const prints = {
  flowers: {
    ink: { b: '#f7dfaf', g: '#748c51', l: '#aab163', d: '#416657', r: '#ba5543', p: '#e78f62', y: '#fff0a7' },
    rows: [
      '..........ll....pp............',
      '....ppp....gg..prrp....ll.....',
      '...pryrp....d..ryyp...lg...p..',
      '....rrr..gg.d...rr...dg...prp.',
      '.ll..d....ggd..d..gg.d..lg.r..',
      '..gg.d.ll...d.d....gd..gg.d...',
      '....gdlg.....dd..ll.d.g..d.ll.',
      '..lll.dggg...d..gg.d.d..d.gg..',
      '...gg..ddd...dgg...ddd.dg.....',
      '.........gdddddddddg.dd.......',
    ],
  },
  lake: {
    ink: { b: '#b2d9df', w: '#fff8df', m: '#899fac', s: '#6f8799', g: '#437067', l: '#88a686', a: '#71aab3' },
    rows: [
      '..................www.........',
      '.......w........wwwwwwww......',
      '......www....w..............l.',
      '.....mwwsm..www.....mm.....lg.',
      '...mmmssmsmmwwss..mmssm...lggl',
      '.mmmmsmmmssmmmsmmmmssssmmlgggg',
      'llmmmsmmssmmsssssssssllllggggg',
      'ggllaaaaaaaaaawwwwaaaagggggggg',
      'gggggllaaaawwwaaaaawwaaaaggggg',
      'gggggggggaaaaaawwaaaaaaaaaaaaa',
    ],
  },
  mill: {
    ink: { b: '#f5c99e', w: '#fff0c7', d: '#794434', r: '#b95638', l: '#a6ad61', g: '#768649', a: '#e2a450' },
    rows: [
      '....www........d.....d........',
      '...wwwww........d...d.....ww..',
      '....www..........drd.....wwwww',
      '.................rdr..........',
      '................rdrrd.....llll',
      'lll............ddwwwdd..llllgg',
      'gggllll.........wwdwwllllggggg',
      'llllgggggllllllwwwwwwggggggggg',
      'aaaaalllllllgggwwddwwlllaaalll',
      'aawaaaaaaaallllllllaaaaawaaawa',
    ],
  },
  sails: {
    ink: { b: '#b6dce4', w: '#fff9df', s: '#f0cf9b', r: '#bf5f41', d: '#704133', a: '#619eaf', g: '#86b8b6' },
    rows: [
      '............rrr...............',
      '..www.......d.............ww..',
      'wwwwwwww...wdw..........wwwwww',
      '..........wwdsw...............',
      '.........wwwdsww.......w......',
      'gg......wwwwdswww.....wws...gg',
      'ggggg..wwwwwdswwww...wwwssgggg',
      'aaaaaadddddddddddddaadddddaaaa',
      'aawwaaaaarrrrrrrraaaaaaawwwaaa',
      'aaaaaawwwaaaaaawwwwaaaaaaaaaaa',
    ],
  },
  moon: {
    ink: { b: '#69668d', w: '#fff1b4', m: '#9687aa', l: '#c599aa', g: '#463e64', a: '#827fa8' },
    rows: [
      '.....w..............www.......',
      '...........w.......ww.......w.',
      '..g................ww.........',
      '..g.....mmmm........www.......',
      '.ggg.mmmmmmmmm............mm..',
      '.ggglllllllmmmmmm....mmmmmmmgg',
      'gggggglllgggglllllllllllllgggg',
      'gggggggaaaaaaaaaaaaawwwaaagggg',
      'ggggggggggaaaaaaaawwwaaawwaaag',
      'gggggggggggggaaaaaaawwwaaaaaaa',
    ],
  },
  stars: {
    ink: { b: '#354863', s: '#738ba0', w: '#ffefbc', y: '#efb661', a: '#47607c' },
    rows: [
      '...w.................aaaaa....',
      '..wyw.......w......aaa...aa...',
      '...wss.....wyw....aa..y...a.w.',
      '......ss..sswss...a..yyy..a...',
      '........ws.....ss.a...y...a...',
      '...a....s........wss.....a....',
      '..aaa....s......s..aaassw.....',
      '...a......s....s............w.',
      '..........wsssw.....w.........',
      '..............................',
    ],
  },
}

export function miniature(p: Plot, x: number, y: number, subject: Subject, mirror: boolean) {
  const { ink, rows } = prints[subject]
  p(ink.b, x, y, 30, 10)
  const draw: Plot = (c, u, v, w = 1) => p(c, x + (mirror ? 30 - u - w : u), y + v, w)
  stamp(draw, ink, 0, 0, rows)
}
