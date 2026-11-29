import * as THREE from 'three'
import { CONFIG } from '../config.js'

// 取哪些关键点当接触点。
// 只用 5 个指尖的话，手握成什么姿势都看不出来——
// 把每根手指的第一节指节也算上，手怎么弯，凹痕就怎么走。
const TIPS = [
  3, 4,        // 拇指：指节 + 指尖
  7, 8,        // 食指
  11, 12,      // 中指
  15, 16,      // 无名指
  19, 20,      // 小指
]
export const MAX_HANDS = 2
// 每只手 10 个手指点 + 1 个整只手掌的大接触点。
// 手指点负责「怎么捏就怎么凹」，手掌负责「整只手压上去，这一片都跟着塌」。
const PER_HAND = TIPS.length + 1
export const MAX_CONTACTS = PER_HAND * MAX_HANDS

/**
 * 指尖 → 接触点。
 * 球的形变只认这个数组：每个接触点有位置、推的方向、按压量。
 * 以后要换成真软体物理，换掉这一层就行，shader 不用动。
 *
 * 深度从哪来：MediaPipe 的 z 太糙，所以"戳多深"按指尖压进球轮廓多少来算——
 * 指尖越靠近球心，press 越大。戳正中间时没有径向方向，改成沿 -z 往屏幕里压。
 */
export class ContactField {
  constructor(camera, video) {
    this.camera = camera
    this.video = video
    this.contacts = Array.from({ length: MAX_CONTACTS }, (_, i) => ({
      pos: new THREE.Vector3(),
      dir: new THREE.Vector3(0, 0, -1),
      press: 0,
      vel: 0,
      hold: 0,      // 按住多久了（秒）——按住越久陷得越深
      palm: i % PER_HAND === TIPS.length,
      // 这个接触点影响多大一片（球半径的倍数）。手掌那个要宽得多。
      radius: (i % PER_HAND === TIPS.length)
        ? CONFIG.touch.palmFalloff
        : CONFIG.touch.falloff * ((i % PER_HAND) % 2 === 0 ? 1.15 : 1),   // 指节钝一点，指尖尖一点
    }))
    this._v = new THREE.Vector3()
    this._p = new THREE.Vector3()
    this.overlap = 0    // 手和捏捏在画面上压住了多少（0–1）
  }

  /**
   * 手和捏捏的重叠度：21 个关键点里有多少落在捏捏的轮廓内。
   * 边缘用平滑过渡，不然手一进一出会跳。
   * 这个数只管「手压没压上去」，和「捏得多用力」是两回事。
   */
  _measureOverlap(hands, R) {
    const list = hands ?? []
    if (!list.length) return 0
    const inner = R * CONFIG.touch.overlapInner
    const outer = R * CONFIG.touch.overlapOuter
    let sum = 0
    let n = 0
    for (const lm of list) {
      for (const pt of lm) {
        this._toWorld(pt, this._p)
        const d = Math.hypot(this._p.x, this._p.y)
        const t = Math.min(Math.max((outer - d) / (outer - inner), 0), 1)
        sum += t * t * (3 - 2 * t)
        n++
      }
    }
    return n ? sum / n : 0
  }

  /** 归一化手部坐标 → 球所在平面(z=0)上的世界坐标，和画面上的手影对齐 */
  _toWorld(p, out) {
    const vw = this.video.videoWidth || 16
    const vh = this.video.videoHeight || 9
    const W = innerWidth
    const H = innerHeight
    const scale = Math.max(W / vw, H / vh)
    const dw = vw * scale
    const dh = vh * scale
    // 和 skeleton.js 同一套 cover + 镜像映射
    const px = W - ((W - dw) / 2 + p.x * dw)
    const py = (H - dh) / 2 + p.y * dh

    const ndc = this._v.set((px / W) * 2 - 1, -(py / H) * 2 + 1, 0.5).unproject(this.camera)
    // 相机在 +z 看向原点：射线和 z=0 平面的交点
    const cam = this.camera.position
    const t = cam.z / (cam.z - ndc.z)
    out.set(cam.x + (ndc.x - cam.x) * t, cam.y + (ndc.y - cam.y) * t, 0)
    return out
  }

  /**
   * 把一个接触点放到球面上：在轮廓内就贴正面球壳往里按，
   * 在轮廓外就贴到最近的边上沿半径推。返回它离球心多远。
   */
  _place(c, x, y, R, zScale) {
    const d = Math.hypot(x, y)
    if (d < R) {
      const z = Math.sqrt(Math.max(R * R - d * d, 0)) * zScale
      c.pos.set(x, y, z)
      c.dir.set(-x / R, -y / R, -z / (R * Math.max(zScale, 0.05))).normalize()
    } else {
      c.pos.set((x / d) * R, (y / d) * R, 0)
      c.dir.set(-x / d, -y / d, 0)
    }
    return d
  }

  /**
   * @param {Array<Array<{x,y,z}>>} hands 这一帧的所有手
   * @param {number} R 当前捏捏的大致半径（世界单位）
   * @param {number} zScale 捏捏在 z 方向的厚度比例（薄片要压扁）
   * @param {number} pressure PressureModel 给的用力程度 0–1
   * @param {number} dt 秒
   */
  update(hands, R, zScale, pressure, dt, gather = 1) {
    // 演示在接管的时候，手和鼠标都不算数
    if (this.forced) return this.contacts

    const { reach, maxPress, spring, damping, idleShare, holdTime, holdGain } = CONFIG.touch
    // 捏这个动作本身的门：五指没聚拢就不算在捏，手贴上去也不该凹。
    // gatherGate 之下完全不动，之上平滑打开。
    const { gatherGate, gatherFull } = CONFIG.touch
    const gRaw = Math.min(Math.max((gather - gatherGate) / Math.max(gatherFull - gatherGate, 1e-3), 0), 1)
    const gate = gRaw * gRaw * (3 - 2 * gRaw)
    this.gate = gate
    const feel = this.feel ?? {}
    const k = (feel.spring ?? 1) * spring
    const c0 = (feel.damping ?? 1) * damping
    const deepest = maxPress * (feel.softness ?? 1)

    const list = hands ?? []
    this.overlap = this._measureOverlap(list, R)

    for (let i = 0; i < MAX_CONTACTS; i++) {
      const c = this.contacts[i]
      const lm = list[Math.floor(i / PER_HAND)] ?? null
      const tip = TIPS[i % PER_HAND]
      let target = 0

      if (c.palm) {
        // 整只手那一个：位置取 21 个关键点的重心，力度由 overlap 决定。
        // 手压得越多，这一大片塌得越深——这就是「苹果跟着手走」。
        if (lm && this.overlap > 0.02) {
          let cx = 0
          let cy = 0
          for (const pt of lm) { this._toWorld(pt, this._p); cx += this._p.x; cy += this._p.y }
          cx /= lm.length
          cy /= lm.length
          this._place(c, cx, cy, R, zScale)
          const soft = idleShare + (1 - idleShare) * pressure
          const g = CONFIG.touch.palmGain
          c.hold = Math.min(c.hold + dt, holdTime)
          target = this.overlap * deepest * g * soft * gate
          target += this.overlap * deepest * g * holdGain * (c.hold / holdTime) * pressure * gate
        } else {
          c.hold = 0
        }
      } else if (this.mouseActive && i === 1) {
        c.hold = Math.min(c.hold + dt, holdTime)
        const base = this.mouseTarget ?? 0
        target = base * (1 + holdGain * (c.hold / holdTime))
      } else if (lm) {
        this._toWorld(lm[tip], this._p)
        const d = this._place(c, this._p.x, this._p.y, R, zScale)
        // 位置决定"碰到没有"，用力程度决定"按多深"
        const touch = Math.max(0, 1 - d / (R * reach))
        target = touch * deepest * (idleShare + (1 - idleShare) * pressure) * gate

        // 按住不放会继续往下陷（和 Squishy Lab 的 hold longer 一个意思）
        if (touch > 0.05) {
          c.hold = Math.min(c.hold + dt, holdTime)
          target += touch * deepest * holdGain * (c.hold / holdTime) * pressure * gate
        } else {
          c.hold = 0
        }
      }

      // 每个接触点自己的弹簧：松开时这一处单独弹回来，不是整体缩放
      const a = (target - c.press) * k - c.vel * c0
      c.vel += a * dt
      c.press += c.vel * dt
      if (c.press < 0.001 && target === 0) { c.press = 0; c.vel = 0; c.hold = 0 }
    }
    return this.contacts
  }

  /**
   * 演示用：无视手和鼠标，在正前方放一个指定力度的接触点。
   * press = 0 就是全部松开。
   */
  setForced(press, R = 1, zScale = 1) {
    this.forced = press != null
    if (press == null) return null
    for (const c of this.contacts) c.press = 0
    if (press > 0) {
      const c = this.contacts[0]
      const d = 0.22 * R
      const z = Math.sqrt(Math.max(R * R - d * d, 0.0001)) * zScale
      c.pos.set(-d, d * 0.5, z)
      c.dir.set(0, 0, -1)
      c.press = press
    }
    return this.contacts
  }

  /** 换捏捏 = 换手感：软硬、回弹快慢 */
  setFeel(def) {
    this.feel = def?.feel ?? {}
  }

  /**
   * 鼠标当一根手指用（没摄像头也能试手感和声音）。
   * @param {number|null} px 屏幕像素坐标；null = 松开
   */
  setMouse(px, py, R, zScale) {
    const c = this.contacts[1]   // 借食指那一路
    this.mouseActive = px != null
    if (!this.mouseActive) { this.mouseTarget = 0; return }

    const ndc = this._v.set((px / innerWidth) * 2 - 1, -(py / innerHeight) * 2 + 1, 0.5)
      .unproject(this.camera)
    const cam = this.camera.position
    const t = cam.z / (cam.z - ndc.z)
    const x = cam.x + (ndc.x - cam.x) * t
    const y = cam.y + (ndc.y - cam.y) * t
    const d = Math.hypot(x, y)

    if (d < R) {
      const z = Math.sqrt(Math.max(R * R - d * d, 0)) * zScale
      c.pos.set(x, y, z)
      c.dir.set(-x / R, -y / R, -z / (R * Math.max(zScale, 0.05))).normalize()
    } else {
      c.pos.set((x / d) * R, (y / d) * R, 0)
      c.dir.set(-x / d, -y / d, 0)
    }
    this.mouseTarget =
      Math.max(0, 1 - d / (R * CONFIG.touch.reach)) * CONFIG.touch.maxPress * (this.feel?.softness ?? 1)
  }

  /** 最深的那个接触点，给声音用 */
  get peakPress() {
    return this.contacts.reduce((m, c) => Math.max(m, c.press), 0)
  }
}
