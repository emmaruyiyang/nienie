import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { CONFIG } from '../config.js'

/**
 * 摄像头 + MediaPipe 手部关键点。
 * 只负责"拿到 21 个点"，不解释这些点的意思（那是 grip.js 的事）。
 */
export class HandTracker {
  constructor(videoEl) {
    this.video = videoEl
    this.landmarker = null
    this.stream = null
    this.lastVideoTime = -1
    this.hands = []         // Array<Array<{x,y,z}>>，每只手 21 个点
    this.handedness = []    // 'Left' | 'Right'
  }

  async start() {
    const { wasmBase, modelUrl, numHands, minDetectionConfidence, minTrackingConfidence } =
      CONFIG.hand

    const vision = await FilesetResolver.forVisionTasks(wasmBase)
    this.landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands,
      minHandDetectionConfidence: minDetectionConfidence,
      minTrackingConfidence,
    })

    // 竖屏（手机）就要一张竖向的画面。
    // 不这么要的话拿到的是 1280×720 横向画面，铺到竖屏上左右要裁掉四分之三，
    // 手得正对着镜头正中间那一条才进得了画面。
    const portrait = innerHeight > innerWidth
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: portrait ? 720 : 1280 },
        height: { ideal: portrait ? 1280 : 720 },
      },
      audio: false,
    })
    this.video.srcObject = this.stream
    await this.video.play()
    this.video.dataset.ready = 'true'
  }

  /** 每帧调用；返回这一帧检测到的所有手（没有就是空数组） */
  update(nowMs) {
    if (!this.landmarker || this.video.readyState < 2) return this.hands
    if (this.video.currentTime === this.lastVideoTime) return this.hands
    this.lastVideoTime = this.video.currentTime

    const result = this.landmarker.detectForVideo(this.video, nowMs)
    this.hands = result.landmarks ?? []
    this.handedness = (result.handednesses ?? []).map((h) => h[0]?.categoryName ?? null)
    return this.hands
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.landmarker?.close()
  }
}
