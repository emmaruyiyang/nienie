import * as THREE from 'three'
import { CONFIG } from '../config.js'
import { MAX_CONTACTS } from '../hand/contacts.js'
import { COMMON_GLSL, DEFORM_GLSL, SURFACE_GLSL, MAX_SCARS } from './deform.js'

/**
 * 本体：捏捏本身那一团。一颗球被 shapeOf() 拉成苹果片、蛋这些形状。
 *
 * 它不知道脆皮的存在。uniforms 是公开的，脆皮拿去共用——
 * 两个 mesh 跑同一套形变，外轮廓才会一直贴合。
 */
export class Body {
  constructor(parent) {
    this.parent = parent

    this.uniforms = {
      uDTime: { value: 0 },
      uGrip: { value: 0 },
      uWobble: { value: 0 },
      uWrinkle: { value: CONFIG.ball.wrinkleAmount },
      uBreathe: { value: CONFIG.ball.breatheAmp },
      uMaxDent: { value: CONFIG.ball.maxDent },
      uShape: { value: new THREE.Vector3(1, 1, 1) },
      uTaper: { value: 0 },
      uSquat: { value: 0 },
      uPlastic: { value: 0 },
      uElastic: { value: 1 },
      uContactPos: { value: Array.from({ length: MAX_CONTACTS }, () => new THREE.Vector4()) },
      uContactDir: { value: Array.from({ length: MAX_CONTACTS }, () => new THREE.Vector3(0, 0, -1)) },
      uContactR: { value: Array.from({ length: MAX_CONTACTS }, () => CONFIG.ball.radius * CONFIG.touch.falloff) },
      uScarPos: { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector4()) },
      uScarDir: { value: Array.from({ length: MAX_SCARS }, () => new THREE.Vector3(0, 0, -1)) },
      uScarFalloff: { value: CONFIG.ball.radius * CONFIG.plastic.scarRadius },
      uFalloff: { value: CONFIG.ball.radius * CONFIG.touch.falloff },
      uBulge: { value: CONFIG.touch.bulge },
      uSwell: { value: 0 },
      uSwellRing: { value: CONFIG.plastic.volumeRing },
      uSkin: { value: 0 },
      uSkinRim: { value: new THREE.Color(1, 1, 1) },
      uSkinFlesh: { value: new THREE.Color(1, 1, 1) },
      uSkinCore: { value: new THREE.Color(1, 1, 1) },
      uClay: { value: new THREE.Color(0.93, 0.91, 0.88) },
      uCrackAmt: { value: 0 },
      uHoleAt: { value: 0 },
      // 蛋黄油：破口渗出来、顺着外表面往下淌的那道痕
      uGravity: { value: new THREE.Vector3(0, -1, 0) },
      uHolePos: { value: new THREE.Vector4() },
      uOilSrc: { value: new THREE.Vector3() },
      uOilLen: { value: 0 },
      uOilColor: { value: new THREE.Color(0.3, 0.09, 0) },
      uOilWidth: { value: CONFIG.ball.radius * 0.14 },
      uOilRough: { value: 0.12 },
      uAO: { value: CONFIG.ball.ao },
      uEdgeAO: { value: CONFIG.ball.edgeAO },
      uInnerDark: { value: CONFIG.ball.innerDark },
    }

    this.material = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.5,
      clearcoatRoughness: 0.35,
      sheen: 0.4,
      sheenColor: new THREE.Color(0xffffff),
      sheenRoughness: 0.7,
      // 双面：本体被捏破之后，从洞里看进去得看见它自己的内壁。
      // 单面的话这层薄壳一打穿就等于没有里子，视线直接穿到对面的蛋壳上——
      // 症状就是「一捏掉就看到后面碎的蛋壳」。壳那边本来就是双面的（shell.js）。
      side: THREE.DoubleSide,
    })
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + DEFORM_GLSL)
        .replace(
          '#include <beginnormal_vertex>',
          'vec3 dPos_; vec3 dNor_; computeDeform(dPos_, dNor_);\n  vec3 objectNormal = dNor_;'
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = dPos_;')

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + SURFACE_GLSL)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb = skinColor(diffuseColor.rgb);
          float dmg_ = scarAt(vBase);
          // 画上去的裂纹：没有脆皮的捏捏才用它
          float crack_ = crackLines(vBase) * smoothstep(0.12, 0.6, dmg_) * uCrackAmt;
          float chip_ = smoothstep(0.62, 1.0, dmg_) * uCrackAmt;
          diffuseColor.rgb = mix(diffuseColor.rgb, uClay, max(crack_ * 0.9, chip_ * 0.8));
          diffuseColor.rgb *= 1.0 - 0.5 * crack_;            // 缝里是暗的
          // 凹陷里和正在被压的地方压暗。
          // 这是「有分量」最关键的一笔：没有暗部的白球看着就是一张纸。
          diffuseColor.rgb *= 1.0 - uAO * (0.6 * dmg_ + 0.4 * vPress);
          // 捏破的地方直接把本体打穿——里面那颗内核（蛋黄）就露出来了。
          // 比在表面画一块黄靠谱：蛋黄多大是模型决定的，不是画上去的。
          if (uHoleAt > 0.0 && holeDamage(vBase) > uHoleAt) discard;
          vCrack_ = max(crack_, chip_);
          // 破口渗出来的油淌在蛋白外面。先盖色，光泽在下面 roughness 那里改
          if (uHoleAt > 0.0 && gl_FrontFacing) {
            vOil_ = oilAt(vBase);
            diffuseColor.rgb = mix(diffuseColor.rgb, uOilColor, vOil_ * 0.92);
          }`
        )

        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // 轮廓边缘压暗：掠射角上看过去是物体的厚度。
          // 边缘不压暗，再怎么调都像个发光的薄壳。
          float edge_ = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float dark_ = 1.0 - uEdgeAO * edge_ * edge_;
          reflectedLight.indirectDiffuse *= dark_;
          reflectedLight.indirectSpecular *= dark_;
          // 油面的高光要收一点：白光源打上去会把橙色整个盖住，
          // 和蛋黄那边是同一个坑。收太多又不像湿的，这个量刚好留住一道反光
          reflectedLight.directSpecular *= mix(1.0, 0.45, vOil_);
          reflectedLight.indirectSpecular *= mix(1.0, 0.35, vOil_);
          // 内壁压暗：实心的东西从洞口看进去是暗的。
          // 内壁跟外面一样亮的话，看着就是个空心灯笼 —— 这就是「容易空心」
          if (!gl_FrontFacing) {
            reflectedLight.indirectDiffuse *= uInnerDark;
            reflectedLight.directDiffuse *= uInnerDark;
            reflectedLight.indirectSpecular *= uInnerDark;
            reflectedLight.directSpecular *= uInnerDark;
          }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.95, vCrack_);
          // 油比蛋白亮得多：不反光就只是一道颜色，不像湿的
          roughnessFactor = mix(roughnessFactor, uOilRough, vOil_);
`
        )
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'float vCrack_ = 0.0;\nfloat vOil_ = 0.0;\nvoid main() {'
      )
    }

    const g = new THREE.SphereGeometry(CONFIG.ball.radius, CONFIG.ball.segments, CONFIG.ball.segments)
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.renderOrder = 0        // 本体先画，壳压在它上面
    parent.add(this.mesh)
    this.setOpacity(CONFIG.view.objectOpacity)

    this.shape = new THREE.Vector3(1, 1, 1)
    this.targetShape = new THREE.Vector3(1, 1, 1)
    this.color = new THREE.Color(1, 1, 1)
    this.targetColor = new THREE.Color(1, 1, 1)

    // 松手之后的晃动：一个被阻尼的弹簧
    this.wobble = 0
    this.wobbleVel = 0

    this.scars = []
    this.contacts = []
    this.feel = {}
    this.wax = { ...CONFIG.plastic }
  }

  /**
   * @param {object} def src/bodies.js 里的一条
   * @param {boolean} covered 外面罩着一层不透明的壳。
   *   罩住了，本体就只是壳底下那团芯（纯白的黏土），花纹归壳画；
   *   没罩住或者壳是半透明的，本体画自己的花纹。
   */
  setDef(def, covered) {
    this.def = def
    this.targetShape.set(...def.shape)
    this.uniforms.uTaper.value = def.taper ?? 0
    this.uniforms.uSquat.value = def.squat ?? 0
    this.uniforms.uWrinkle.value = def.wrinkle ?? CONFIG.ball.wrinkleAmount
    this.uniforms.uMaxDent.value = def.maxDent ?? CONFIG.ball.maxDent

    this.wax = { ...CONFIG.plastic, ...(def.wax ?? {}) }
    this.uniforms.uPlastic.value = this.wax.plastic ?? 0
    // 弹性那一份：按着的时候凹多少、松手会还回去多少。
    // 黏土调小 → 看到的形变绝大部分来自留下来的疤，所以松手几乎不动。
    this.uniforms.uElastic.value = def.elastic ?? 1
    this.uniforms.uClay.value.setRGB(...(def.clay ?? [0.93, 0.91, 0.88]))
    // 有内核的捏捏（咸鸭蛋）：捏破的地方开洞，露出里面那颗
    // 本体（最外那层蛋白皮）自己的破洞阈值写在 def.holeAt；
    // core3d 现在是里面那摞层，各有各的阈值（见 core.js）
    this.uniforms.uHoleAt.value = def.core3d ? (def.holeAt ?? 0.32) : 0
    // 蛋黄油：破口渗出来往下淌。没配就是不流（苹果片那种没有内核的也走这条）
    this.oil = def.oil ?? null
    if (this.oil) {
      this.uniforms.uOilColor.value.setRGB(...this.oil.color)
      this.uniforms.uOilWidth.value = CONFIG.ball.radius * (this.oil.width ?? 0.14)
      this.uniforms.uOilRough.value = this.oil.roughness ?? 0.12
    }
    this.uniforms.uOilLen.value = 0
    this.holeScar = null

    const skin = covered ? null : def.skin
    this.uniforms.uSkin.value = skin ? 1 : 0
    // 有壳的时候不画假裂纹：裂开是壳那边真的碎
    this.uniforms.uCrackAmt.value = covered ? 0 : (this.wax.crack ?? 0)
    this.targetColor.setRGB(...(covered ? (def.core ?? [1, 1, 1]) : def.color))
    if (skin) {
      this.uniforms.uSkinRim.value.setRGB(...skin.rim)
      this.uniforms.uSkinFlesh.value.setRGB(...skin.flesh)
      this.uniforms.uSkinCore.value.setRGB(...skin.core)
    }

    this.feel = def.feel ?? {}
    const m = def.material ?? {}
    this.material.roughness = m.roughness ?? 0.42
    this.material.clearcoat = m.clearcoat ?? 0.5
    this.material.clearcoatRoughness = m.clearcoatRoughness ?? 0.35
    this.material.sheen = m.sheen ?? 0.4
    this.material.transmission = m.transmission ?? 0
    this.material.thickness = m.thickness ?? 0
    this.material.ior = m.ior ?? 1.45
    this.material.needsUpdate = true

    this.clearScars()
  }

  /** 整体不透明度：<1 时能透过捏捏看见后面的手 */
  setOpacity(v) {
    this.material.opacity = v
    this.material.transparent = v < 1
    this.material.needsUpdate = true
  }

  /**
   * 重力方向（已经由外面转进物体坐标系）。
   * 不直接赋值而是追过去：你把蛋转一圈，油不会啪地跟着甩过去，
   * 而是慢半拍重新找到下面——液体本来就是这样重新分布的。
   */
  setGravity(down, dt) {
    const g = this.uniforms.uGravity.value
    g.lerp(down, Math.min(CONFIG.ball.oilFollow * dt, 1))
    // 转了接近 180° 的时候两个方向会抵消成零向量，normalize 会出 NaN
    if (g.lengthSq() < 1e-6) g.copy(down)
    else g.normalize()
  }

  clearScars() {
    this.scars.length = 0
    this.holeScar = null
    this.uniforms.uHolePos.value.set(0, 0, 0, 0)
    this.uniforms.uOilLen.value = 0
    for (const v of this.uniforms.uScarPos.value) v.set(0, 0, 0, 0)
  }

  /** 某个方向上累积了多少伤害：和 shader 里的 scarAt 同一套算法 */
  scarDepthAt(dir) {
    const p = this._tmp ??= new THREE.Vector3()
    p.set(dir.x * this.shape.x, dir.y * this.shape.y, dir.z * this.shape.z)
    const R = this.uniforms.uScarFalloff.value
    let best = 0
    for (const s of this.scars) {
      const d = p.distanceTo(s.pos)
      if (d >= R) continue
      const t = 1 - d / R
      best = Math.max(best, s.depth * t * t * (3 - 2 * t))
    }
    return best
  }

  /** 某个方向上现在被按得多重：给脆皮判断缝该开多大 */
  pressAt(dir) {
    const p = this._tmp2 ??= new THREE.Vector3()
    p.set(dir.x * this.shape.x, dir.y * this.shape.y, dir.z * this.shape.z)
    let best = 0
    for (const c of this.contacts) {
      if (c.press <= 0.001) continue
      const R = CONFIG.ball.radius * (c.radius ?? CONFIG.touch.falloff)
      const d = p.distanceTo(c.local ?? c.pos)
      if (d >= R) continue
      const t = 1 - d / R
      best = Math.max(best, c.press * t * t * (3 - 2 * t))
    }
    return best
  }

  /** 接触点已经是本地坐标了（谁转的由外面负责） */
  setContacts(contacts) {
    this.contacts = contacts
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i]
      const p = c.local ?? c.pos
      const d = c.localDir ?? c.dir
      this.uniforms.uContactPos.value[i].set(p.x, p.y, p.z, Math.max(c.press, 0))
      this.uniforms.uContactDir.value[i].copy(d)
      this.uniforms.uContactR.value[i] = CONFIG.ball.radius * (c.radius ?? CONFIG.touch.falloff)
    }
  }

  /** 按得够重就在这里留一个疤：先找附近已有的疤，没有才开新的 */
  _accumulate(dt) {
    const cfg = this.wax
    if (!cfg || cfg.plastic <= 0) return

    // 没在碰的时候，凹陷自己慢慢长平——不然捏几下就永久烂着，
    // 回来看还是那坨东西。黏土放着也会自己回一点。
    const busy = this.contacts.some((c) => c.press > 0.05)
    if (!busy && cfg.heal > 0) {
      for (let i = this.scars.length - 1; i >= 0; i--) {
        this.scars[i].depth -= cfg.heal * dt
        if (this.scars[i].depth <= 0.001) this.scars.splice(i, 1)
      }
    }
    const merge = CONFIG.ball.radius * cfg.mergeRadius

    for (const c of this.contacts) {
      if (c.press < cfg.threshold) continue
      const over = c.press - cfg.threshold
      const cp = c.local ?? c.pos
      const cd = c.localDir ?? c.dir

      let best = null
      let bestD = merge
      for (const s of this.scars) {
        const d = s.pos.distanceTo(cp)
        if (d < bestD) { bestD = d; best = s }
      }
      if (!best) {
        if (this.scars.length >= MAX_SCARS) this.scars.shift()
        best = { pos: cp.clone(), dir: cd.clone(), depth: 0 }
        this.scars.push(best)
      }
      // 这一下最多能压出多深，由现在按得多重决定——按得轻就只留浅的一道。
      // 之前是无上限往上加，结果轻碰按久一点也会饱和，轻重分不出来。
      // 只增不减：这就是塑性，松手不还回去。
      const want = Math.min(over / Math.max(1 - cfg.threshold, 0.05), cfg.maxDepth)
      if (want > best.depth) best.depth += (want - best.depth) * Math.min(cfg.rate * dt, 1)
      best.dir.lerp(cd, 0.1)
    }

    const holeAt = this.uniforms.uHoleAt.value
    for (let i = 0; i < MAX_SCARS; i++) {
      const s = this.scars[i]
      const u = this.uniforms.uScarPos.value[i]
      if (s) {
        u.set(s.pos.x, s.pos.y, s.pos.z, s.depth)
        this.uniforms.uScarDir.value[i].copy(s.dir)
      } else u.set(0, 0, 0, 0)
    }
  }

  /**
   * 蛋白只在一处破开。
   *
   * 以前是每个疤各自打洞：真手一把捏下去十几个疤，全都过了阈值，
   * 结果捏出一排圆孔，像藕。真的蛋白不会这样 ——
   * 它在最先撑不住的那一处破开，然后那个口子越撑越大。
   *
   * 所以破口认准第一个过阈值的疤，之后就跟着它长；那个疤没了才重新找。
   * 油也从这儿渗出来 —— 一个洞，一个源头。
   */
  _updateHole(dt) {
    const holeAt = this.uniforms.uHoleAt.value
    const hp = this.uniforms.uHolePos.value
    if (holeAt <= 0) { hp.set(0, 0, 0, 0); this.uniforms.uOilLen.value = 0; return }

    // 认定的那个疤被挤掉了（scars 会 shift），就重新找
    if (this.holeScar && !this.scars.includes(this.holeScar)) this.holeScar = null
    if (!this.holeScar) {
      let best = null
      for (const s of this.scars) if (s.depth > holeAt && (!best || s.depth > best.depth)) best = s
      this.holeScar = best
      if (best) best.oil = best.oil ?? 0
    }

    const s = this.holeScar
    if (!s) { hp.set(0, 0, 0, 0); this.uniforms.uOilLen.value = 0; return }
    hp.set(s.pos.x, s.pos.y, s.pos.z, s.depth)

    // 破到见黄了才开始渗油，破得越深淌得越长
    if (this.oil) {
      const open = Math.min((s.depth - holeAt) / (this.oil.full ?? 0.2), 1)
      const want = CONFIG.ball.radius * (this.oil.len ?? 1.4) * Math.max(open, 0)
      s.oil = (s.oil ?? 0) + (want - (s.oil ?? 0)) * Math.min((this.oil.rate ?? 0.5) * dt, 1)
      this.uniforms.uOilSrc.value.copy(s.pos)
      this.uniforms.uOilLen.value = s.oil
    }
  }

  /**
   * 体积守恒：把所有凹陷挤走的料算成一个量，再摊回到没被压的那片表面上。
   *
   * 一个深 d、半径 r 的坑大约挤走 π·r²·d 的料；
   * 球面总面积 4πR²，减去被坑占掉的那部分，剩下的面积均摊这些料，
   * 每处就该往外鼓 δ = 挤走的量 / 剩余面积。
   * 着色器那边再按"这一点被压了多少"把 δ 从坑里刨掉。
   */
  _conserveVolume() {
    const keep = CONFIG.plastic.volumeKeep
    if (!keep) { this.uniforms.uSwell.value = 0; return }

    const R = CONFIG.ball.radius
    const md = this.uniforms.uMaxDent.value
    const el = this.uniforms.uElastic.value
    const pl = this.uniforms.uPlastic.value

    // 一只手十几个接触点加上一堆疤，它们的范围重叠得厉害。
    // 直接把每个的 πr²·深度 加起来会算出远超实际的料——
    // 所以面积取"并集"（随总和饱和，不会超过球面积），深度取最深的那个。
    let deepest = 0
    let sumArea = 0
    for (const c of this.contacts) {
      if (c.press <= 0.001) continue
      const r = R * (c.radius ?? CONFIG.touch.falloff) * 0.35
      sumArea += Math.PI * r * r
      deepest = Math.max(deepest, c.press * md * el)
    }
    for (const s of this.scars) {
      const r = this.uniforms.uScarFalloff.value * 0.35
      sumArea += Math.PI * r * r
      deepest = Math.max(deepest, s.depth * md * pl)
    }

    const total = 4 * Math.PI * R * R
    const union = total * (1 - Math.exp(-sumArea / total))
    const moved = union * deepest * 0.5      // 坑是碗形，平均深度约一半
    const free = Math.max(total - union, total * 0.2)
    const raw = (moved / free) * keep * CONFIG.plastic.volumeGain
    this.uniforms.uSwell.value = Math.min(raw, R * CONFIG.plastic.volumeMax)
  }

  /** 松手的那一下给一个冲量 */
  kick(amount) {
    this.wobbleVel += amount * (this.feel?.jiggle ?? 1)
  }

  update(grip, dt, tMs) {
    this._accumulate(dt)
    this._updateHole(dt)
    this._conserveVolume()

    const w = CONFIG.ball.wobbleSpring
    const stiff = w.stiffness * (this.feel?.spring ?? 1)
    const damp = w.damping * (this.feel?.damping ?? 1)
    this.wobbleVel += (-this.wobble * stiff - this.wobbleVel * damp) * dt
    this.wobble += this.wobbleVel * dt
    this.uniforms.uWobble.value = this.wobble

    const k = Math.min(dt * 8, 1)
    this.shape.lerp(this.targetShape, k)
    this.color.lerp(this.targetColor, k)
    this.uniforms.uShape.value.copy(this.shape)
    this.material.color.copy(this.color)

    this.uniforms.uGrip.value = Math.max(grip, 0)
    this.uniforms.uDTime.value = tMs / 1000
  }
}
