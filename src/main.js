import { CONFIG } from './config.js'
import { HandTracker } from './hand/tracker.js'
import { HandGrips, SqueezeDetector } from './hand/grip.js'
import { ContactField } from './hand/contacts.js'
import { syncVideoFit } from './hand/fit.js'
import { PressureDemo } from './demo.js'
import { HandPressures } from './hand/pressure.js'
import { SqueezeMetrics } from './metrics.js'
import { Ball } from './visual/ball.js'
import { Occluder } from './visual/occluder.js'
import { SqueezeMeter } from './ui/squeezeMeter.js'
import { Fog } from './visual/fog.js'
import { Skeleton } from './visual/skeleton.js'
import { AudioEngine } from './audio/engine.js'
import { PRESETS } from './presets.js'

const video = document.getElementById('cam')
const fogEl = document.getElementById('fog')
const stage = document.getElementById('stage')
const skeletonCanvas = document.getElementById('skeleton')
const enterBtn = document.getElementById('enter')
const picker = document.getElementById('picker')
const hint = document.getElementById('hint')

const tracker = new HandTracker(video)
const grip = new HandGrips()
const metrics = new SqueezeMetrics()
const ball = new Ball(stage)
const fog = new Fog(fogEl)
const skeleton = new Skeleton(skeletonCanvas, video)
const occluder = new Occluder(document.querySelector('#occluder'), video)
const meter = new SqueezeMeter(document.querySelector('#meter'))
const contacts = new ContactField(ball.camera, video)
const demo = new PressureDemo({ ball, contacts })
const pressure = new HandPressures()
const audio = new AudioEngine()

// 画面参数从 config 写进 CSS，这样调手影只改 config.js
const root = document.documentElement.style
root.setProperty('--cam-opacity', String(CONFIG.view.camOpacity))
root.setProperty('--fog-blur', `${CONFIG.view.camBlur}px`)

// 声音的统一出口：整只手攥紧、或者某根手指按下去，都从这里响，
// 共用一个最短间隔，避免同一下捏响两次
let lastSoundAt = 0
let prevGone = 0
function fire(kind, speed, t) {
  if (t - lastSoundAt < CONFIG.squeeze.refractoryMs) return
  lastSoundAt = t
  audio.play(kind, speed, contacts.overlap)
}

const squeeze = new SqueezeDetector({
  onSqueeze: ({ speed, t }) => fire('squeeze', speed, t),
  onRelease: (ev) => {
    // 松手的回弹声去掉了：捏捏现在是塑性的，松手形状不变，
    // 再响一声回弹反而出戏。要加的话应该是"蜡皮掉落"，那条走 playShard。
    metrics.record(ev)
    // 捏得深又快 → 回弹更饱满
  },
})

// 顶部的捏捏选择器
let current = PRESETS[0]
function choose(preset) {
  current = preset
  ball.setPreset(preset)
  contacts.setFeel(preset.body)
  audio.setPreset(preset)
  ;[...picker.children].forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === preset.id)))
}
PRESETS.forEach((p) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = p.name
  b.dataset.id = p.id
  b.onclick = () => choose(p)
  picker.append(b)
})
choose(current)

let prevPeakPress = 0
let last = performance.now()
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05)
  last = now

  const hands = tracker.update(now)
  grip.update(hands, now)
  squeeze.update(grip.grip, grip.gripSpeed, now)

  // 画面比例变了（转屏、换摄像头）就让 <video> 的排版跟上
  syncVideoFit(video)
  skeleton.draw(hands)
  pressure.update(hands, grip, dt)
  // 演示在跑的时候，手和鼠标都不算数
  const forced = demo.update(dt)
  ball.setContacts(forced ?? contacts.update(hands, ball.worldRadius, ball.shape.z, pressure.pressure, dt, pressure.gather))

  // 手指按下去的那一刻响一声；按得越快越响
  const peak = contacts.peakPress
  const th = CONFIG.touch.soundThreshold
  if (peak > th && prevPeakPress <= th) {
    fire('squeeze', Math.max(grip.gripSpeed, 1.2), now)
  }
  // 掉皮的脆响：这一帧比上一帧多掉了几片就响几声（最多三声，别糊成一片）
  const gone = ball.shell ? ball.shell.cells.filter((c) => c.detached).length : 0
  if (gone > prevGone) {
    const n = Math.min(gone - prevGone, 3)
    for (let i = 0; i < n; i++) {
      // 错开几十毫秒，听着像连续碎裂而不是一下齐响
      setTimeout(() => audio.playShard(0.6 + Math.random() * 0.4), i * 45)
    }
  }
  prevGone = gone

  // 松手：按压掉得越快，晃得越厉害
  if (prevPeakPress - peak > 0.04) ball.kick((prevPeakPress - peak) * 1.4)
  prevPeakPress = peak
  ball.update(grip.grip, dt, now)
  fog.update(metrics.rhythm, dt)
  // 手挡在捏捏前面：用的是和雾一样的浓度，色调才接得上
  occluder.draw(hands, fogOff ? 0 : fog.alpha)
  meter.draw({
    spread: pressure.spread,
    gather: pressure.gather,
    gate: contacts.gate ?? 0,
    pressure: pressure.pressure,
    overlap: contacts.overlap,
    press: contacts.peakPress,
    scar: ball.scars.length ? Math.max(...ball.scars.map((s) => s.depth)) : 0,
    // 两道门槛直接标在 scar 那条上：到第一道壳碎，到第二道蛋白开洞露馅
    marks: [
      [ball.preset.shell?.detachAt ?? CONFIG.shell.detachAt, '碎壳'],
      ...(ball.preset.body.core3d ? [[ball.preset.body.core3d.holeAt, '露黄']] : []),
    ],
    open: ball.shell ? Math.max(0, ...ball.shell.cells.map((c) => c.open)) : 0,
    broken: ball.shell
      ? `${ball.shell.cells.filter((c) => c.detached).length}/${ball.shell.cells.length}`
      : '—',
    stage: demo.active ? demo.stage : null,
    visible: !!(hands && hands.length),
  })

  requestAnimationFrame(frame)
}

enterBtn.addEventListener('click', async () => {
  enterBtn.disabled = true
  await audio.start()             // 必须在用户手势里
  try {
    await tracker.start()
  } catch (err) {
    // 没有摄像头（或没给权限）也照样进去：可以用鼠标当手指试手感和声音。
    // 但得告诉人一声 —— 以前是悄悄咽掉，表现成「能打开但捏不动」，
    // 在微信里打开的人根本不知道是浏览器的事
    console.warn('摄像头没开起来，用鼠标当手指：', err)
    const inApp = /MicroMessenger|QQ\/|Weibo|DingTalk|Lark|Instagram|FBAN|FBAV/i.test(navigator.userAgent)
    hint.textContent = inApp
      ? '这个 App 的内置浏览器不给摄像头权限。点右上角「在浏览器中打开」再试。'
      : '摄像头没打开——检查一下浏览器的摄像头权限。现在可以用鼠标拖着转、按住 Shift 拖来戳。'
    hint.hidden = false
  }
  enterBtn.hidden = true
  picker.hidden = false
  requestAnimationFrame(frame)
})

// 鼠标：拖着转捏捏，按住 Shift 拖才是戳
// （真正的输入是手，鼠标只是开发时的替身）
let dragging = false
let poking = false
let lastX = 0
let lastY = 0
const poke = (e) => contacts.setMouse(e.clientX, e.clientY, ball.worldRadius, ball.shape.z)
addEventListener('pointerdown', (e) => {
  if (e.target.closest('#picker')) return
  lastX = e.clientX
  lastY = e.clientY
  if (e.shiftKey) { poking = true; poke(e) } else { dragging = true; ball.spin.set(0, 0, 0) }
})
addEventListener('pointermove', (e) => {
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  if (poking) poke(e)
  else if (dragging) ball.drag(dx, dy)
})
addEventListener('pointerup', () => {
  dragging = false
  poking = false
  contacts.setMouse(null)
})
addEventListener('wheel', (e) => {
  if (e.target.closest('#picker')) return
  ball.zoom(e.deltaY * 0.004)
}, { passive: true })

// 调试快捷键：F 临时去雾看清手，-/= 改球的大小（调好了把数字写回 config.view.camDistance）
let fogOff = false
addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F') {
    fogOff = !fogOff
    fogEl.style.display = fogOff ? 'none' : ''
  }
  // 按 R 把捏裂的痕迹抹掉，复原；按 0 转回正面
  if (e.key === 'r' || e.key === 'R') {
    ball.clearScars()
    console.log('scars cleared')
  }
  if (e.key === '0') ball.resetView()
  // L：解锁/锁回正视图
  if (e.key === 'l' || e.key === 'L') {
    ball.lockFront = !ball.lockFront
    if (ball.lockFront) ball.resetView()
    console.log('lockFront', ball.lockFront)
  }
  // T：在半透明和实心之间切，对比"它在手里"的感觉
  if (e.key === 't' || e.key === 'T') {
    const v = ball.opacity < 1 ? 1 : CONFIG.view.objectOpacity
    ball.setOpacity(v)
    console.log('objectOpacity =', v)
  }
  // O：开关遮挡，对比一下"手挡着它"和"它浮在手前面"
  if (e.key === 'o' || e.key === 'O') {
    occluder.enabled = !occluder.enabled
    console.log('occlusion', occluder.enabled)
  }
  // P 开始压力扫描演示（顺手把面板打开，好看数）
  if (e.key === 'p' || e.key === 'P') {
    requestAnimationFrame(() => meter.toggle(demo.active))
  }
  if (e.key === '-' || e.key === '=') {
    ball.camera.position.z += e.key === '-' ? 0.4 : -0.4
    ball.camera.updateProjectionMatrix()
    console.log('camDistance =', ball.camera.position.z.toFixed(1))
  }
})

// 开发时方便：把内部状态挂出来
Object.assign(window, { CONFIG, tracker, grip, metrics, ball, audio, skeleton, contacts, pressure, demo, occluder, meter })
