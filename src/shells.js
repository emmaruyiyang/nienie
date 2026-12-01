// 脆皮：裹在本体外面的一层薄壳，和本体是两件独立的东西。
// 壳自己有形状分片、自己的花纹和材质；它跟本体跑同一套形变 GLSL，
// 所以外轮廓一直贴合——不是对齐出来的，是算出来就一定贴合。
//
// 一个本体可以换不同的壳，也可以不套壳。
//
// cells      分成多少片（球面 Voronoi）
// thickness  壳有多厚，也是片与片之间缝的深度
// gap        缝有多宽
// detachAt   这一片累积多少伤害就崩下来
// pop        崩下来往外弹多远
// skin       壳自己的花纹；不写就借本体的
// material   壳自己的材质；不写就借本体的

export const SHELLS = {
  // 苹果的红蜡皮：不透明、自己带花纹。
  // 它一裂一错位，底下纯白的芯就从缝里露出来——参考视频里那些白线就是这么来的。
  appleWax: {
    name: '苹果蜡皮',
    opaque: true,
    cells: 76,
    jitter: 1.05,      // 形状不规整
    sizeVary: 0.8,     // 大小差得开：有整块大片，也有细碎渣
    thickness: 0.035,
    gap: 0.05,
    detachAt: 0.85,
    detachHold: 1.3,
    plateLift: 0.045,
    slide: 0.17,        // 碎片沿着表面错位多远
    twist: 0.2,         // 再各自拧一个角度，错得更乱
    pop: 0.9,
    skin: {
      rim:   [0.62, 0.035, 0.028],
      flesh: [0.99, 0.97, 0.90],
      core:  [0.95, 0.72, 0.06],
    },
    material: { roughness: 0.8, clearcoat: 0, clearcoatRoughness: 0.9, sheen: 0.15 },
  },

  // 蛋壳：更脆、片更大、一碰就掉
  // 蛋壳：比苹果那层蜡脆得多，几下就碎——碎了里面的咸蛋黄就流出来
  eggShell: {
    name: '蛋壳',
    opaque: true,
    cells: 52,
    jitter: 0.95,
    sizeVary: 0.7,
    thickness: 0.03,
    gap: 0.035,
    detachAt: 0.14,   // 实测 depth 到约 0.3 掉第一片（这个值隔着距离衰减过，比 holeAt 小得多才对得上）
    detachHold: 0.4,
    slide: 0.12,
    twist: 0.16,
    pop: 1.1,
    material: { roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.55, sheen: 0.2 },
  },
}
