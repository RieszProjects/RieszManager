import type { Decor } from './decor'
import { stamp, type Plot } from './gardenPixels'

// The same twelve-pixel badge is worked into the threshold, the north
// wall and the journal. The silhouette, not just its colour, identifies a wing.
const seals = [
  { enamel:'#465573', rows:[
    '........w...', '.....y..y...', '....www...y.', '...ywwwy....',
    'w...wwy..yy.', '..yyyyyyy...', '.yywwwy.....', 'y..ywyy..w..',
    '....yy......', '.w....y.y...', '......w.....',
  ]},
  { enamel:'#37747a', rows:[
    '...w.....ww.', '.......y....', '.....yyww...', 'y..yywwwwyy.',
    'yyyywwwyywyy', '.yyyyyyy.yyy','yyyyywyyyyy.','y..yyyayy...',
    '.....ya.....', '..ww........','..y.......w.',
  ]},
  { enamel:'#486d4a', rows:[
    '......yyyyww', '....yyywwwwy', '....yywww.yy', 'wy..yww.yyy.',
    'www..wyyyy..', '.ywww.yyy...', '..yyy.y...wy','....yy..ywww',
    '.....yyyyyy.', '....yy......', '....y.......',
  ]},
  { enamel:'#8a4540', rows:[
    '.........yy.', '....yyywwyy.', '...ywwwyyyy.', '...yyyy..yy.',
    '...yy....yy.', '...yy....yy.', '...yy..ywwy.', '...yy.ywwyy.',
    '.ywwy..yyy..', 'ywwwy.......', '.yyy........',
  ]},
  { enamel:'#855574', rows:[
    '..ww....ww..', '.wywy..wywy.', '.wywy..wywy.', '..wwy..yww..',
    '..wwwwwwww..', '.wwwwwwwwww.', '.ww.wwww.ww.', '.wwwwyywwww.',
    '..ywwwwwwy..', '....yyyy....', '..yyyyyyyy..',
  ]},
  { enamel:'#975532', rows:[
    '..ww..w.....', '....w..yyyyy', '.yyy...wwwww', '..y....y..yy',
    '.wwwww.y..yy', 'ywwwwwwyyyyy','yyyyyyyyyyyy','ayyyyyyyyyya',
    '.wwy..ywwwy.', '.yay..ywawy.', '..y....yyy..',
  ]},
]

// A woven, foreshortened version sits flush with the floor between the posts.
export function inlay(p: Plot, x: number, y: number, seed: number) {
  const {enamel, rows} = seals[seed % seals.length]
  for (let j = -7; j <= 7; j++) {
    const half = 15 - Math.max(0, Math.abs(j)-3)*2
    p('#b98d58', x-half, y+j, 2*half+1)
    if (Math.abs(j)<7) p('#f3d6a1', x-half+2, y+j, 2*half-3)
    if (Math.abs(j)<6) p(enamel, x-half+3, y+j, 2*half-5)
  }
  stamp(p, {w:'#fff0ce',y:'#eac68c',a:'#c89460'}, x-6, y-4, rows.filter((_,i)=>i!==2 && i!==8))
}

export function crest(p:Plot, x:number,y:number,seed:number,large=false) {
  const {enamel,rows}=seals[seed%seals.length]
  const radius=large?15:11
  for(let j=-radius;j<=radius;j++){
    const u=Math.floor(Math.sqrt((radius+.25)**2-j*j))
    const stroke=Math.abs(j)
    p('#402e2844',x-u+1,y+j+2,2*u+1)
    p('#774728',x-u,y+j,2*u+1)
    if(stroke<radius)p(j<0?'#ffe4a0':'#c89b59',x-u+1,y+j,2*u-1)
    if(stroke<radius-1)p(enamel,x-u+2,y+j,2*u-3)
  }
  stamp(p,{w:'#fff5cd',y:'#ffd783',a:'#bc854d'},x-6,y-5,rows)
  if(large)for(const d of [-1,1]){
    p('#f7d48e',x+10*d-1,y,3)
    p('#f7d48e',x+10*d,y-1,1,3)
    p('#fff4db',x,y+10*d,1,2)
  }
}

export function banner(p:Plot,x:number,top:number,seed:number,theme:Decor){
  const y=top-44
  const cloth=theme.runner
  p('#603b2b',x-29,y,58,3)
  p('#eeba67',x-28,y,56)
  for(const d of [-1,1]){
    p('#9f672f',x+29*d-2,y-1,5,5)
    p('#ffe5a2',x+29*d-1,y,3,2)
  }
  for(let i=-22;i<=22;i++){
    const h=41-Math.floor(Math.abs(i)*.32)
    p('#51322340',x+i+2,y+4,1,h)
    p(cloth.d,x+i,y+1,1,h)
    p(Math.abs(i)===20?cloth.s:cloth.f,x+i,y+2,1,h-3)
    p(cloth.h,x+i,y+h-2)
  }
  crest(p,x,y+19,seed,true)
}
