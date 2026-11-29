import { CONFIG } from '../config.js'

// 手的轮廓：手掌那块多边形，加五根手指
const PALM = [0, 1, 2, 5, 9, 13, 17]
const FINGERS = [
  [1, 2, 3, 4],        // 拇指
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
]

/**
 * 遮挡层：把摄像头画面按手的轮廓裁出来，盖在 3D 之上，
 * 于是看起来是手挡着捏捏，而不是捏捏浮在手前面。
 *
 * 没有深度信息，所以轮廓是拿 21 个关键点现拼的：
 * 手掌是一块多边形，手指是五条粗圆头折线。
 * 边缘做了羽化，不然是一圈硬边，一眼假。
 */
export class Occluder {
  constructor(canvas, video) {
    this.canvas = canvas
    this.video = video
    this.ctx = canvas.getContext('2d')
    this.mask = document.createElement('canvas')
    this.mctx = this.mask.getContext('2d')
    this.enabled = CONFIG.occlusion.enabled
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  resize() {
    const d = Math.min(devicePixelRatio, 2)
    for (const c of [this.canvas, this.mask]) {
      c.width = innerWidth * d
      c.height = innerHeight * d
    }
    this.ctx.setTransform(d, 0, 0, d, 0, 0)
    this.mctx.setTransform(d, 0, 0, d, 0, 0)
    this._dpr = d
  }

  /** 和 skeleton / contacts 同一套 cover + 镜像映射 */
  _map(p) {
    const vw = this.video.videoWidth || 1
    const vh = this.video.videoHeight || 1
    const W = innerWidth
    const H = innerHeight
    const scale = Math.max(W / vw, H / vh)
    const dw = vw * scale
    const dh = vh * scale
    return [W - ((W - dw) / 2 + p.x * dw), (H - dh) / 2 + p.y * dh]
  }

  /**
   * @param {Array<Array<{x,y,z}>>} hands
   * @param {number} fogAlpha 当前雾的浓度，裁出来的那块要跟着一样白，不然色调对不上
   */
  draw(hands, fogAlpha = 0) {
    const c = this.ctx
    const W = innerWidth
    const H = innerHeight
    c.clearRect(0, 0, W, H)
    const list = hands ?? []
    if (!this.enabled || !list.length || !this.video.videoWidth) return

    // 1. 先画手的轮廓当蒙版，带羽化
    const m = this.mctx
    m.clearRect(0, 0, W, H)
    m.filter = `blur(${CONFIG.occlusion.feather}px)`
    m.fillStyle = '#fff'
    m.strokeStyle = '#fff'
    m.lineCap = 'round'
    m.lineJoin = 'round'
    for (const lm of list) this._silhouette(m, lm)
    m.filter = 'none'

    // 2. 摄像头画面照 cover 铺满
    const vw = this.video.videoWidth
    const vh = this.video.videoHeight
    const scale = Math.max(W / vw, H / vh)
    const dw = vw * scale
    const dh = vh * scale
    c.save()
    c.translate(W, 0)
    c.scale(-1, 1)             // 和 #cam 一样镜像
    c.drawImage(this.video, (W - dw) / 2, (H - dh) / 2, dw, dh)
    c.restore()

    // 3. 只留蒙版里的那块
    c.globalCompositeOperation = 'destination-in'
    c.drawImage(this.mask, 0, 0, W, H)

    // 4. 补上同样浓度的白雾，手的色调才和背景一致
    if (fogAlpha > 0) {
      c.globalCompositeOperation = 'source-atop'
      c.fillStyle = `rgba(255,255,255,${fogAlpha})`
      c.fillRect(0, 0, W, H)
    }
    c.globalCompositeOperation = 'source-over'
  }

  _silhouette(m, lm) {
    const pts = lm.map((p) => this._map(p))
    // 手的大小：手腕到中指根，用它定手指画多粗
    const span = Math.hypot(pts[9][0] - pts[0][0], pts[9][1] - pts[0][1]) || 40
    const { fingerWidth, palmGrow, frontOnly, zBias } = CONFIG.occlusion

    // 手掌：多边形 + 一圈描边把它撑大一点，盖住指根的缝
    m.lineWidth = span * palmGrow
    m.beginPath()
    PALM.forEach((i, k) => (k ? m.lineTo(pts[i][0], pts[i][1]) : m.moveTo(pts[i][0], pts[i][1])))
    m.closePath()
    m.fill()
    m.stroke()

    // 手指：一根一根画成粗圆头折线，越靠指尖越细
    m.lineWidth = span * fingerWidth
    for (const chain of FINGERS) {
      // 只让"朝着镜头那一侧"的手指遮挡：捏捏才像躺在掌心里，
      // 而不是整只手糊在它前面。z 越小离镜头越近。
      if (frontOnly) {
        const z = lm[chain[chain.length - 1]].z ?? 0
        if (z > (lm[0].z ?? 0) + zBias) continue
      }
      m.beginPath()
      chain.forEach((i, k) => (k ? m.lineTo(pts[i][0], pts[i][1]) : m.moveTo(pts[i][0], pts[i][1])))
      m.stroke()
      // 指尖补一个圆头
      const t = pts[chain[chain.length - 1]]
      m.beginPath()
      m.arc(t[0], t[1], span * fingerWidth * 0.42, 0, Math.PI * 2)
      m.fill()
    }
  }
}
