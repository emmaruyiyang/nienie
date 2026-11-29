import { CONFIG } from '../config.js'

const WRIST = 0
const MIDDLE_MCP = 9
const THUMB_TIP = 4
const INDEX_TIP = 8
const FIVE_TIPS = [4, 8, 12, 16, 20]

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * 从一只手里读出"用了多大力"。
 * 三路信号，都做了尺度归一（手离镜头远近不影响）：
 *   pinch  拇指和食指捏合的程度
 *   grip   整只手攥紧的程度（走 GripSignal）
 *   near   手离镜头多近（手在画面里多大）
 * 对外给一个 pressure = 三者里最能说明问题的那个。
 */
export class HandPressures {
  /** 每只手一个压力模型，对外给最用力的那只 */
  constructor() {
    this.models = [new PressureModel(), new PressureModel()]
    this.pinch = 0
    this.pressure = 0
    this.gather = 0      // 五指聚拢程度：这才是"在捏"
    this.spread = 0      // 原始量：指尖离重心多散。标定 gatherOpen/Closed 就看它
  }

  update(hands, grips, dt) {
    const list = hands ?? []
    this.pinch = 0
    this.pressure = 0
    this.gather = 0
    this.spread = 0
    for (let i = 0; i < this.models.length; i++) {
      const m = this.models[i].update(list[i] ?? null, grips?.signals?.[i]?.grip ?? 0, dt)
      this.pinch = Math.max(this.pinch, m.pinch)
      this.pressure = Math.max(this.pressure, m.pressure)
      this.gather = Math.max(this.gather, m.gather)
      if (list[i]) this.spread = m.spread
    }
    return this
  }
}

export class PressureModel {
  constructor() {
    this.pinch = 0
    this.near = 0
    this.gather = 0
    this.spread = 0
    this.pressure = 0
    this.baseScale = 0
  }

  /**
   * @param {Array<{x,y,z}>|null} lm
   * @param {number} grip GripSignal 的 grip
   * @param {number} dt 秒
   */
  update(lm, grip, dt) {
    if (!lm) {
      const decay = Math.exp(-dt * 5)
      this.pinch *= decay
      this.pressure *= decay
      this.gather *= decay
      return this
    }

    const scale = dist2(lm[WRIST], lm[MIDDLE_MCP]) || 1e-4
    const { pinchOpen, pinchClosed, nearBase, nearRange, pinchWeight, gripWeight, gain } = CONFIG.pressure

    // 捏合：拇指尖到食指尖的距离，按手的尺度归一
    const gap = dist2(lm[THUMB_TIP], lm[INDEX_TIP]) / scale
    this.pinch = clamp01((pinchOpen - gap) / (pinchOpen - pinchClosed))

    // 五指聚拢：五个指尖离它们自己的重心有多散。
    // 张开的手散得很开，捏起来就聚成一团。
    // 这个才是"在做捏这个动作"，和"手碰到了捏捏"是两回事。
    let cx = 0
    let cy = 0
    for (const t of FIVE_TIPS) { cx += lm[t].x; cy += lm[t].y }
    cx /= FIVE_TIPS.length
    cy /= FIVE_TIPS.length
    let spread = 0
    for (const t of FIVE_TIPS) spread += Math.hypot(lm[t].x - cx, lm[t].y - cy)
    spread /= FIVE_TIPS.length * scale
    this.spread = spread
    const { gatherOpen, gatherClosed } = CONFIG.pressure
    this.gather = clamp01((gatherOpen - spread) / (gatherOpen - gatherClosed))

    // 远近：手在画面里越大，离镜头越近
    if (!this.baseScale) this.baseScale = scale
    this.near = clamp01((scale - nearBase * this.baseScale) / (nearRange * this.baseScale))

    // 合成：捏合和攥紧取大者（两种用力方式），再被"靠得近"放大一点
    const effort = Math.max(this.pinch * pinchWeight, grip * gripWeight)
    this.pressure = clamp01(effort * (0.75 + 0.25 * this.near) * (gain ?? 1))
    return this
  }
}
