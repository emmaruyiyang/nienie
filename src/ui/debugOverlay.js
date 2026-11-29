/** 里程碑 1 的实时曲线：grip（黑）与 gripSpeed（灰）。按 D 开关。 */
export class DebugOverlay {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.grip = []
    this.speed = []
    this.max = 420
    this.enabled = false
    this.info = {}        // 想看的任何数，画在曲线上面

    addEventListener('keydown', (e) => {
      if (e.key === 'd' || e.key === 'D') this.toggle()
    })
  }

  toggle(on = !this.enabled) {
    this.enabled = on
    this.canvas.hidden = !on
    if (on) {
      this.canvas.width = 420 * devicePixelRatio
      this.canvas.height = 270 * devicePixelRatio
      this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    }
  }

  push(grip, speed, visible) {
    if (!this.enabled) return
    this.grip.push(grip)
    this.speed.push(speed)
    if (this.grip.length > this.max) { this.grip.shift(); this.speed.shift() }
    this._draw(visible)
  }

  _draw(visible) {
    const c = this.ctx
    const W = 420, H = 270
    c.clearRect(0, 0, W, H)

    c.strokeStyle = 'rgba(0,0,0,0.12)'
    c.beginPath(); c.moveTo(0, 80); c.lineTo(W, 80); c.stroke()

    const line = (arr, map, color) => {
      c.strokeStyle = color
      c.lineWidth = 1.5
      c.beginPath()
      arr.forEach((v, i) => {
        const x = (i / this.max) * W
        const y = 160 - map(v) * 160
        i ? c.lineTo(x, y) : c.moveTo(x, y)
      })
      c.stroke()
    }
    // 曲线只占上面 160
    c.save(); c.beginPath(); c.rect(0, 0, W, 160); c.clip()
    line(this.grip, (v) => Math.max(0, Math.min(v, 1)), '#111')
    line(this.speed, (v) => Math.max(0, Math.min(v / 8 + 0.5, 1)), 'rgba(0,0,0,0.35)')
    c.restore()

    c.fillStyle = visible ? '#111' : 'rgba(200,0,0,0.6)'
    c.font = '11px ui-monospace, monospace'
    c.fillText(visible ? 'hand ok' : 'no hand', 8, 14)

    // 真手到底按出了多大的力、缝开到哪、碎了几片——调参数全靠这几行
    c.fillStyle = '#111'
    let y = 170
    for (const [k, v] of Object.entries(this.info)) {
      c.fillText(`${k.padEnd(10)} ${v}`, 8, y)
      y += 12
    }
  }
}
