/**
 * 给上线用的构建。
 *
 * public/ 里有 45MB 是参考素材（raw 是原始视频、clips 是扒出来的音频），
 * 只有做音频看板的时候才用得上，线上完全不需要——
 * vite 会把整个 public/ 原样拷进 dist，所以这里构建完再删掉。
 * 看板本身（studio.html）也是开发工具，不上线。
 */
import { rm, stat } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'dist')

execFileSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit' })

const drop = ['raw', 'clips', 'studio.html']
for (const name of drop) {
  await rm(resolve(dist, name), { recursive: true, force: true })
  console.log('  去掉', name)
}

// assets 下面的 studio chunk 也一起清掉
const { readdir } = await import('node:fs/promises')
for (const f of await readdir(resolve(dist, 'assets'))) {
  if (f.startsWith('studio-')) {
    await rm(resolve(dist, 'assets', f))
    console.log('  去掉 assets/' + f)
  }
}

const size = execFileSync('du', ['-sh', dist]).toString().split('\t')[0]
console.log(`\n上线包：${size}  →  ${dist}`)
