import { useLayoutEffect, useRef } from 'react'
import { pixels, stamp } from '../art/gardenPixels'
import { basin, shopfront } from './symbols'

// prettier-ignore
const glyphs = {
  hallMini: ['.kkkkkk..','kwwwwwwk.','kwbwbwwk.','kwwwwwwkk','.kkwkkkyk','..kkkyyyk','....kkkyk','.......kk','.........'],
  cupMini: ['..k.k....','...k.k...','.........','kkkkkkk..','kwwwwwkkk','kgggggk.k','.kwwwkkk.','..kkk....','kkkkkkkk.'],
  lobby: [
    '..kkkkkkkk...',
    '.kwwwwwwwwk..',
    'kwwwwwwwwwk..',
    'kwbwbwbwwwk..',
    'kwwwwwwwwwkk.',
    'kwwwwwwwwwkyk',
    '.kkwwkkkkkkyk',
    '..kwkbyyyyyyk',
    '..kkkbyyyyyyk',
    '.....kkkkmyk.',
    '.........kyk.',
    '..........kk.',
    '.............',
  ],
  tea: [
    '...k..k......',
    '..kwkkwk.....',
    '...kwkkwk....',
    '...kk.kk.....',
    'kkkkkkkkk....',
    'kwhhhhhwkwwk.',
    'kwwwwwwhk..wk',
    'kwggggghk..wk',
    '.kwwwwhkwwwk.',
    '..kwwhk.kkk..',
    '...kkk.......',
    'khhhhhhhhhhk.',
    '.kkkkkkkkkk..',
  ],
  search: ['...kkkk......','..kyyyykk....','.kyhwwwygk...','kyhwwggggk...','kywwgggggk...','kywggggggk...','kygggggwyk...','.kygggwykk...','..kyyyykkak..','...kkkk.kaak.','.........kaak','..........kak','...........k.'],
  up: ['.............','.....kkk.....','.....kyk.....','.....kyk.....','.....kyk.....','.kkkkkykkkkk.','.kyyyyyyyyyk.','.kkkkkykkkkk.','.....kyk.....','.....kyk.....','.....kyk.....','.....kkk.....','.............'],
  down: ['.............','.............','.............','.............','.............','.kkkkkkkkkkk.','.kyyyyyyyyyk.','.kkkkkkkkkkk.','.............','.............','.............','.............','.............'],
  centre: ['......k......','....kkakk....','..kkhhahhkk..','..khggggghk..','.khggwwwgghk.','.khgwrtrwghk.','kaaawtttwaaak','.khgwrtrwghk.','.khggwwwgghk.','..khggggghk..','..kkhhahhkk..','....kkakk....','......k......'],
  fit: ['.............','.kkkkk.kkkkk.','.kyyyk.kyyyk.','.kykkk.kkkyk.','.kyk.....kyk.','.kkk.....kkk.','......r......','.kkk.....kkk.','.kyk.....kyk.','.kykkk.kkkyk.','.kyyyk.kyyyk.','.kkkkk.kkkkk.','.............'],
  back: ['.............','....k........','...kyk.......','..kyyk.......','.kyyykkkkkk..','kyyyyyyyyyyk.','.kyyykkkkkyyk','..kyyk...kkyk','...kyk....kyk','....k.....kyk','.........kyk.','.........kk..','.............'],
  cross: ['.............','..h.......h..','.hwh.....hwh.','..hwh...hwh..','...hwh.hwh...','....hwhwh....','.....hwh.....','....hwhwh....','...hwh.hwh...','..hwh...hwh..','.hwh.....hwh.','..h.......h..','.............'],
  stairs:['..........kk.','........kkhk.','......kkyyyk.','......khkkhk.','....kkkyaahk.','....khyyyyak.','..kkkykkkkak.','..khyaaaaahk.','kkkyyyyyyyak.','khkkkkkkkkak.','kyhhhhhhhhhk.','kkkkkkkkkkkk.','.............'],
  ribbon:['..kkkkkkkkk..','..krrrrrrtk..','..krhhhhhtk..','..krhrtrhtk..','..krrhwhrrk..','..krhrtrhtk..','..krrrhrrtk..','..krrrrrrtk..','..krrrtrrtk..','..krrt.rrtk..','..krt...rtk..','..kt.....tk..','..k.......k..'],
  pin:['....kkkkk....','..kkyyyyykk..','.kyrrrrrrryk.','.kyrwwrrrryk.','.kyrwwwrrtyk.','.kyrrwrrttyk.','..kyrrrttyk..','...kytttyk...','....khyhk....','.....khk.....','.....khk.....','......k......','......k......'],
  compass:['......t......','......r......','..y..trt..y..','...ktrhtrk...','...krrhrrk...','..kkkhwhkkk..','kyyyhwwwhyyyk','..kkkhwhkkk..','...kggwggk...','...kkgwgkk...','..y..kgk..y..','......g......','......k......'],
  arrow: ['....k....','....kk...','....kyk..','....kyyk.','....kyyyk','....kyyk.','....kyk..','....kk...','....k....'],
} as const

const ink = {
  b: '#365578',
  m: '#cf8239',
  k: '#4c3927',
  a: '#a8753f',
  y: '#f1be61',
  h: '#ffe2a0',
  w: '#fffbe1',
  g: '#50867b',
  r: '#df6042',
  t: '#98392d',
}

export function MapIcon({ kind }: { kind: keyof typeof glyphs | 'court' | 'shop' }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = kind === 'shop' || kind === 'court' ? 26 : glyphs[kind].length
  useLayoutEffect(() => {
    const c = canvas.current!.getContext('2d')!
    c.clearRect(0, 0, size, size)
    const draw = pixels(c, false)
    if (kind === 'shop') shopfront(draw, 13, 11)
    else if (kind === 'court') basin(draw, 13, 15)
    else stamp(draw, ink, 0, 0, [...glyphs[kind]])
  }, [kind, size])
  return <canvas ref={canvas} className={'guide-icon icon-' + kind} width={size} height={size} aria-hidden />
}
