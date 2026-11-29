// 把 audio/raw/ 里的视频音轨抽成 public/clips/clip-N.wav（单声道 48k），
// 并写一份 index.json 给 slicer.html 读。
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, extname } from 'node:path'

const RAW = 'audio/raw'
const OUT = 'public/clips'
const RAW_OUT = 'public/raw'      // 原视频也放一份，看板里要边看边听
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.mp3', '.m4a', '.wav', '.aac'])

mkdirSync(OUT, { recursive: true })
mkdirSync(RAW_OUT, { recursive: true })

const files = readdirSync(RAW)
  .filter((f) => !f.startsWith('.') && VIDEO.has(extname(f).toLowerCase()))
  .sort()

if (!files.length) {
  console.log(`${RAW} 里没有找到视频/音频文件`)
  process.exit(0)
}

const index = []
files.forEach((f, i) => {
  const id = `clip-${i + 1}`
  const out = join(OUT, `${id}.wav`)
  execFileSync('ffmpeg', ['-y', '-i', join(RAW, f), '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', out], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const dur = Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out])
      .toString()
      .trim()
  )
  const ext = extname(f).toLowerCase()
  const isVideo = ['.mp4', '.mov', '.m4v', '.webm', '.mkv'].includes(ext)
  let video = null
  if (isVideo) {
    video = `/raw/${id}${ext}`
    copyFileSync(join(RAW, f), join(RAW_OUT, `${id}${ext}`))
  }
  index.push({ id, url: `/clips/${id}.wav`, video, source: f, duration: dur })
  console.log(`${id}  ${dur.toFixed(1)}s  ←  ${f}`)
})

writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2))
console.log(`\n写好 ${OUT}/index.json，现在 npm run dev 后打开 /studio.html`)
