import { makeLook } from '../art/human'
import type { Identity, Profile } from '../cards/service'
import type { Person } from '../data'
import type { Worker } from './life'
import { hash } from './seed'

const surnames = [
  '星野',
  '小川',
  '白石',
  '望月',
  '千叶',
  '远山',
  '森川',
  '宫泽',
  '有栖川',
  '春日',
  '朝仓',
  '山下',
  '藤原',
  '水野',
  '佐仓',
  '橘',
  '青木',
  '北原',
  '雨宫',
  '吉川',
  '浅野',
  '高桥',
  '新田',
  '风间',
]
const givenNames = [
  '艾莉丝',
  '诺尔',
  '米洛',
  '薇拉',
  '艾莉娅',
  '雨果',
  '妮娜',
  '菲利克斯',
  '克莱奥',
  '里昂',
  '艾薇',
  '西奥',
  '爱丽丝',
  '埃米尔',
  '卢卡',
  '露娜',
  '克拉拉',
  '莉莉',
  '儒勒',
  '艾达',
  '芬恩',
  '艾尔莎',
  '雷米',
  '奥斯卡',
  '索菲亚',
  '伊莱',
  '罗丝',
  '约纳斯',
  '麦克斯',
  '莉娅',
  '罗宾',
  '安雅',
]

function internName(key: number) {
  const surname = surnames[key % surnames.length]
  // Keep the original three hash slots per given name so returning interns
  // keep their name when the roster is reordered or reloaded.
  const index = Math.floor(key / (3 * surnames.length))
  return surname + givenNames[index % givenNames.length]
}

export function identity(p: Person, profile: Profile): Identity {
  const entry = profile.people && Object.hasOwn(profile.people, p.id) ? profile.people[p.id] : undefined
  if (entry) return entry
  const look = makeLook(p.id)
  return {
    name: p.intern ? internName(hash(p.id)) : p.title || '未命名会话',
    look: p.intern ? look.slice(0, 5) + '5' + look.slice(6) : look,
  }
}

// Keep the relationship out of the editable name and the side-chat payload.
export function affiliation(p: Person, staff: ReadonlyMap<string, Worker>) {
  const owner = p.intern && staff.get(p.mentor ?? p.session)?.person
  return owner && !owner.intern ? '（' + (owner.title || '未命名会话') + '）' : ''
}

export function displayName(p: Person, profile: Profile, staff: ReadonlyMap<string, Worker>) {
  return identity(p, profile).name + affiliation(p, staff)
}
