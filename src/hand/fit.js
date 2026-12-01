/**
 * 摄像头画面怎么摆到屏幕上 —— 只有这一份。
 *
 * contacts / skeleton / occluder 和 #cam 的 CSS 必须用完全同一套，
 * 否则手影、关键点、和真正起作用的接触点三者会对不上。
 *
 * 默认 cover（铺满屏幕，多出来的裁掉）。
 * 但竖屏手机配横向的摄像头画面时 cover 会裁掉太多：
 * 1280×720 的画面放到 375×812 的屏幕上，左右只剩中间 26%，
 * 手得正对着镜头正中间那一条才进得了画面 —— 在手机上就是「没反应」。
 * 这种情况下改用 contain：宁可上下留白，也不能让手够不着。
 */

/** cover 之下至少要有这么多画面留在屏幕里，低于这个就改用 contain */
export const MIN_VISIBLE = 0.6

export function videoFit(video, W = innerWidth, H = innerHeight) {
  const vw = video.videoWidth || 16
  const vh = video.videoHeight || 9
  const cover = Math.max(W / vw, H / vh)
  // cover 之下，画面还有多大比例落在屏幕里（另一个方向总是刚好铺满）
  const visible = Math.min(W / (vw * cover), H / (vh * cover))
  const contain = visible < MIN_VISIBLE
  const scale = contain ? Math.min(W / vw, H / vh) : cover
  const dw = vw * scale
  const dh = vh * scale
  return { dw, dh, ox: (W - dw) / 2, oy: (H - dh) / 2, contain, visible }
}

/** 让 <video> 自己的排版跟上面算出来的一致 */
export function syncVideoFit(video) {
  const want = videoFit(video).contain ? 'contain' : 'cover'
  if (video.style.objectFit !== want) video.style.objectFit = want
}
