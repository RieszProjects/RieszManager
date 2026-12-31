import { type Brush, type Tone } from './furniturePixels'

// The third task at a workbench uses a different silhouette from its two
// neighbours. A negative phase always leaves the tool at rest.
function spell({ sprite }: Brush, x: number, u: number, y: number, f: number) {
  const v = y - (f < 0 ? 12 : 15 + Math.floor(Math.sin(f) * 2))
  sprite(x, y - 6, [
    '...annnnnannnnna...',
    '.amNWPPPPmPPPPWNam.',
    'aNPPWWWWPpPWWWWPPNa',
    'annnssssnnnssssnnna',
    'aayyyyyyYYYyYYYYyaa',
    'AAAbbbbbAAAbbbbbAAA',
  ])
  sprite(x + 4, v - 5, [
    '.....I.....',
    '....iIic...',
    '...iWIiic..',
    '..iWWIiiic.',
    '.CIWiiiiicC',
    '.cIiiiiccCC',
    '..ciYicccC.',
    '...cYcccC..',
    '....icCC...',
    '.....CC....',
  ])
  sprite(u, y - 10, [
    '..yy..yy....',
    '..WW..II....',
    '..WP..iC....',
    '.WPp..iCc...',
    'WWPPpIiiic..',
    'WYYypIllgc..',
    'pYyapclggC..',
    '.AAa..ggC~~.',
  ])
  if (f >= 0) {
    sprite(x + (f < 3 ? 1 : 15), v + f - 3, ['.Y.', 'YWY', '.Y.'])
    sprite(x + 4, y - 8, ['Y...W....Y.', '..Y...Y....'])
  }
}

function lens({ sprite, box }: Brush, x: number, u: number, y: number, f: number) {
  sprite(x, y - 19, [
    '....NNN............',
    '...nSsNN...........',
    '....nSnNN..........',
    '.....nSnNNnnnn.....',
    '......nSnNNIisn....',
    '.......nNySnCcn....',
    '........NNNsCcn....',
    '.........ynnnCn....',
    '.........NNnscn....',
    '............snN....',
    '...SIiiiiiiinSN....',
    '...nNSnnnnnnnSN....',
    '...........nSsan...',
    '...........nSyaN...',
    '..........nsnnN....',
    '........nsSSnN.....',
    '....nnnSSSSSSnn....',
    '...nSSSSsssssssN...',
    '...NNNNNNNNNNNNN...',
  ])
  sprite(u, y - 8, [
    '....jjjjjj..',
    '...jWIlIlIj.',
    '....jcccccj.',
    '..cccccc....',
    '.cIiLIIic...',
    'cILIifLIiC..',
    'ciifiiiccC..',
    '.ccccccc~...',
  ])
  if (f >= 0) {
    box(f % 3 ? 'Y' : 'W', x + 9, y - 9, 2, 1)
    box('L', u + 3 + f, y - 3)
  }
}

function drafting({ sprite, box }: Brush, x: number, u: number, y: number, f: number) {
  sprite(x, y - 18, [
    '...AA.........AA...',
    '.mmhhhhhhhhhhhhhom.',
    'mYcccccccccccccccom',
    'mYcCiiCCIiCicCcccom',
    'mYcCicCCIiCicicccom',
    'mYcCicCIiICicicccom',
    'mYcCiiiiiiiiiicccom',
    'mYcCiccciiiiiccccom',
    'mYcCiccciiiiiccccom',
    'mYcCiiiicccciicccom',
    'mYcCcccccccccicccom',
    'mYcccccccccccccccom',
    'mYIIIIIIIIIIIIIIIom',
    'mhhhoooooooohhhhhom',
    '.mmmmmmmmmmmmmmmmm.',
    '...om....bm...om...',
    '..omm....md...mom..',
    '.mmm~~~~~mm~~~~mmm.',
  ])
  sprite(u, y - 9, [
    '....ayY.....',
    '..ayYYYya...',
    '.ayWYyyaya..',
    '.aWYyyyaaa..',
    'aWYYYYyyyaa.',
    'aYYYYyyyyyaA',
    'aYYaaaaaaaaA',
    '.AAAAAAAAA~.',
  ])
  if (f >= 0) box('W', x + 4 + f, y - 12, 1, 5)
}

function archive({ sprite }: Brush, x: number, u: number, y: number, f: number) {
  sprite(x, y - 18, [
    '........nn........',
    '......nnSSnn......',
    '....nnnnnnnnnn....',
    '...nhhhnnhhhoon...',
    '..nhWPPphPPPpoon..',
    '..noWPPpoPPppoon..',
    '..nonPnpopnPnbon..',
    '..noPpppYopppbon..',
    '..noobooYooboobn..',
    '...nooYooYoYoan...',
    '...nhooboboobon...',
    '...nhhhoooobbbn...',
    '....nbbboobbbn....',
    '.....byb..byb.....',
    '...rrrrrrrrrrrm...',
    '...uWWppppppppu...',
    '..gllllllllllgG...',
    '..GPPPPPPPPpppG...',
  ])
  sprite(u, y - 11, [
    '.r..r..r....',
    'HHHHHHHHH...',
    'pWPpWPpWP...',
    'pWPpWPpWP...',
    'pWPpWPpWP...',
    'mhhhhhhhhom.',
    'mooooooobbm.',
    'moyYYYYyabm.',
    'moyaYYaaAbm.',
    'mmmmmmmmmmm.',
  ])
  if (f === 2) sprite(x + 4, y - 12, ['nnnn.nnnn'])
}

function scroll({ sprite, box }: Brush, x: number, u: number, y: number, f: number) {
  sprite(x, y - 19, [
    '.mhhhhhhhhhhhhhhhm.',
    'mYyYYYYYYYYYYYYYyyA',
    '.aPPPPPPPPPPPPPPPa.',
    '..gPWWWWWWWWWWWPg..',
    '..gPWWWWWWWRrWWPg..',
    '..gPWWWWWWWRRWWPg..',
    '..gPWWWWWWWWWWWPg..',
    '..gPWWWWWsWWWsWPg..',
    '..gPWWWcsssWssWPg..',
    '..gPWcsssssccsWPg..',
    '..gPLflcIIiiccWPg..',
    '..gPllIIIIIIIiiPg..',
    '..gPjllIIIiiiffPg..',
    '..gPWWWPPPPPPPPPg..',
    '.aPPPPPPPPPPPPPPPa.',
    '.mhhhhhhhhhhhhhhhm.',
    '..mmmmmmmmmmmmmmm..',
    '...om.........om...',
    '..mmm~~~~~~~~~mmm..',
  ])
  sprite(u, y - 6, ['..NN...NN...', '.nsSn.nsSn..', 'nnnnN.nssn..', 'nsnsN.nnnn..', 'NNNNN.NNNN..'])
  if (f >= 0) box('r', x + 12, y - 6, 1 + (f % 3))
}

function rover({ sprite, box }: Brush, x: number, u: number, y: number, f: number) {
  const body: Tone = f >= 0 ? 'I' : 's'
  sprite(x, y - 16, [
    '...NN.........NN...',
    '...nya.......ayn...',
    '...nyyaaaaaaayyn...',
    '...aYYYYYYYYYyya...',
    '..ayyyYyYyYyyyyya..',
    '..aynNNNNNNNNNnya..',
    '..AyNNNNNNNNNNNya..',
    '..AynNNNNNNNNNnya..',
    '...AaaaayYyaaaaA...',
    '....nsyyyayyyssn...',
    '...nySnnnnnnnSayn..',
    '..nSsn.YYrYY..nsSn.',
    '...nnn.aylya..nnn..',
    '....nSn.....nSn....',
    '...nnssn...nssnn...',
    '...NNNNN~~~NNNNN...',
  ])
  for (const i of [5, 12]) box(body, x + i, y - 10, 2, f === 4 ? 1 : 2)
  sprite(u, y - 11, [
    '..bb....bb..',
    '.bYYb..bYYb.',
    'bYyyYbbyyyYb',
    '.bYYb..bYYb.',
    '..bn....bn..',
    '..ns....ns..',
    '..ns....ns..',
    '..ns....ns..',
    '..nssssssn..',
    '.nnnnnnnnnn.',
  ])
  if (f >= 0) sprite(x + 7, y - 19 - Math.floor(f / 3), ['..y..', '.yWy.', '..y..'])
}

export const projectsInProgress = [spell, lens, drafting, archive, scroll, rover]
