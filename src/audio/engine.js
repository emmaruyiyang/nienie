import { CONFIG } from '../config.js'
import { PRESETS } from '../presets.js'

const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * 声音：每个捏捏一组样本（preset.audio）。
 * 样本还没录出来时退回一段合成的"咔"，音色由 preset 的 tone/decay 决定，
 * 这样第一天就能把手感调起来，不被素材卡住。
 */
export class AudioEngine {
  constructor() {
    this.ctx = null
    this.master = null
    this.cache = new Map()   // presetId -> {squeeze:[], release:[]}
    this.preset = PRESETS[0]
    this.ready = false
    this.lastIndex = {}      // 上一次用的是第几条，避免连着两次一样
    this.voice = null        // 正在响的那一声
  }

  async start() {
    if (this.ready) return
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })
    await this.ctx.resume()
    this.master = this.ctx.createGain()
    this.master.gain.value = 1
    this.master.connect(this.ctx.destination)
    this.ready = true
    await this.setPreset(this.preset)
  }

  async setPreset(preset) {
    this.preset = preset
    if (!this.ctx || this.cache.has(preset.id)) return
    const pack = { squeeze: [], release: [] }
    this.cache.set(preset.id, pack)
    await Promise.all(
      ['squeeze', 'release'].map(async (kind) => {
        pack[kind] = (
          await Promise.all((preset.audio?.[kind] ?? []).map((u) => this._decode(u)))
        ).filter(Boolean)
      })
    )
  }

  async _decode(url) {
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      return await this.ctx.decodeAudioData(await res.arrayBuffer())
    } catch {
      return null   // 文件还没放进 audio/，正常
    }
  }

  /** @param {'squeeze'|'release'} kind @param {number} speed gripSpeed 峰值 */
  /**
   * 掉一片皮的声音。
   *
   * 没有单独录的碎片音，所以拿捏的样本提速来用——
   * 放快两三倍、只取开头那一下、包络压到几十毫秒，
   * 听着就是一声脆响，和捏的闷响区分得开。
   * 以后真录到碎片音，把这里换成样本就行。
   */
  playShard(strength = 1) {
    if (!this.ctx) return
    const c = CONFIG.audio.shard
    const pack = this.cache.get(this.preset.id)
    const list = pack?.squeeze ?? []
    const t = this.ctx.currentTime

    if (!list.length) {
      // 样本还没加载好：退回一声合成的脆响
      this._tick(strength)
      return
    }

    const buf = list[(Math.random() * list.length) | 0]
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = c.rate[0] + Math.random() * (c.rate[1] - c.rate[0])

    // 只要最亮的那段高频，闷的部分留给"捏"
    const hp = this.ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = c.highpass

    const g = this.ctx.createGain()
    const vol = c.gain * (0.55 + 0.45 * Math.min(strength, 1))
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, t + c.decay)

    src.connect(hp).connect(g).connect(this.master)
    // 随机从样本里挑个起点，每次听着不一样
    const off = Math.random() * Math.max(buf.duration - c.decay * 2, 0.01)
    src.start(t, off, c.decay * 2)
    src.stop(t + c.decay + 0.05)
  }

  /** 没样本时的备用脆响：一小撮带通噪声 */
  _tick(strength) {
    const t = this.ctx.currentTime
    const n = Math.floor(this.ctx.sampleRate * 0.05)
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 6)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const bp = this.ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 3200 + Math.random() * 1800
    bp.Q.value = 2
    const g = this.ctx.createGain()
    g.gain.value = CONFIG.audio.shard.gain * 0.5 * (0.5 + 0.5 * strength)
    src.connect(bp).connect(g).connect(this.master)
    src.start(t)
  }

  /**
   * @param {string} kind 'squeeze' | 'release'
   * @param {number} speed 捏得多快 → 音量和音高
   * @param {number} overlap 手压住捏捏多少（0–1）→ 整体再乘一道音量。
   *   手只是擦过边缘就轻轻一声，整只手压上去才响。
   */
  play(kind, speed, overlap = 1) {
    if (!this.ctx) return
    const intensity = clamp01(speed / 4)
    const [gLo, gHi] = CONFIG.audio.gainRange
    const [rLo, rHi] = CONFIG.audio.rateRange
    let gain = lerp(gLo, gHi, intensity)
    if (kind === 'release') gain *= CONFIG.audio.releaseGain
    const { overlapFloor } = CONFIG.audio
    gain *= overlapFloor + (1 - overlapFloor) * Math.min(Math.max(overlap, 0), 1)

    const pool = this.cache.get(this.preset.id)?.[kind] ?? []
    if (pool.length) {
      // 随机挑一条，但不连着重复；再给音高和音量各加一点微抖，
      // 这样连捏几下不会听出是同一个文件在循环
      const key = `${this.preset.id}:${kind}`
      let idx = (Math.random() * pool.length) | 0
      if (pool.length > 1 && idx === this.lastIndex[key]) idx = (idx + 1) % pool.length
      this.lastIndex[key] = idx

      const jitterRate = 1 + (Math.random() * 2 - 1) * CONFIG.audio.rateJitter
      const jitterGain = 1 + (Math.random() * 2 - 1) * CONFIG.audio.gainJitter

      const src = this.ctx.createBufferSource()
      src.buffer = pool[idx]
      src.playbackRate.value = lerp(rLo, rHi, intensity) * jitterRate
      const g = this.ctx.createGain()
      g.gain.value = gain * jitterGain
      src.connect(g).connect(this.master)

      // 上一声还没放完就被下一次捏打断：快速淡出，不要叠成一团
      if (kind === 'squeeze' && this.voice) this._fadeOut(this.voice)
      src.start()
      if (kind === 'squeeze') {
        this.voice = { src, gain: g }
        src.onended = () => { if (this.voice?.src === src) this.voice = null }
      }
    } else {
      this._synth(kind, gain, intensity)
    }
  }

  _fadeOut({ src, gain }) {
    const t = this.ctx.currentTime
    gain.gain.cancelScheduledValues(t)
    gain.gain.setValueAtTime(gain.gain.value, t)
    gain.gain.linearRampToValueAtTime(0, t + CONFIG.audio.cutFade)
    src.stop(t + CONFIG.audio.cutFade + 0.01)
  }

  /** 占位的脆响：一小段噪声过带通，衰减极快；音色跟着当前捏捏走 */
  _synth(kind, gain, intensity) {
    const ctx = this.ctx
    const tone = this.preset.audio?.tone ?? 2800
    const decay = this.preset.audio?.decay ?? 6
    const dur = kind === 'squeeze' ? 0.06 : 0.12
    const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, kind === 'squeeze' ? decay : decay * 0.5)
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = kind === 'squeeze' ? lerp(tone * 0.65, tone * 1.5, intensity) : tone * 0.35
    bp.Q.value = 1.2
    const g = ctx.createGain()
    g.gain.value = gain * 0.9
    src.connect(bp).connect(g).connect(this.master)
    src.start()
  }
}
