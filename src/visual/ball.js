import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { CONFIG } from '../config.js'
import { PRESETS } from '../presets.js'
import { Body } from './body.js'
import { Shell } from './shell.js'
import { Core } from './core.js'

export { MAX_SCARS } from './deform.js'

/**
 * 场景：相机、光、一个可以拖着转的 pivot。
 *
 * pivot 底下挂着两件独立的东西：
 *   body  —— 捏捏本身那一团（src/visual/body.js，形状数据在 src/bodies.js）
 *   shell —— 外面那层脆皮（src/visual/shell.js，分片数据在 src/shells.js）
 * 没有脆皮的捏捏，shell 就是 null。
 *
 * 两者共用 body.uniforms，跑的是同一套形变 GLSL，所以外轮廓一直贴合。
 */
export class Ball {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = CONFIG.light.exposure

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100)
    // 用户自己调的距离（滚轮）。真正给相机的还要乘一个窄屏补偿，见 _placeCamera
    this.dist = CONFIG.view.camDistance
    this.camera.position.z = this.dist

    // 环境光照：有环境反射，白色物体才有体积感，不然就是一张贴纸
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture

    const key = new THREE.DirectionalLight(0xffffff, CONFIG.light.key)
    key.position.set(-2.5, 3.5, 4)
    const fill = new THREE.DirectionalLight(0xffffff, CONFIG.light.fill)
    fill.position.set(3, -1, 2)
    const rim = new THREE.DirectionalLight(0xffffff, CONFIG.light.rim)
    rim.position.set(0.5, 1.5, -4)
    this.scene.add(key, fill, rim, new THREE.AmbientLight(0xffffff, CONFIG.light.ambient))

    // 转它就是转整个捏捏（本体 + 脆皮一起）
    this.pivot = new THREE.Group()
    this.scene.add(this.pivot)

    this.body = new Body(this.pivot)
    this.shell = null
    this.cores = []

    // 拖拽旋转：自己转，带一点惯性
    this.spin = new THREE.Vector3()
    this._invQ = new THREE.Quaternion()
    this._q = new THREE.Quaternion()
    this._axis = new THREE.Vector3()
    this._tmpA = new THREE.Vector3()
    this._tmpB = new THREE.Vector3()
    this.lockFront = CONFIG.view.lockFront
    this.rest = new THREE.Quaternion()      // 这个捏捏默认摆成什么朝向

    this.setPreset(PRESETS[0])
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  /** 换捏捏：配一个本体，再配上（或摘掉）它的脆皮 */
  setPreset(preset) {
    this.preset = preset
    this.shell?.dispose()
    this.shell = preset.shell ? new Shell(this.pivot, this.body.uniforms, preset.shell, preset.body) : null
    // 有蛋黄的捏捏（咸鸭蛋）：壳破了从洞里渗出来
    // 内核：装在本体里面的另一颗球（咸鸭蛋的蛋黄）。
    // 它和本体、脆皮是三件独立的东西，捏破本体才看得见。
    // core3d 是一摞层，由外往里：蛋白肉 → 蛋黄。
    // 只写一个对象也行（就是单层）。
    // 中间这些层是「空心」问题的答案：捏破外面那张皮之后，
    // 看进去得是紧挨着的下一层肉，而不是一个一眼望到对面的腔。
    this.cores?.forEach((c) => c.dispose())
    const c3 = preset.body.core3d
    this.cores = (Array.isArray(c3) ? c3 : c3 ? [c3] : [])
      .map((layer) => new Core(this.pivot, this.body.uniforms, layer))
    // 默认朝向：每个捏捏可以在 bodies.js 里写 rest: [绕X度, 绕Y度]
    const r = preset.body.rest ?? [0, 0]
    this.rest.setFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(r[0]),
      THREE.MathUtils.degToRad(r[1]),
      0,
      'YXZ'
    ))
    this.pivot.quaternion.copy(this.rest)
    this.spin.set(0, 0, 0)
    // 壳不透明 → 本体只做壳底下那层纯白的芯；壳半透明 → 本体保留自己的花纹
    this.body.setDef(preset.body, !!preset.shell && preset.shell.opaque !== false)
    this.setOpacity(this.opacity ?? CONFIG.view.objectOpacity)
  }

  // ——— 本体的事转给本体 ———
  get uniforms() { return this.body.uniforms }
  get shape() { return this.body.shape }
  get feel() { return this.body.feel }
  get scars() { return this.body.scars }
  get contacts() { return this.body.contacts }
  scarDepthAt(dir) { return this.body.scarDepthAt(dir) }
  kick(amount) { this.body.kick(amount) }

  clearScars() {
    this.body.clearScars()
    this.shell?.reset()
  }

  /** 球在世界里的大致半径，给接触判定用 */
  get worldRadius() {
    return CONFIG.ball.radius * Math.max(this.shape.x, this.shape.y)
  }

  resize() {
    const w = innerWidth
    const h = innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this._placeCamera()
  }

  /**
   * 相机离多远。
   *
   * fov 是竖直方向的，所以屏幕越窄，横向视野越小 —— 手机竖屏上
   * 捏捏会直接顶出屏幕两边。按宽高比把相机往后拉，它才整个在画面里。
   * 宽屏（aspect >= 1）完全不受影响。
   */
  _placeCamera() {
    // 上限 1.6：按 1/aspect 全补的话手机上捏捏只占半个屏幕，太小。
    // 1.6 下最宽的苹果片（半宽约 1.16）在 aspect 0.35 时仍然装得下
    const pull = Math.min(Math.max(1, 1 / this.camera.aspect), 1.6)
    this.camera.position.z = this.dist * pull
    this.camera.updateProjectionMatrix()
  }

  /**
   * 接触点是在屏幕空间算出来的（戳到的永远是朝着你这一面），
   * 这里先转进 pivot 的本地坐标，捏捏转过之后才戳得准。
   */
  setContacts(contacts) {
    this._invQ.copy(this.pivot.quaternion).invert()
    for (const c of contacts) {
      c.local = (c.local ?? new THREE.Vector3()).copy(c.pos).applyQuaternion(this._invQ)
      c.localDir = (c.localDir ?? new THREE.Vector3()).copy(c.dir).applyQuaternion(this._invQ)
    }
    this.body.setContacts(contacts)
  }

  // ——— 看的方式 ———

  /** 拖一下：按屏幕的左右/上下转，不管现在转到哪都顺手 */
  drag(dx, dy) {
    if (this.lockFront) return
    const k = CONFIG.view.dragSpeed
    this.spin.x += dy * k
    this.spin.y += dx * k
  }

  zoom(delta) {
    this.dist = Math.min(Math.max(this.dist + delta, 4), 22)
    this._placeCamera()
  }

  /** 整体不透明度：本体和壳一起改 */
  setOpacity(v) {
    this.opacity = v
    this.body.setOpacity(v)
    this.shell?.setOpacity(v)
    this.cores.forEach((c) => c.setOpacity(v))
  }

  /** 转回这个捏捏的默认朝向 */
  resetView() {
    this.pivot.quaternion.copy(this.rest)
    this.spin.set(0, 0, 0)
  }

  _applySpin(dt) {
    if (this.lockFront) {
      // 锁住就一直保持默认朝向，中途解锁再锁也会摆回去
      this.spin.set(0, 0, 0)
      if (this.pivot.quaternion.angleTo(this.rest) > 1e-4) this.pivot.quaternion.copy(this.rest)
      return
    }
    if (this.spin.lengthSq() < 1e-8) return
    this._q.setFromAxisAngle(this._axis.set(0, 1, 0), this.spin.y * dt)
    this.pivot.quaternion.premultiply(this._q)
    this._q.setFromAxisAngle(this._axis.set(1, 0, 0), this.spin.x * dt)
    this.pivot.quaternion.premultiply(this._q)
    this.pivot.quaternion.normalize()
    this.spin.multiplyScalar(Math.exp(-CONFIG.view.dragDamping * dt))
  }

  update(grip, dt, tMs) {
    this._applySpin(dt)
    // 世界的"下"转进 pivot 的本地坐标：球转过去了，油还是往屏幕下方流
    this._down ??= new THREE.Vector3()
    this._invQ.copy(this.pivot.quaternion).invert()
    this._down.set(0, -1, 0).applyQuaternion(this._invQ)
    this.body.setGravity(this._down, dt)
    this.body.update(grip, dt, tMs)
    this.shell?.update(dt, (d) => this.body.scarDepthAt(d), this.shape, (d) => this.body.pressAt(d))
    this.renderer.render(this.scene, this.camera)
  }
}
