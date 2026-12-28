import type { Painter } from './furniturePixels'

export const plant: Painter = ({ sprite }, v) => {
  sprite(
    4,
    18,
    [
      '...mmmmmmmm...',
      '.mbohhhhhhobm.',
      'moomddddddmbbm',
      'bhhhooooooobmm',
      'mHhhhhhhoooobm',
      '.mbbbbbbbbbmm.',
      '.mRhhRRRrruum.',
      '..RhhRRrruum..',
      '..RhRRRrruum..',
      '..uRRRrrruum..',
      '...urrrruum...',
      '....ummmmm....',
    ],
    v % 2 ? { R: 'P', h: 'W', r: 'p', u: 't', m: 'e' } : undefined,
  )
  sprite(
    0,
    0,
    [
      '.........GGG..........',
      '........gLLlgG........',
      '........gLlglgG..GGG..',
      '..GGG...glLgggG.gllgG.',
      '.gLLlgG.GglGggGgLLlgG.',
      'gLLlllgG.GgGgGglLgglG.',
      'GllggllgG.GGG.glggggG.',
      '.GgglgggG..G.glgGGgG..',
      '..GGggGggG.G.gGGG.G...',
      '....GGGG.gGGlG..GGGG..',
      '...GgggGG.Ggg.GglllgG.',
      '.GgLLLllgGgGggLlLLllgG',
      'glLlllgglgGgllgggGlggG',
      'gllgglggGGGglgGGgG.GgG',
      'glgGGggG.gGGgG..G...G.',
      'Gg.GGG..gllgGgGGG.....',
      '.G....GgLLlgGglllgG...',
      '.....gllLgggGgggllgG..',
      '....GllglggG.GggGlgG..',
      '....GlgGggGg.GGggGgG..',
      '....GgGggG.g.G.GG.G...',
      '.....GGG...G.G........',
    ],
    v % 3 === 2 ? { L: 'Y', l: 'L', g: 'l', G: 'G' } : undefined,
  )
}

export const flower: Painter = ({ sprite }, v) => {
  sprite(
    0,
    0,
    [
      '.........W......',
      '...Rr...WYH.....',
      '..RYYr...Hg..R..',
      '...rr.GG.g..RYr.',
      'GGlgG.gLggG..u..',
      '..gllg.Ggg.glgG.',
      '...GggG.gGglgG..',
      '.GG..GgGgGgGG...',
      '..glggGggGGgglGG',
      '...mbmGGGmmbm...',
      '...hHhhhhhoob...',
      '...boooooobbm...',
      '....RHRRRrru....',
      '....RhRRrruu....',
      '....uRrrruum....',
      '.....ummmmm.....',
    ],
    v % 2 ? { R: 'W', r: 'p', Y: 'y', u: 't' } : undefined,
  )
}
