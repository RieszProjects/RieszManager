import { stained, type Tint, type Brush } from './furniturePixels'

// Keep the file bindings and drawers on the lower shelf. The upper
// shelf shows what is being archived in this particular workshop.
// prettier-ignore
const specimens=[
  ['....I....','...cIi...','..iWIic..','.iIiiicC.','.cicccCC.','..cicCC..','...ccC...','..ayYya..','.aYYYYya.','.AAAAAAA.'],
  ['..bbb..','..Hhb..','..iC...','..iC...','.IiicC.','IiWiccC','IWLllcC','iWLllgC','igllggC','.CjjjC.'],
  ['.iiiiiCC.','iWWWWWicC','iWciccicC','iWiciciiC','iWciicicC','iWiiiciiC','iWciccicC','iWWWWWicC','.cccccCC.','.SSSSSSn.'],
  ['.h..b..m.','ho.oh.ob.','hY.oY.oY.','hr.or.or.','hr.or.or.','hY.oY.oY.','hr.or.or.','hr.or.or.','hY.oY.oY.','rr.rr.rr.'],
  ['.PPPHHH..','pWPPPWhb.','pWPPlWhb.','pWPglWhb.','pWPPlWhb.','pWPPpWhb.','pWPPCWhb.','pWPccWhb.','pWPPPWhb.','mhhHHhmm.'],
  ['...yy....','.Ybyyby..','..yyyaa..','.YaaayyA.','yya.D.ayy','yya.D.ayy','.YaaayyA.','..yyyaa..','.ayyyya..','...aa....'],
]
const tints: Tint[] = [
  {},
  { i: 'H', c: 'y', C: 'A', r: 's', l: 'y', g: 'a', y: 's', a: 'n' },
  { i: 'L', c: 'g', C: 'G', r: 'g', l: 'R', g: 'r', y: 'c', a: 'C' },
]
export function samples(pen: Brush, kind: number, variant: number) {
  const sprite = specimens[kind]
  for (let i = 0; i < 3; i++) {
    const u = (kind === 1 ? 9 : 8) + 12 * i
    const tint = tints[(variant + i) % tints.length]
    stained(pen, tint).sprite(u, 8, sprite)
  }
}
