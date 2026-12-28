import type { Brush } from './humanPixels'
import type { Look, Direction } from './humanLook'

const fronts = [
  '.CWWaWWu. CCwWiWwcu CccRyrccu CccwRvcuz ucccyucuz ucccuucuz ucccyucuz uCccuucuz zcuuzuuzz .zz...zz.',
  '.CWWaWWu. CCcWWWccu Ccccvcccu Ccccvuccz ucccyuccz ucccuuccz ucccyuccz uCccuuCuz ucccyucuz zccucucuz .zzzzzzz.',
  '.rRRRRrr. RRRRRRrrr rrrrRrrrz CcWcRrWcu uCccRrucz uccyRryuz ucccrrccz bbbYgbbbk uccyucyuz ucccuuccz Ccuuzuuuz uuuu.uuuz zzz..zzzz',
  '.WWwaWwv. WWvcWcvWv WwWcccWwv WwvWcWvwo wWwvcvwwo wwvWcWvvo wWwvcvwvo wwowcwPpo wvwwcwwvo Wwwwcwwvo wwwvuvvvo wvvo.owvo ooo...ooo',
  '.CWWaWWu. CCWRyRWcu CcWWrWWcu CcWwwwWuz ucWwvwWuz uWwwwwwvz zrrrYrrrz cWwwwwwvu cWwwvvwvu Cwwwwwwvu Wwvvwvvwv vWvWvWvWv .zzzzzzz.',
  '.CWWaWWu. bCWvWvCub blCwvwclb blkcyccbk zbccccpbk ucccywWvz ucccuWWvz ucccyucuz uuuuuuuuz .zzzzzzz.',
]
const back = [
  '.CWWvWWu. CCcwwwccu CccCccccu Cccccccuz uccccccuz uccccccuz uccccuuuz zubbygubz uccuuucuz .zzzzzzz.',
  '.CWWvWWu. CCcwwwccu CccCccccu Cccccccuz uccccccuz uccccccuz uccccccuz uccccuuuz uuuuuuuuz zccucucuz .zzzzzzz.',
  '.RRRRRrr. RRRRRRrrr rrrrrrrrz Ccccccccu uCCcucCuz uccuuuucz uccccucuz bbbbybbbk ucccucucz ucccuuccz Ccuuzuuuz uuuu.uuuz zzz..zzzz',
  '.WWvvWWv. WWwwwwwvo WwWwwwWvo Wwwwvwwvo wwwwvwwvo wwwwvwwvo wwvvyvvvo oowvvvwvo wwwwvwwvo Wwwwvwwvo wwwvovvvo wvvo.owvo ooo...ooo',
  '.CWWvWWu. CWcccccWu CwWcccWvu CccWcWcuz ucccWccuz uccWcWcuz rrrrYrrrr ucRRrRRuz ucRrurRuz uccccccuz Cccccccuu ccccuccuu .zzzzzzz.',
  '.CWWvWWu. bbCcccCbb bLLLlllbb blllllllb bbbbybbbk bllLYllbk bbblglbbk blLLLLlbk blbbbbbbk bllylylbk .kkkkkkk.',
]
const profiles = [
  '.CCvwcu. CCcccuvu Cccccuvu Cccccccz uccccccz uccccccz uccccucz ubbybubz uccuucuz .zzzzzz.',
  '.CCvwcu. CCcccuvu Cccccuvu Cccccccz uccccccz uccccccz uccccucz uccccuuz uuuuuuuz uccccucz .zzzzzz.',
  '.RRRRrr. RRRRRRrr rrrrrrrr CCcccucR uccccuRr uccccuRr ucccucrr bbbbbbbk uccccucz uccccuuz Ccccuuuz uuuuuuzz zzz..zz.',
  '.WWvvWv. WwwwvWcu WwwwvvWu Wwwwvvcu wwwwvvWu wwwwvvcu wwwwvvwu ovvvovwu wwwwvvwu Wwwwvvwu wwwvvvwu wvvvovwu ooo..oo.',
  '.CWWvWu. CCccWcWu CcccWcWu CcccWcWu ucccccWu ucccccWu rrrrrrrr RccccWwu rccccWwu uccccWwu CccccWwu ccccuWwv .zzzzzz.',
  '.bLCWwu. bblCccwu bblbcccw bblbcccw bblbcccu bblbccwv bblbccwv bblcccuz bbluuuuz kkzzzzz.',
]

export function coat({ stamp }: Brush, look: Look, dir: Direction, y: number, seated: boolean) {
  const side = dir === 'left' || dir === 'right'
  const pattern = dir === 'up' ? back : side ? profiles : fronts
  const x = side ? -4 - (seated ? 2 : 0) : -4
  stamp(x, y + 13, seated ? pattern[look.suit].split(' ', 7).join(' ') : pattern[look.suit])
  if (side && look.suit === 5) stamp(x - 2, y + 14, 'blb bLl bll bbb byb bll bbb .kk')
}
