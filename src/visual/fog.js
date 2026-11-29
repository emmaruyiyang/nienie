import { CONFIG } from '../config.js'

/** 雾层：平时很厚，节奏越稳越薄 */
export class Fog {
  constructor(el) {
    this.el = el
    this.alpha = CONFIG.fog.baseAlpha
  }

  update(rhythm, dt) {
    const { baseAlpha, minAlpha, easePerSecond } = CONFIG.fog
    const target = baseAlpha + (minAlpha - baseAlpha) * rhythm
    this.alpha += (target - this.alpha) * Math.min(easePerSecond * dt * 4, 1)
    if (this.el.style.display === 'none') return   // F 键临时去雾时不覆盖
    this.el.style.opacity = this.alpha.toFixed(3)
  }
}
