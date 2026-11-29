/** 从 AudioBuffer 里切一段出来（可选归一化和首尾淡入淡出） */
export function sliceBuffer(buffer, inT, outT, { normalize = true, fade = true } = {}) {
  const sr = buffer.sampleRate
  const a = Math.max(0, Math.floor(inT * sr))
  const b = Math.min(buffer.length, Math.floor(outT * sr))
  const src = buffer.getChannelData(0)
  const out = new Float32Array(Math.max(0, b - a))
  let peak = 1e-6
  for (let i = 0; i < out.length; i++) {
    out[i] = src[a + i]
    peak = Math.max(peak, Math.abs(out[i]))
  }
  const g = normalize ? 0.95 / peak : 1
  const fadeIn = fade ? Math.min(Math.floor(sr * 0.002), out.length) : 0
  const fadeOut = fade ? Math.min(Math.floor(sr * 0.012), out.length) : 0
  for (let i = 0; i < out.length; i++) {
    let w = g
    if (fadeIn && i < fadeIn) w *= i / fadeIn
    const k = out.length - i
    if (fadeOut && k < fadeOut) w *= k / fadeOut
    out[i] *= w
  }
  return out
}

export function encodeWav(data, sr) {
  const bytes = new ArrayBuffer(44 + data.length * 2)
  const v = new DataView(bytes)
  const str = (off, s) => [...s].forEach((ch, i) => v.setUint8(off + i, ch.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true)
  v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, data.length * 2, true)
  for (let i = 0; i < data.length; i++) {
    const s = Math.max(-1, Math.min(1, data[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([v], { type: 'audio/wav' })
}

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
