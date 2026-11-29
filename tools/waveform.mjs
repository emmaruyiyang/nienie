// 把 public/clips/*.wav 画成带时间刻度的 SVG，方便一眼看出"捏"发生在第几秒。
// 用法：node tools/waveform.mjs [每行秒数]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const SECONDS_PER_ROW = Number(process.argv[2] || 10)
const ROW_W = 1600
const ROW_H = 110
const PAD_TOP = 26

function readWav(path) {
  const buf = readFileSync(path)
  // 走一遍 chunk，别假设头就是 44 字节
  let off = 12, fmt = null, data = null
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) }
    if (id === 'data') { data = buf.subarray(off + 8, off + 8 + size); break }
    off += 8 + size + (size % 2)
  }
  const n = data.length / 2
  const pcm = new Float32Array(n)
  for (let i = 0; i < n; i++) pcm[i] = data.readInt16LE(i * 2) / 32768
  return { pcm, rate: fmt.rate }
}

function svgFor(id, { pcm, rate }) {
  const dur = pcm.length / rate
  const rows = Math.ceil(dur / SECONDS_PER_ROW)
  const H = PAD_TOP + rows * ROW_H + 10
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ROW_W}" height="${H}" viewBox="0 0 ${ROW_W} ${H}" font-family="ui-monospace, monospace">`,
    `<rect width="${ROW_W}" height="${H}" fill="#fff"/>`,
    `<text x="8" y="16" font-size="13" fill="#111">${id} · ${dur.toFixed(2)}s · 每行 ${SECONDS_PER_ROW}s</text>`,
  ]

  for (let r = 0; r < rows; r++) {
    const t0 = r * SECONDS_PER_ROW
    const t1 = Math.min(dur, t0 + SECONDS_PER_ROW)
    const top = PAD_TOP + r * ROW_H
    const mid = top + ROW_H / 2
    const x = (t) => ((t - t0) / SECONDS_PER_ROW) * ROW_W

    // 刻度：每 0.5s 一根细线，每 1s 一根粗线 + 标注
    for (let t = Math.ceil(t0 * 2) / 2; t <= t1; t += 0.5) {
      const whole = Math.abs(t - Math.round(t)) < 1e-6
      out.push(`<line x1="${x(t).toFixed(1)}" y1="${top}" x2="${x(t).toFixed(1)}" y2="${top + ROW_H - 14}" stroke="${whole ? '#ccc' : '#eee'}" stroke-width="1"/>`)
      if (whole) out.push(`<text x="${(x(t) + 3).toFixed(1)}" y="${top + ROW_H - 3}" font-size="10" fill="#999">${t.toFixed(0)}s</text>`)
    }
    out.push(`<line x1="0" y1="${mid}" x2="${ROW_W}" y2="${mid}" stroke="#eee"/>`)

    // 波形：每像素取一段的最大绝对值，画成竖条
    const a = Math.floor(t0 * rate)
    const b = Math.floor(t1 * rate)
    const step = Math.max(1, Math.floor((b - a) / ROW_W))
    let d = ''
    for (let px = 0; px < ROW_W; px++) {
      const s0 = a + px * step
      if (s0 >= b) break
      let peak = 0
      for (let k = 0; k < step; k++) peak = Math.max(peak, Math.abs(pcm[s0 + k] ?? 0))
      const h = peak * (ROW_H / 2 - 16)
      d += `M${px} ${(mid - h).toFixed(1)}V${(mid + h).toFixed(1)}`
    }
    out.push(`<path d="${d}" stroke="#111" stroke-width="1" fill="none" opacity="0.85"/>`)
  }
  out.push('</svg>')
  return out.join('\n')
}

mkdirSync('waveforms', { recursive: true })
const index = JSON.parse(readFileSync('public/clips/index.json', 'utf8'))
for (const c of index) {
  const wav = readWav(`public/clips/${c.id}.wav`)
  writeFileSync(`waveforms/${c.id}.svg`, svgFor(`${c.id}  ←  ${c.source.slice(0, 30)}`, wav))
  console.log(`waveforms/${c.id}.svg`)
}
