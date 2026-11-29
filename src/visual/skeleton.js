import { HandLandmarker } from '@mediapipe/tasks-vision'

/**
 * 手部关键点与连线，白色，画在雾层之上。
 * video 用的是 object-fit: cover + 左右镜像，这里要做同样的映射，
 * 点才会贴在手影上。
 */
export class Skeleton {
  constructor(canvas, video) {
    this.canvas = canvas
    this.video = video
    this.ctx = canvas.getContext('2d')
    // tasks-vision 给的是 [{start, end}, ...]，这里统一成成对的下标
    this.connections = (HandLandmarker.HAND_CONNECTIONS ?? []).map((c) =>
      Array.isArray(c) ? c : [c.start, c.end]
    )
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  resize() {
    this.canvas.width = innerWidth * devicePixelRatio
    this.canvas.height = innerHeight * devicePixelRatio
    this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
  }

  /** 归一化坐标 → 屏幕坐标（cover 裁切 + 镜像） */
  _map(p) {
    const vw = this.video.videoWidth || 1
    const vh = this.video.videoHeight || 1
    const W = innerWidth
    const H = innerHeight
    const scale = Math.max(W / vw, H / vh)
    const dw = vw * scale
    const dh = vh * scale
    const ox = (W - dw) / 2
    const oy = (H - dh) / 2
    return [W - (ox + p.x * dw), oy + p.y * dh]  // 镜像：W - x
  }

  /** @param {Array<Array<{x,y,z}>>} hands 这一帧的所有手 */
  draw(hands) {
    const c = this.ctx
    c.clearRect(0, 0, innerWidth, innerHeight)
    for (const lm of hands ?? []) this._drawHand(c, lm)
  }

  _drawHand(c, lm) {
    const pts = lm.map((p) => this._map(p))

    c.strokeStyle = '#fff'
    c.lineWidth = 2.5
    c.lineCap = 'round'
    c.shadowColor = 'rgba(0,0,0,0.25)'
    c.shadowBlur = 6
    c.beginPath()
    for (const [a, b] of this.connections) {
      c.moveTo(pts[a][0], pts[a][1])
      c.lineTo(pts[b][0], pts[b][1])
    }
    c.stroke()

    c.fillStyle = '#fff'
    for (let i = 0; i < pts.length; i++) {
      // 指尖画大一点
      const r = [4, 8, 12, 16, 20].includes(i) ? 5 : 3.5
      c.beginPath()
      c.arc(pts[i][0], pts[i][1], r, 0, Math.PI * 2)
      c.fill()
    }
    c.shadowBlur = 0
  }
}
