import { drawer, mug, oak, type Painter } from './furniturePixels'

export const coffee: Painter = (pen, v, time, on) => {
  const { box, sprite } = pen
  box('d', 1, 17, 32, 15)
  box('b', 2, 20, 30, 11)
  drawer(pen, 2, 21, 15, 5)
  drawer(pen, 2, 26, 15, 5)
  sprite(18, 21, [
    'hhoooooooooobm',
    'hbbbbbbbbbbobm',
    'hbmmmmmmmmmobb',
    'hbbooooooomobb',
    'hbboYaoooomobb',
    'hbboaabooomobb',
    'hbbooooooomobb',
    'hbbooooooomobb',
    'hooooooooooobb',
    'bbbbbbbbbbbbmm',
  ])
  oak(pen, 34, 11, 7)
  // 压力表、双出水口、蒸汽棒与接水盘
  sprite(2, 0, [
    '...nssssssssssn....',
    '..sIIISSSSSSSSsn...',
    '.sSSsssssssssssnN..',
    '.nNNNNNNNNNNNNnnN..',
    'nsssssnnnnnnnnnnnN.',
    'sSSSSsaYYyaSssssnN.',
    'sSrugayWWPyansYynN.',
    'sSUGGatWNWyaNNaanN.',
    'sSSsssaayyaSssnnnN.',
    'NnNNNNNNNNNNNNNNNN.',
    '.nsN..snnN..nnNnsN.',
    '.nsN...aa...snN.sN.',
    '.nsN........snN..n.',
    '.nsN........snN..n.',
    '.nsN........snN....',
    'nISssnsnsnsnsssnN~~',
    'sSSSSSSSSSSSSssnN~~',
    'nnnnnnnnnnnnnnnNN~~',
  ])
  mug(pen, 8, 12)
  if (on) box('b', 9, 11, 1, 2 + (Math.floor(time * 4) % 2))
  sprite(23, 4, [
    '...mmmm...',
    '.mbohhobm.',
    '.mbbbbbbm.',
    '..sWWSSn..',
    '.sIcccssn.',
    '.cSbbbmmn.',
    '.cWombmbn.',
    '.cSpppptn.',
    '.cWobbbmn.',
    '..nnnnnn~~',
  ])
  mug(pen, 22, 14, v % 2 === 0)
}

export const water: Painter = ({ sprite, box }, _v, time, on) => {
  sprite(0, 0, [
    '....CCCCCC....',
    '...cIIIIiic...',
    '..cIiiiccccC..',
    '..iIcccccicC..',
    '..iiciiiiicC..',
    '..iIcccccccC..',
    '..iIccccccCC..',
    '..ciccccccCC..',
    '..CcciccccCC..',
    '.tPciiiiccCpt.',
    'tWPPsCCCCsPvps',
    'PWPPPPPPPPpptn',
    'PpprruppcCcptn',
    'WPnRruNNiccNtn',
    'WPnNunsssCNntn',
    'WPnNnnnnnnnntn',
    'WPnNnnnnnnnntn',
    'WPnssssssssntn',
    'Pptttttttttttn',
    'PWPPPPPPPPpptn',
    'PpWPPPPPPPPptn',
    'PpWPPPPPPPPptn',
    'PpWPPPPPPPPptn',
    'PpWPPPPPPPPptn',
    'Pppppppppppttn',
    'tsssssssssssnN',
    '.nnnnnnnnnnnn.',
  ])
  if (on) {
    const rise = Math.floor(time * 4) % 5
    box('I', 6, 7 - rise)
    box('i', 8, 7 - ((rise + 2) % 5))
    box('i', 9, 15, 1, 2)
  }
}

export const printer: Painter = ({ box, sprite }, _v, time, on) => {
  sprite(0, 0, [
    '...nnnnnnnnnnnnnnnnnn...',
    '..sIIIIIIIIIIIIIIIISsn..',
    '.sIISSSSSSSSSSSSSSSSssn.',
    '.sISSSSSSSSSSSSSSSSSssn.',
    '.sIIIIIIIIIIIIIIIIISssn.',
    '.nnnnnnnnnnnnnnnnnnnnnN.',
    'sIIIIIIIIIIInnNnnnnnnnNn',
    'sSSSSSSSSSSnNiicNgyruNns',
    'nnnnnnnnnnnnNcccNGaUuNns',
    'SISNNNNNNNNNNNNNNNNnsssn',
    'SISNnnnnnnnnnnnnnnNnNNNn',
    'SISNnnnnnnnnnnnnnnNnsssn',
    'SISNssssssssssssssNnNNNn',
    'sSsNNNNNNNNNNNNNNNNnsssn',
    '.nnnnnnnnnnnnnnnnnnnnnN.',
    '..NSSSSSSnnnnnnSSSSSsN..',
    '..NSSSSSSSSSSSSSSSSSsN..',
    '..NnnnnnnnnnnnnnnnnnnN..',
    '..NIIISSSnnnnnnSSSSSsN..',
    '..NSSSSSSSSSSSSSSSSSsN..',
    '..NsssssssssssssssssnN..',
    '..NNNNNNNNNNNNNNNNNNNN..',
  ])
  const sheet = on ? Math.floor(time * 3) % 4 : 0
  box('P', 5, 11, 12, 1 + sheet)
  box('W', 5, 12 + sheet, 12)
  box('S', 6, 11, 6)
  if (on) box('L', 17, 7)
}
