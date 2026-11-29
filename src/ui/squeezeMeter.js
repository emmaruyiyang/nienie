import { CONFIG } from '../config.js'

/**
 * 挤压识别表：把"有没有在捏、捏到什么程度"画出来。
 *
 * 按顺序列出来，一眼能看到卡在哪一步。
 * 三路输入，最后汇成 press：
 *
 *   spread    五个指尖离重心有多散（原始量，越小越聚拢）
 *     └ gather  映射成 0–1：0 = 张开，1 = 捏拢
 *        └ gate   过了门槛才开始形变 ← "算不算在捏"的判定
 *   pressure  用多大力（拇指食指的捏合 + 整手攥紧），独立的一路
 *   overlap   手压在捏捏上多少（手在不在它身上）
 *
 *   press = gate × pressure × 离得多近   ← 最终按进去多深
 *     └ scar   按出来的永久凹陷有多深。壳碎、蛋白开洞都看它，
 *              所以两道门槛直接标在这条上
 *
 * 按 G 开关。这是唯一的调试面板——以前还有个按 D 的曲线图，合并进来了。
 */
export class SqueezeMeter {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.enabled = false
    this.W = 300
    this.H = 292
    addEventListener('keydown', (e) => {
      if (e.key === 'g' || e.key === 'G') this.toggle()
    })
  }

  toggle(on = !this.enabled) {
    this.enabled = on
    this.canvas.hidden = !on
    if (!on) return
    const d = Math.min(devicePixelRatio, 2)
    this.canvas.width = this.W * d
    this.canvas.height = this.H * d
    this.ctx.setTransform(d, 0, 0, d, 0, 0)
  }

  /** @param {{spread:number, gather:number, gate:number, press:number, visible:boolean}} s */
  draw(s) {
    if (!this.enabled) return
    const c = this.ctx
    const W = this.W
    c.clearRect(0, 0, W, this.H)
    c.font = '11px ui-monospace, SFMono-Regular, monospace'
    c.textBaseline = 'middle'

    if (!s.visible && !s.stage) {
      c.fillStyle = 'rgba(0,0,0,0.35)'
      c.fillText('没看到手', 14, 24)
      return
    }

    // 顶上一行：现在算不算在捏
    const on = s.gate > 0.02
    c.fillStyle = on ? '#c0392b' : 'rgba(0,0,0,0.35)'
    c.font = on ? '600 13px ui-sans-serif, system-ui' : '13px ui-sans-serif, system-ui'
    c.fillText(on ? (s.gate > 0.98 ? '在捏' : '开始捏') : '没在捏', 14, 20)
    c.font = '11px ui-monospace, SFMono-Regular, monospace'

    const { gatherOpen, gatherClosed } = CONFIG.pressure
    const { gatherGate, gatherFull } = CONFIG.touch
    // spread 是反的：越小越聚拢，画的时候翻过来，所有条都"越长越捏"
    const spreadN = Math.min(Math.max((gatherOpen - s.spread) / (gatherOpen - gatherClosed), 0), 1)

    this._bar(42, 'spread', spreadN, s.spread.toFixed(2), [])
    this._bar(70, 'gather', s.gather, s.gather.toFixed(2), [
      [gatherGate, '门槛'],
      [gatherFull, '全开'],
    ])
    this._bar(98, 'gate', s.gate, s.gate.toFixed(2), [])
    this._bar(126, 'pressure', s.pressure, s.pressure.toFixed(2), [])
    this._bar(154, 'overlap', s.overlap, s.overlap.toFixed(2), [])
    // 分隔一下：上面是输入，下面是结果
    c.fillStyle = 'rgba(0,0,0,0.1)'
    c.fillRect(14, 168, this.W - 28, 1)
    this._bar(182, 'press', Math.min(s.press, 1), s.press.toFixed(2), [])
    this._bar(210, 'scar', s.scar, s.scar.toFixed(2), s.marks ?? [])
    this._bar(238, 'open', s.open ?? 0, (s.open ?? 0).toFixed(2), [])

    // 最后一行文字：掉了几片；演示在跑的时候顺便报当前阶段
    c.fillStyle = 'rgba(0,0,0,0.45)'
    c.fillText(s.stage ? `${s.broken}   ${s.stage}` : `掉片 ${s.broken}`, 14, 268)
  }

  _bar(y, label, v, text, marks) {
    const c = this.ctx
    const x0 = 72
    const w = 160
    c.fillStyle = 'rgba(0,0,0,0.45)'
    c.fillText(label, 14, y)
    c.fillStyle = 'rgba(0,0,0,0.07)'
    c.fillRect(x0, y - 5, w, 10)
    c.fillStyle = v > 0.02 ? '#c0392b' : 'rgba(0,0,0,0.18)'
    c.fillRect(x0, y - 5, w * Math.min(Math.max(v, 0), 1), 10)
    // 门槛线。两道挨得近的时候标签会糊在一起，所以交错着上下放。
    marks.forEach(([at, name], i) => {
      const mx = x0 + w * at
      c.fillStyle = 'rgba(0,0,0,0.55)'
      c.fillRect(mx - 0.5, y - 9, 1, 18)
      c.font = '9px ui-sans-serif, system-ui'
      c.fillText(name, mx - 9, i % 2 ? y + 14 : y - 14)
      c.font = '11px ui-monospace, SFMono-Regular, monospace'
    })
    c.fillStyle = 'rgba(0,0,0,0.6)'
    c.fillText(text, x0 + w + 8, y)
  }
}
