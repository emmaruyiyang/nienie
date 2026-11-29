import { CONFIG } from './config.js'

/**
 * 压力扫描演示：不接手、不接鼠标，自己把压力从 0 推到 1，
 * 让人看清楚从"轻轻碰"到"捏碎"中间到底经过哪几步。
 *
 * 按 P 开始/停止。跑的时候手和鼠标都不算数。
 */
export class PressureDemo {
  constructor({ ball, contacts, onFire }) {
    this.ball = ball
    this.contacts = contacts
    this.onFire = onFire
    this.active = false
    this.t = 0
    this.press = 0

    addEventListener('keydown', (e) => {
      if (e.key === 'p' || e.key === 'P') this.toggle()
    })
  }

  toggle(on = !this.active) {
    this.active = on
    this.t = 0
    this.press = 0
    if (on) this.ball.clearScars()
    else this.contacts.setForced(null)   // 把控制权还给手
  }

  // 分档按真手的量程标，不是 0~1
  get stage() {
    const p = this.press
    if (p < 0.04) return '① 没碰到'
    if (p < 0.12) return '② 缝微微张开'
    if (p < 0.22) return '③ 蜡片明显错位、边翘起'
    if (p < 0.3) return '④ 开始掉皮'
    return '⑤ 整片崩，芯凹下去'
  }

  /** 返回这一帧要用的接触点；没在跑就返回 null，外面照常走手势那一路 */
  update(dt) {
    if (!this.active) return null
    this.t += dt
    const d = CONFIG.demo.duration

    // 0 → 1 线性推上去，推到头停一会儿，再回 0 重来
    const cycle = this.t % (d + CONFIG.demo.holdAtTop + CONFIG.demo.rest)
    const top = CONFIG.demo.maxPress
    if (cycle < d) this.press = (cycle / d) * top
    else if (cycle < d + CONFIG.demo.holdAtTop) this.press = top
    else {
      this.press = 0
      // 一轮结束，把碎掉的壳装回去重来
      if (this._wasPressing) this.ball.clearScars()
      this._wasPressing = false
      return this.contacts.setForced(0)
    }
    this._wasPressing = true

    return this.contacts.setForced(this.press, this.ball.worldRadius, this.ball.shape.z)
  }
}
