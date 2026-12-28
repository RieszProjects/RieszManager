import { symlinkSync, lstatSync, realpathSync, cpSync } from 'node:fs'

// Resolve shared sources against the game's own dependency tree.
const source = '../frontend/src'
const current = lstatSync('.shared', { throwIfNoEntry: false })
if (!current) symlinkSync(source, '.shared', 'junction')
else if (!current.isSymbolicLink() || realpathSync('.shared') !== realpathSync(source)) {
  throw new Error('请将旧的 .shared 构建缓存移出目录后重新安装')
}
cpSync('../frontend/public', 'public', { recursive: true })
