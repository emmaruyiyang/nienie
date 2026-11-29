// 视听看板：左边看视频，右边看波形，任意拖一段起止，试听/循环/导出。
// 选区长度不设上限，自动标记只是参考，可以关掉。
import { sliceBuffer, encodeWav, download } from './wav.js'

const $ = (id) => document.getElementById(id)
const ctx = new AudioContext()
const fmt = (t) => `${t.toFixed(3)}s`

let clips = []
let clip = null            // 当前 index.json 条目
let buffer = null          // AudioBuffer
let marks = []             // 自动标记的时间点（只是参考）
let sel = { in: 0, out: 1 }
let view = { from: 0, to: 1 }   // 细节图的可视范围
let playhead = 0
let playing = null          // {src, startedAt, from, to, loop}
let looping = false

// ---------- 自动标记（可选） ----------
function detectMarks(buf) {
  const HOP = 256
  const d = buf.getChannelData(0)
  const n = Math.floor(d.length / HOP)
  const env = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = 1; j < HOP; j++) { const hp = d[i * HOP + j] - d[i * HOP + j - 1]; s += hp * hp }
    env[i] = Math.sqrt(s / HOP)
  }
  const flux = new Float32Array(n)
  for (let i = 1; i < n; i++) flux[i] = Math.max(0, env[i] - env[i - 1])
  const sorted = Float32Array.from(flux).sort()
  const thresh = sorted[Math.floor(n * 0.98)] * 0.5
  const perSec = buf.sampleRate / HOP
  const out = []
  let last = -1
  for (let i = 1; i < n - 1; i++) {
    if (flux[i] < thresh || flux[i] < flux[i - 1] || flux[i] < flux[i + 1]) continue
    const t = i / perSec
    if (t - last < 0.1) continue
    last = t
    out.push(t)
  }
  return out
}

// ---------- 画 ----------
function fit(canvas) {
  const r = canvas.getBoundingClientRect()
  canvas.width = r.width * devicePixelRatio
  const c = canvas.getContext('2d')
  c.setTransform(devicePixelRatio, 0, 0, 1, 0, 0)
  return { c, W: r.width, H: canvas.height }
}

function drawWave(c, W, H, from, to) {
  const d = buffer.getChannelData(0)
  const sr = buffer.sampleRate
  const a = Math.max(0, Math.floor(from * sr))
  const b = Math.min(d.length, Math.ceil(to * sr))
  const step = Math.max(1, Math.floor((b - a) / W))
  c.strokeStyle = '#111'
  c.lineWidth = 1
  c.globalAlpha = 0.85
  c.beginPath()
  for (let x = 0; x < W; x++) {
    const s0 = a + Math.floor((x / W) * (b - a))
    let lo = 1, hi = -1
    for (let k = 0; k < step; k++) {
      const v = d[s0 + k] ?? 0
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    c.moveTo(x + 0.5, H / 2 - hi * H * 0.45)
    c.lineTo(x + 0.5, H / 2 - lo * H * 0.45)
  }
  c.stroke()
  c.globalAlpha = 1
}

function drawRuler(c, W, H, from, to) {
  const span = to - from
  // 刻度密度随缩放变化
  const step = span > 20 ? 5 : span > 8 ? 1 : span > 2 ? 0.5 : span > 0.8 ? 0.1 : 0.02
  c.font = '10px ui-monospace, monospace'
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) {
    const x = ((t - from) / span) * W
    c.strokeStyle = '#eee'
    c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H - 12); c.stroke()
    c.fillStyle = '#aaa'
    c.fillText(step < 1 ? t.toFixed(2) : `${t.toFixed(0)}s`, x + 3, H - 2)
  }
}

function drawPanel(canvas, from, to, { handles }) {
  const { c, W, H } = fit(canvas)
  c.clearRect(0, 0, W, H)
  if (!buffer) return
  const x = (t) => ((t - from) / (to - from)) * W

  drawRuler(c, W, H, from, to)

  if ($('marks').checked) {
    c.strokeStyle = 'rgba(17,17,17,0.18)'
    c.beginPath()
    for (const t of marks) {
      if (t < from || t > to) continue
      c.moveTo(x(t), 0); c.lineTo(x(t), 10)
    }
    c.stroke()
  }

  // 选区
  c.fillStyle = 'rgba(17,17,17,0.08)'
  c.fillRect(x(sel.in), 0, Math.max(1, x(sel.out) - x(sel.in)), H - 12)

  drawWave(c, W, H - 12, from, to)

  // 选区边界
  c.strokeStyle = '#111'
  c.lineWidth = handles ? 2 : 1
  for (const t of [sel.in, sel.out]) {
    c.beginPath(); c.moveTo(x(t), 0); c.lineTo(x(t), H - 12); c.stroke()
  }
  if (handles) {
    c.fillStyle = '#111'
    c.fillRect(x(sel.in), 0, 16, 13)
    c.fillRect(x(sel.out) - 16, 0, 16, 13)
    c.fillStyle = '#fff'
    c.font = '9px ui-monospace, monospace'
    c.fillText('in', x(sel.in) + 3, 10)
    c.fillText('out', x(sel.out) - 14, 10)
  }

  // 播放头
  c.strokeStyle = '#e4572e'
  c.lineWidth = 1.5
  c.beginPath(); c.moveTo(x(playhead), 0); c.lineTo(x(playhead), H - 12); c.stroke()
}

function redraw() {
  if (!buffer) return
  drawPanel($('overview'), 0, buffer.duration, { handles: false })
  drawPanel($('detail'), view.from, view.to, { handles: true })
  $('range').textContent =
    `起 ${fmt(sel.in)}   止 ${fmt(sel.out)}   长度 ${((sel.out - sel.in) * 1000).toFixed(0)} ms`
}

// ---------- 选区交互 ----------
function timeAt(canvas, clientX, from, to) {
  const r = canvas.getBoundingClientRect()
  return from + ((clientX - r.left) / r.width) * (to - from)
}

function bindDrag(canvas, getRange) {
  let mode = null
  let anchor = 0

  canvas.addEventListener('pointerdown', (e) => {
    if (!buffer) return
    const [from, to] = getRange()
    const t = timeAt(canvas, e.clientX, from, to)
    const grab = (to - from) * 0.02   // 把手的命中范围跟着缩放走
    if (Math.abs(t - sel.in) < grab) mode = 'in'
    else if (Math.abs(t - sel.out) < grab) mode = 'out'
    else { mode = 'new'; anchor = t; sel.in = t; sel.out = t; playhead = t }
    canvas.setPointerCapture(e.pointerId)
    redraw()
  })

  canvas.addEventListener('pointermove', (e) => {
    if (!mode || !buffer) return
    const [from, to] = getRange()
    const t = Math.max(0, Math.min(buffer.duration, timeAt(canvas, e.clientX, from, to)))
    if (mode === 'in') sel.in = Math.min(t, sel.out - 0.002)
    else if (mode === 'out') sel.out = Math.max(t, sel.in + 0.002)
    else { sel.in = Math.min(anchor, t); sel.out = Math.max(anchor, t) }
    redraw()
  })

  canvas.addEventListener('pointerup', () => {
    if (mode === 'new' && sel.out - sel.in < 0.004) {
      // 只是点了一下：移动播放头，不动选区
      playhead = sel.in
      sel.in = view.from
      sel.out = Math.min(view.to, view.from + 0.4)
    }
    if (mode) { mode = null; frameView(); redraw() }
  })
}

/** 细节图围着选区，留一点余量 */
function frameView(pad = 0.35) {
  const len = Math.max(sel.out - sel.in, 0.02)
  view.from = Math.max(0, sel.in - len * pad)
  view.to = Math.min(buffer.duration, sel.out + len * pad)
}

bindDrag($('overview'), () => [0, buffer.duration])
bindDrag($('detail'), () => [view.from, view.to])

// 滚轮缩放细节图
$('detail').addEventListener('wheel', (e) => {
  if (!buffer) return
  e.preventDefault()
  const t = timeAt($('detail'), e.clientX, view.from, view.to)
  const k = e.deltaY > 0 ? 1.18 : 1 / 1.18
  view.from = Math.max(0, t - (t - view.from) * k)
  view.to = Math.min(buffer.duration, t + (view.to - t) * k)
  redraw()
}, { passive: false })

// ---------- 播放 ----------
function stop() {
  playing?.src.stop()
  playing = null
  $('video').pause()
  $('play').textContent = '▶ 播放选区 (空格)'
}

function playRange(from, to) {
  stop()
  ctx.resume()
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(ctx.destination)
  src.start(0, from, Math.max(to - from, 0.005))
  playing = { src, startedAt: ctx.currentTime, from, to }
  $('play').textContent = '■ 停止 (空格)'

  const v = $('video')
  if (clip?.video) { v.currentTime = from; v.play().catch(() => {}) }

  src.onended = () => {
    if (playing?.src !== src) return
    if (looping) playRange(from, to)
    else { playhead = to; stop(); redraw() }
  }
}

function tick() {
  if (playing) {
    playhead = Math.min(playing.to, playing.from + (ctx.currentTime - playing.startedAt))
    redraw()
  }
  requestAnimationFrame(tick)
}
tick()

$('play').onclick = () => (playing ? stop() : playRange(sel.in, sel.out))
$('all').onclick = () => playRange(0, buffer.duration)
$('loop').onclick = () => {
  looping = !looping
  $('loop').setAttribute('aria-pressed', String(looping))
}

document.querySelectorAll('[data-nudge]').forEach((b) => {
  b.onclick = () => {
    const [edge, delta] = b.dataset.nudge.split(',')
    const d = Number(delta)
    if (edge === 'in') sel.in = Math.max(0, Math.min(sel.in + d, sel.out - 0.002))
    else sel.out = Math.min(buffer.duration, Math.max(sel.out + d, sel.in + 0.002))
    frameView(); redraw()
  }
})

// ---------- 导出 ----------
const counters = {}
$('save').onclick = () => {
  const base = $('name').value || 'squeeze'
  counters[base] = (counters[base] ?? 0) + 1
  const data = sliceBuffer(buffer, sel.in, sel.out, {
    normalize: $('norm').checked,
    fade: $('fade').checked,
  })
  const file = `${base}-${counters[base]}.wav`
  download(encodeWav(data, buffer.sampleRate), file)
  $('saved').textContent = `已导出 ${file}（${((sel.out - sel.in) * 1000).toFixed(0)} ms）`
}

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return
  const nudge = e.shiftKey ? 0.1 : 0.02
  if (e.code === 'Space') { e.preventDefault(); $('play').click() }
  else if (e.key === 'l' || e.key === 'L') $('loop').click()
  else if (e.key === 'i' || e.key === 'I') { sel.in = Math.min(playhead, sel.out - 0.002); frameView(); redraw() }
  else if (e.key === 'o' || e.key === 'O') { sel.out = Math.max(playhead, sel.in + 0.002); frameView(); redraw() }
  else if (e.key === 'ArrowLeft') { playhead = Math.max(0, playhead - nudge); redraw() }
  else if (e.key === 'ArrowRight') { playhead = Math.min(buffer.duration, playhead + nudge); redraw() }
  else if (e.key === 's' || e.key === 'S') $('save').click()
})

$('marks').onchange = redraw
$('clip').onchange = () => load(clips.find((c) => c.id === $('clip').value))
addEventListener('resize', redraw)

// ---------- 载入 ----------
async function load(c) {
  stop()
  clip = c
  const v = $('video')
  if (c.video) { v.src = c.video; v.hidden = false } else v.hidden = true
  buffer = await ctx.decodeAudioData(await (await fetch(c.url)).arrayBuffer())
  marks = detectMarks(buffer)
  sel = { in: 0, out: Math.min(0.4, buffer.duration) }
  playhead = 0
  frameView()
  $('info').textContent = `${buffer.duration.toFixed(2)}s · ${buffer.sampleRate} Hz · ${marks.length} 个自动标记`
  redraw()
}

function fail(msg) {
  $('boot').textContent = msg
  // CSS 可能也没加载上，所以这里顺手写死样式，保证看得见
  Object.assign($('boot').style, {
    padding: '10px 14px', border: '1px solid #e4572e', background: '#fff4f0', color: '#a33818',
  })
}

async function init() {
  if (location.protocol === 'file:') {
    return fail('这个页面要从开发服务器打开：npm run dev，然后访问 http://localhost:5173/studio.html')
  }
  let res
  try {
    res = await fetch('/clips/index.json')
    if (!res.ok) throw new Error(res.status)
  } catch (err) {
    return fail(`读不到 /clips/index.json（${err.message}）。先跑 npm run audio:extract；如果刚改过配置，Vite 可能在重启，刷新一下。`)
  }
  clips = await res.json()
  $('clip').innerHTML = clips
    .map((c) => `<option value="${c.id}">${c.id} · ${c.duration.toFixed(0)}s · ${c.source.slice(0, 20)}…</option>`)
    .join('')
  await load(clips[0])
}
init()
