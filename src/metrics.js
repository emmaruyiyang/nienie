import { CONFIG } from './config.js'

/**
 * "捏得怎么样"：深度、脆度、节奏。
 * 不显示数字，只被球、声音、雾读走。
 */
export class SqueezeMetrics {
  constructor() {
    this.depth = 0      // 0–1，最近一次捏到多深
    this.crisp = 0      // 0–1，攥下去有多快
    this.rhythm = 0     // 0–1，间隔有多稳
    this._times = []
  }

  record({ peakGrip, peakSpeed, t }) {
    this.depth = Math.min(peakGrip / 0.9, 1)
    this.crisp = Math.min(peakSpeed / 4, 1)

    this._times.push(t)
    const w = CONFIG.metrics.rhythmWindow
    if (this._times.length > w) this._times.shift()
    this.rhythm = this._rhythmScore()
    return this
  }

  _rhythmScore() {
    if (this._times.length < 3) return 0
    const gaps = []
    for (let i = 1; i < this._times.length; i++) {
      gaps.push((this._times[i] - this._times[i - 1]) / 1000)
    }
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length
    if (mean <= 0) return 0
    const varc =
      Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length) / mean
    return Math.max(0, 1 - varc / CONFIG.metrics.rhythmTolerance)
  }
}
