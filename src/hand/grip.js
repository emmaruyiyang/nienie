import { CONFIG } from '../config.js'

// MediaPipe 手部关键点编号
const WRIST = 0
const MIDDLE_MCP = 9
const TIPS = [8, 12, 16, 20]  // 食指/中指/无名/小指指尖
const PIPS = [5, 9, 13, 17]   // 对应的掌指关节

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.5)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * 把关键点变成一条信号：grip(0–1) 和 gripSpeed(1/s)。
 * 握着实物时手指被挡住，所以只用指尖到掌指关节的距离，
 * 并用腕—中指掌指关节的长度做尺度归一（手离镜头远近不影响）。
 */
export class HandGrips {
  /** 每只手一条独立的 grip（各自标定），对外看最用力的那只 */
  constructor() {
    this.signals = [new GripSignal(), new GripSignal()]
    this.grip = 0
    this.gripSpeed = 0
    this.visible = false
  }

  update(hands, tMs) {
    const list = hands ?? []
    this.visible = list.length > 0
    this.grip = 0
    this.gripSpeed = 0
    for (let i = 0; i < this.signals.length; i++) {
      const s = this.signals[i].update(list[i] ?? null, tMs)
      if (s.grip > this.grip) {
        this.grip = s.grip
        this.gripSpeed = s.gripSpeed
      }
    }
    return this
  }
}

export class GripSignal {
  constructor() {
    const c = CONFIG.hand.calibration
    this.openRaw = c.openRaw
    this.closedRaw = c.closedRaw
    this.grip = 0
    this.gripSpeed = 0
    this.visible = false
    this._lastT = 0
  }

  /** @param {Array<{x,y,z}>|null} lm @param {number} tMs */
  update(lm, tMs) {
    const dt = this._lastT ? Math.min((tMs - this._lastT) / 1000, 0.1) : 0
    this._lastT = tMs

    if (!lm) {
      this.visible = false
      // 没看到手时信号归零，但别突变成 0，免得球和声音抽搐
      const decay = dt > 0 ? Math.exp(-dt * 4) : 1
      this.grip *= decay
      this.gripSpeed = 0
      return this
    }
    this.visible = true

    const scale = dist(lm[WRIST], lm[MIDDLE_MCP]) || 1e-4
    let raw = 0
    for (let i = 0; i < TIPS.length; i++) raw += dist(lm[TIPS[i]], lm[PIPS[i]])
    raw = raw / TIPS.length / scale

    // 自标定：见到更开/更握的极值就放宽范围
    const adapt = CONFIG.hand.calibration.adapt
    if (raw > this.openRaw) this.openRaw += (raw - this.openRaw) * adapt
    if (raw < this.closedRaw) this.closedRaw += (raw - this.closedRaw) * adapt

    const span = Math.max(this.openRaw - this.closedRaw, 1e-3)
    const target = clamp01((this.openRaw - raw) / span)

    const prev = this.grip
    const a = CONFIG.hand.smoothing
    this.grip = prev + (target - prev) * a
    if (dt > 0) {
      const instant = (this.grip - prev) / dt
      this.gripSpeed = this.gripSpeed * 0.6 + instant * 0.4
    }
    return this
  }
}

/**
 * 从 grip 曲线里切出"一次攥握"：进入阈值时 squeeze，退出阈值时 release。
 * 回调拿到的是这次捏的深度峰值和速度峰值。
 */
export class SqueezeDetector {
  constructor({ onSqueeze, onRelease } = {}) {
    this.onSqueeze = onSqueeze ?? (() => {})
    this.onRelease = onRelease ?? (() => {})
    this.down = false
    this.peakGrip = 0
    this.peakSpeed = 0
    this.lastFireAt = 0
    this.lastReleaseGrip = 0
  }

  update(grip, gripSpeed, tMs) {
    const s = CONFIG.squeeze

    if (!this.down && grip > s.enterThreshold) {
      if (tMs - this.lastFireAt < s.refractoryMs) return
      if (gripSpeed < s.minSpeedToFire) return
      this.down = true
      this.lastFireAt = tMs
      this.peakGrip = grip
      this.peakSpeed = gripSpeed
      this.onSqueeze({ grip, speed: gripSpeed, t: tMs })
      return
    }

    if (this.down) {
      if (grip > this.peakGrip) this.peakGrip = grip
      if (gripSpeed > this.peakSpeed) this.peakSpeed = gripSpeed
      if (grip < s.exitThreshold) {
        this.down = false
        this.lastReleaseGrip = this.peakGrip
        this.onRelease({
          peakGrip: this.peakGrip,
          peakSpeed: this.peakSpeed,
          speed: -gripSpeed,
          t: tMs,
        })
      }
    }
  }
}
