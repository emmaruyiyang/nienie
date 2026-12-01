import * as THREE from 'three'
import { CONFIG } from '../config.js'
import { COMMON_GLSL, DEFORM_GLSL, SURFACE_GLSL } from './deform.js'

// 脆皮：一层薄壳，裂成一片片多边形。
// 每一片都贴着本体一起形变；按得太狠就从本体上掉下来，自己飞走。
//
// 分片用球面 Voronoi：在球面上撒 N 个种子，每个种子管住"离我最近"的那块。
// 做法是在种子的切平面上做中心投影（大圆在这里是直线），
// 然后用相邻种子的垂直平分线一刀刀把一个大方块裁成多边形。

/**
 * 球面上撒 N 个种子。
 *
 * 决定格子"大小差多少"的不是扰动，是种子的疏密——
 * 扰动只改形状，Voronoi 本身会把面积拉平。所以这里用一张低频噪声当密度场：
 * 噪声高的地方种子挤成一堆（切出一片小碎块），低的地方只落几颗（留下大片）。
 *
 * sizeVary = 0  全部按斐波那契螺旋摆，大小齐整
 * sizeVary = 1  全部按密度场撒，大小差得很开
 */
function seeds(n, jitter = 0.9, sizeVary = 0.6) {
  const out = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  const spacing = 2 / Math.sqrt(n)
  const tmp = new THREE.Vector3()

  // 密度场：三个不同频率的正弦叠一叠，够用了
  const density = (v) => {
    const a = Math.sin(v.x * 2.3 + v.y * 1.1) * Math.sin(v.y * 2.7 - v.z * 1.9)
    const b = Math.sin(v.z * 3.7 + v.x * 2.9)
    const t = 0.5 + 0.5 * (0.65 * a + 0.35 * b)
    return 0.1 + 0.9 * t * t          // 平方一下，疏的地方更疏
  }

  const randomUnit = (o) => {
    // 球面上的均匀随机点
    const z = Math.random() * 2 - 1
    const t = Math.random() * Math.PI * 2
    const r = Math.sqrt(Math.max(0, 1 - z * z))
    return o.set(Math.cos(t) * r, z, Math.sin(t) * r)
  }

  for (let i = 0; i < n; i++) {
    if (Math.random() < sizeVary) {
      // 按密度拒绝采样：密的地方更容易落点
      let v = null
      for (let k = 0; k < 40 && !v; k++) {
        randomUnit(tmp)
        if (Math.random() < density(tmp)) v = tmp.clone()
      }
      if (v) { out.push(v); continue }
      // 撒不中就退回螺旋，保证数量够
    }

    // 螺旋点 + 随机推开一段（多数推一点，少数推很远）
    const y = 1 - (2 * i + 1) / n
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const a = golden * i
    const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
    const amt = spacing * jitter * Math.pow(Math.random(), 0.45)
    randomUnit(tmp)
    out.push(v.addScaledVector(tmp, amt).normalize())
  }
  return out
}

/** Sutherland–Hodgman：用 a*u + b*v + c <= 0 裁一个多边形 */
function clip(poly, a, b, c) {
  const out = []
  const side = (p) => a * p[0] + b * p[1] + c
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    const sp = side(p)
    const sq = side(q)
    if (sp <= 0) out.push(p)
    if ((sp <= 0) !== (sq <= 0)) {
      const t = sp / (sp - sq)
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    }
  }
  return out
}

/** 一个种子的 Voronoi 格子，返回球面上一圈方向 */
function cellOf(s, all, idx) {
  // 切平面的两个轴
  const up = Math.abs(s.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  const e1 = new THREE.Vector3().crossVectors(s, up).normalize()
  const e2 = new THREE.Vector3().crossVectors(s, e1).normalize()

  const L = 2.5
  let poly = [[-L, -L], [L, -L], [L, L], [-L, L]]
  const d = new THREE.Vector3()
  for (let j = 0; j < all.length && poly.length; j++) {
    if (j === idx) continue
    d.subVectors(all[j], s)
    poly = clip(poly, e1.dot(d), e2.dot(d), s.dot(d))
  }
  return poly.map(([u, v]) =>
    new THREE.Vector3().copy(s).addScaledVector(e1, u).addScaledVector(e2, v).normalize()
  )
}

export class Shell {
  /**
   * @param {THREE.Object3D} parent 和本体同一个 pivot
   * @param {object} bodyUniforms   本体的 uniforms，共用（形状、接触点、疤）
   * @param {object} def            src/shells.js 里的一条
   * @param {object} bodyDef        本体那条，只用来兜底拿花纹/材质
   */
  constructor(parent, bodyUniforms, def, bodyDef = {}) {
    this.scene = parent
    this.def = def
    const cfg = { ...CONFIG.shell, ...def }
    this.cfg = cfg

    const S = seeds(cfg.cells, cfg.jitter, cfg.sizeVary)
    this.cells = []

    const pos = []     // 球面方向（着色器会自己形变它）
    const lift = []    // 沿法线往外抬多少：顶面抬 thickness，裙边不抬
    const local = []   // 相对格子中心的偏移，掉下来之后当刚体用
    const cellId = []
    const center_ = []  // 本格的中心方向：开缝时顶点往这儿收
    const isRim = []    // 1 = 边上的点（会动），0 = 中心点（不动）
    const index = []

    for (let i = 0; i < S.length; i++) {
      const rim = cellOf(S[i], S, i)
      if (rim.length < 3) continue
      const id = this.cells.length
      const center = S[i].clone()

      // 顶点就放在 Voronoi 真正的边界上——相邻两片的边是重合的，
      // 所以静止时严丝合缝，一条缝都看不见。
      // 收缩（开缝）交给着色器按当前压力做。
      const ring = rim

      const base = pos.length / 3
      const push = (dir, lf, rim_) => {
        pos.push(dir.x, dir.y, dir.z)
        lift.push(lf)
        center_.push(center.x, center.y, center.z)
        isRim.push(rim_)
        // 掉下来之后是完全分开的一片，所以 local 按"缝开到最大"算
        const d = rim_ ? dir.clone().lerp(center, cfg.gap).normalize() : dir
        const l = d.clone().multiplyScalar(1 + lf).sub(center.clone().multiplyScalar(1 + cfg.thickness))
        local.push(l.x, l.y, l.z)
        cellId.push(id)
      }
      // 0 = 顶面中心, 然后一圈顶面, 再一圈底面
      push(center, cfg.thickness, 0)
      for (const v of ring) push(v, cfg.thickness, 1)
      for (const v of ring) push(v, 0, 1)

      const n = ring.length
      for (let k = 0; k < n; k++) {
        const a = base + 1 + k
        const b = base + 1 + ((k + 1) % n)
        index.push(base, a, b)                       // 顶面
        const a2 = base + 1 + n + k
        const b2 = base + 1 + n + ((k + 1) % n)
        index.push(a, a2, b, b, a2, b2)              // 侧壁：缝看起来有深度
      }

      // 每片随机挑一个贴着表面的方向，受力时就往那边错开。
      // 固定住，不然每帧都在抖。
      const up = Math.abs(center.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
      const t1 = new THREE.Vector3().crossVectors(center, up).normalize()
      const t2 = new THREE.Vector3().crossVectors(center, t1).normalize()
      const a = Math.random() * Math.PI * 2
      const tangent = t1.multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a))

      this.cells.push({
        center,
        tangent,
        base: center.clone(),           // 以本体形状缩放后的位置，update 里再算
        detached: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        spin: new THREE.Vector3(),
        open: 0,          // 缝开多大：0 = 完全合上
        strain: 0,        // 缝张到头之后撑了多久
        life: 0,
      })
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aLift', new THREE.Float32BufferAttribute(lift, 1))
    g.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 3))
    g.setAttribute('aCell', new THREE.Float32BufferAttribute(cellId, 1))
    g.setAttribute('aCenter', new THREE.Float32BufferAttribute(center_, 3))
    g.setAttribute('aRim', new THREE.Float32BufferAttribute(isRim, 1))
    g.setIndex(index)
    g.computeVertexNormals()

    // 每片的状态塞进一张贴图：
    // 第 0 行 位置 + 是否掉了，第 1 行 朝向，第 2 行 缝开多大
    const N = this.cells.length
    this.state = new Float32Array(N * 3 * 4)
    this.tex = new THREE.DataTexture(this.state, N, 3, THREE.RGBAFormat, THREE.FloatType)
    this.tex.needsUpdate = true

    // 大部分 uniform 和本体共用（形状、接触点、疤），
    // 但花纹是壳自己的：本体那层要保持成底下的黏土
    this.uniforms = {
      ...bodyUniforms,
      uSkin: { value: (cfg.skin ?? bodyDef.skin) ? 1 : 0 },
      uCrackAmt: { value: 0 },
      uCellTex: { value: this.tex },
      uCellCount: { value: N },
      uShellGap: { value: cfg.gap },
      uThickness: { value: cfg.thickness },
      uEdgeAO: { value: CONFIG.ball.edgeAO },
      uPlateLift: { value: cfg.plateLift },
      uSlide: { value: cfg.slide },
      uTwist: { value: cfg.twist },
    }

    // 壳自己的花纹和材质；没单独给就沿用本体那套
    const sk = cfg.skin ?? bodyDef.skin
    if (sk) {
      this.uniforms.uSkinRim = { value: new THREE.Color(...sk.rim) }
      this.uniforms.uSkinFlesh = { value: new THREE.Color(...sk.flesh) }
      this.uniforms.uSkinCore = { value: new THREE.Color(...sk.core) }
    }
    const m = cfg.material ?? bodyDef.material ?? {}
    this.material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(...(cfg.color ?? bodyDef.color ?? [1, 1, 1])),
      roughness: m.roughness ?? 0.3,
      metalness: 0,
      clearcoat: m.clearcoat ?? 0.55,
      clearcoatRoughness: m.clearcoatRoughness ?? 0.3,
      sheen: m.sheen ?? 0.2,
      // 半透明：transmission 是真的透光（底下的本体会透出来），
      // opacity 只是把它调淡
      transmission: m.transmission ?? 0,
      thickness: m.thickness ?? 0,
      ior: m.ior ?? 1.45,
      attenuationColor: new THREE.Color(...(m.attenuationColor ?? [1, 1, 1])),
      attenuationDistance: m.attenuationDistance ?? Infinity,
      opacity: m.opacity ?? 1,
      transparent: (m.opacity ?? 1) < 1,
      side: THREE.DoubleSide,
    })
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = `
        attribute float aLift;
        attribute vec3 aLocal;
        attribute float aCell;
        attribute vec3 aCenter;
        attribute float aRim;
        uniform sampler2D uCellTex;
        uniform int uCellCount;
        uniform float uShellGap;
        uniform float uPlateLift;
        uniform float uSlide;
        uniform float uTwist;
        varying float vGone;
        varying float vLift;
      ` + shader.vertexShader
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + DEFORM_GLSL)
        .replace(
          '#include <beginnormal_vertex>',
          `
          int ci_ = int(aCell);
          vec4 st_ = texelFetch(uCellTex, ivec2(ci_, 0), 0);
          vec4 qt_ = texelFetch(uCellTex, ivec2(ci_, 1), 0);
          // 静止时顶点就在 Voronoi 边界上（两片共边，没有缝）；
          // 受力越大往中心收得越多，缝就张开
          vec4 op_ = texelFetch(uCellTex, ivec2(ci_, 2), 0);
          float open_ = op_.x;
          vec3 dir_ = normalize(mix(normalize(position), aCenter, uShellGap * open_ * aRim));
          // 整片绕自己中心转一个小角度，每片方向不同——相邻两片才错得开，
          // 不然只是整体平移，看着还是一整块
          float sgn_ = fract(sin(aCell * 12.9898) * 43758.5453) * 2.0 - 1.0;
          float ang_ = uTwist * open_ * sgn_;
          float cs_ = cos(ang_), sn_ = sin(ang_);
          dir_ = normalize(dir_ * cs_ + cross(aCenter, dir_) * sn_ + aCenter * dot(aCenter, dir_) * (1.0 - cs_));
          vec3 dPos_; vec3 dNor_;
          computeDeformAt(dir_, aLift, dPos_, dNor_);
          vGone = st_.w;
          vLift = aLift;
          // 缝一张开，这片的边就被撬起来一点——像蜡皮要翘起来剥落。
          // 整片还会沿着表面错开：相邻两片一错位，底下纯白的芯就从缝里露出来。
          // 里面那团芯几乎不动，动的是这层壳。
          dPos_ += dNor_ * uPlateLift * open_ * aRim;
          dPos_ += op_.yzw * uSlide * open_;
          if (st_.w > 0.5) {
            // 掉下来了：整片当刚体，自己飞
            vec3 l_ = aLocal;
            vec3 r_ = l_ + 2.0 * cross(qt_.xyz, cross(qt_.xyz, l_) + qt_.w * l_);
            dPos_ = st_.xyz + r_;
            dNor_ = normalize(r_ + qt_.xyz * 0.0001 + vec3(0.0, 0.0, 0.001));
          }
          vec3 objectNormal = dNor_;`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = dPos_;')

      shader.fragmentShader = `varying float vGone;\nvarying float vLift;\nuniform float uThickness;\nfloat vOil_ = 0.0;\n` + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + COMMON_GLSL + SURFACE_GLSL)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, uOilRough, vOil_);`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          // 和本体同一套：轮廓边缘压暗，看着才有厚度。
          // 只给本体加而壳不加的话，我们看到的大部分（壳）还是发白的。
          float edge_ = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float dark_ = 1.0 - uEdgeAO * edge_ * edge_;
          reflectedLight.indirectDiffuse *= dark_;
          reflectedLight.indirectSpecular *= dark_;
          // 油面的高光要收一点：白光源打上去会把橙色整个盖住，
          // 和蛋黄那边是同一个坑。收太多又不像湿的，这个量刚好留住一道反光
          reflectedLight.directSpecular *= mix(1.0, 0.45, vOil_);
          reflectedLight.indirectSpecular *= mix(1.0, 0.35, vOil_);`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          diffuseColor.rgb = skinColor(diffuseColor.rgb);
          // 侧壁压暗：缝才看得出来是有深度的，不然整片是连着的
          diffuseColor.rgb *= 0.35 + 0.65 * smoothstep(0.0, uThickness, vLift);
          // 油从裂口淌出来，是淌在壳外面的——人眼看到的就是这一层。
          // 只画在本体上的话它整个被壳盖住，等于白做
          if (uHoleAt > 0.0) {
            vOil_ = oilAt(vBase);
            diffuseColor.rgb = mix(diffuseColor.rgb, uOilColor, vOil_ * 0.92);
          }`
        )
    }

    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.renderOrder = 1        // 壳画在本体之后
    this.mesh.frustumCulled = false
    this.setOpacity(CONFIG.view.objectOpacity)
    parent.add(this.mesh)
    this.reset()
  }

  setOpacity(v) {
    const base = this.material.userData.baseOpacity ??= (this.cfg.material?.opacity ?? 1)
    this.material.opacity = base * v
    this.material.transparent = this.material.opacity < 1
    this.material.needsUpdate = true
  }

  reset() {
    for (const c of this.cells) {
      c.detached = false
      c.open = 0
      c.strain = 0
      c.life = 0
      c.vel.set(0, 0, 0)
      c.quat.identity()
    }
    this._write()
  }

  _write() {
    const s = this.state
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i]
      s[i * 4 + 0] = c.pos.x; s[i * 4 + 1] = c.pos.y; s[i * 4 + 2] = c.pos.z
      s[i * 4 + 3] = c.detached ? 1 : 0
      const o = (this.cells.length + i) * 4
      s[o + 0] = c.quat.x; s[o + 1] = c.quat.y; s[o + 2] = c.quat.z; s[o + 3] = c.quat.w
      const o2 = (this.cells.length * 2 + i) * 4
      s[o2 + 0] = c.open
      s[o2 + 1] = c.tangent.x; s[o2 + 2] = c.tangent.y; s[o2 + 3] = c.tangent.z
    }
    this.tex.needsUpdate = true
  }

  /**
   * @param {(dir:THREE.Vector3)=>number} scarDepthAt 这个方向累积了多少永久伤害（0..1）
   * @param {(dir:THREE.Vector3)=>number} pressAt     这个方向现在被按得多重（0..1）
   *
   * 缝怎么开：现在的压力 + 已经留下的伤害，取大的那个。
   * 压力是会还回去的（松手缝就合上），伤害不会。
   */
  update(dt, scarDepthAt, shape, pressAt) {
    const cfg = this.cfg
    let changed = false

    for (const c of this.cells) {
      if (!c.detached) {
        const scar = scarDepthAt(c.center)
        const press = pressAt ? pressAt(c.center) : 0
        // 一点点压力就开一点，压力越大开越多
        const want = Math.min(1, Math.max(scar, press * cfg.pressOpen))
        // 追过去，别一帧跳到位
        const k = Math.min(dt * (want > c.open ? cfg.openSpeed : cfg.closeSpeed), 1)
        const next = c.open + (want - c.open) * k
        if (Math.abs(next - c.open) > 1e-4) { c.open = next; changed = true }

        // 缝张到头还继续捏着，这片就撑不住了。
        // 这条不依赖累积伤害——真手一把捏下去就该掉皮，不用按着等。
        if (c.open >= cfg.detachOpen) c.strain += dt
        else c.strain = Math.max(0, c.strain - dt * 2)

        if (scar >= cfg.detachAt || c.strain >= cfg.detachHold) {
          c.open = 1
          c.detached = true
          changed = true
          // 从本体表面的位置起飞
          c.pos.set(c.center.x * shape.x, c.center.y * shape.y, c.center.z * shape.z)
          // 崩开只给一点点外弹的劲，剩下交给重力——要的是"掉下去"，
          // 不是"炸出去"。z 压扁，不然碎片直冲镜头一下就没了。
          c.vel.copy(c.center).multiplyScalar(cfg.pop * (0.6 + Math.random() * 0.5))
          c.vel.z *= 0.25
          c.vel.x += (Math.random() - 0.5) * cfg.pop * 0.4
          c.vel.y -= Math.random() * cfg.pop * 0.3        // 一开始就往下走
          c.spinAxisDamp = 0.6
          c.spin.set(
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9,
            (Math.random() - 0.5) * 9
          )
        }
        continue
      }

      // 掉下来之后就是个自由刚体：重力拉着往下掉，边掉边翻
      c.vel.y -= cfg.gravity * dt
      c.vel.x *= Math.exp(-cfg.drag * dt)             // 横向被空气拖住，轨迹更像在掉
      c.vel.z *= Math.exp(-cfg.drag * dt)
      c.pos.addScaledVector(c.vel, dt)
      const w = new THREE.Quaternion(c.spin.x * dt * 0.5, c.spin.y * dt * 0.5, c.spin.z * dt * 0.5, 1)
      c.quat.multiply(w).normalize()
      c.life += dt
      changed = true

      // 掉出画面就收起来
      if (c.pos.y < -5) {
        c.pos.set(0, -999, 0)
        c.vel.set(0, 0, 0)
      }

      // 过一阵子长回来：不然捏几下壳就全没了，剩一个光秃秃的芯
      if (cfg.regrow > 0 && c.life > cfg.regrow && scarDepthAt(c.center) < cfg.detachAt * 0.6) {
        c.detached = false
        c.life = 0
        c.strain = 0
        c.open = 0
        c.pos.set(0, 0, 0)
        c.vel.set(0, 0, 0)
        c.quat.identity()
      }
    }

    if (changed) this._write()
  }

  dispose() {
    this.scene.remove(this.mesh)
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.tex.dispose()
  }
}
