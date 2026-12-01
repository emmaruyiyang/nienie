// 所有手感参数集中在这里。里程碑 5 的"调手感"就是调这个文件。
export const CONFIG = {
  hand: {
    // MediaPipe 模型与 wasm：默认走 CDN；想离线就把文件放进 public/models/ 再改这里
    wasmBase: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    modelUrl:
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    numHands: 2,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
    // grip 的平滑：越小越跟手、越抖
    smoothing: 0.35,
    // 自标定：开手/握拳的原始值范围，运行中持续放宽
    calibration: { openRaw: 1.9, closedRaw: 0.75, adapt: 0.02 },
  },

  squeeze: {
    // 一次"攥握"的状态机阈值（grip 0–1）
    enterThreshold: 0.55,
    exitThreshold: 0.4,
    // 低于这个速度不算一次有效的捏，避免慢慢收手误触
    minSpeedToFire: 0.6,
    // 两次触发之间的最短间隔（ms），防抖
    refractoryMs: 90,
  },

  // 画面：手影的可见度 + 球在屏幕上占多大
  view: {
    // 锁住朝向：开了就拖不动，永远停在各自的默认角度。
    // 现在是关的——可以拖着转，按 0 回到默认角度，按 L 锁/解锁。
    lockFront: false,
    // 拖拽旋转
    dragSpeed: 0.012,
    dragDamping: 6,
    // 捏捏整体的不透明度。调到 1 以下能透过它看见手，
    // 但半透明看着就轻飘——要有分量就留在 1。按 T 开关。
    objectOpacity: 1,
    // 相机离球越远，球在屏幕上越小
    camDistance: 7.2,
    // 摄像头画面：现在按原样呈现（彩色、不模糊）
    camOpacity: 1,
    camBlur: 0,
  },

  // 灯光：白物体靠高光和环境反射才立得起来
  light: {
    exposure: 1.0,
    key: 1.6,
    fill: 0.5,
    rim: 1.1,
    ambient: 0.35,
  },

  // 从手上读"用了多大力"
  pressure: {
    // 拇指尖到食指尖的距离（按手的尺度归一）：张开到合拢的范围
    pinchOpen: 1.6,
    pinchClosed: 0.35,
    // 手在画面里多大算"靠近"：相对第一次看到这只手时的尺度
    nearBase: 1.0,
    nearRange: 0.6,
    // 五指聚拢：指尖离重心的平均距离（按手的尺度归一）。
    // 实测：手张开 spread ≈ 0.75，五指捏拢 ≈ 0.34。
    // gatherOpen 取得比"张开"再高一点点，张开的手才读成 0。
    gatherOpen: 0.78,
    gatherClosed: 0.36,
    // 两种用力方式的权重
    pinchWeight: 1.0,
    gripWeight: 0.9,
    // 总增益：真手按出来的 pressure 偏小就把它调大。
    // 按 D 看 pressure 那一行的峰值，拿 1 除以它就是该填的数。
    // 实测 gain 4.0 时 pressure 一直顶在 1.00，等于全程满量程、分不出轻重。
    // 降到 2.0，用力捏大概落在 0.5–0.7。
    gain: 2.0,
  },

  // 按 P 的压力扫描演示
  demo: {
    // 真手捏到头大概就 0.35，扫到 1 后面一大半全是饱和，没意义
    maxPress: 0.4,
    duration: 6,      // 从 0 推到 maxPress 要几秒
    holdAtTop: 1.2,   // 推到头之后按住多久
    rest: 1.5,        // 松开、复原、下一轮之前歇多久
  },

  // 戳/捏的接触：指尖怎么变成球上的凹陷
  touch: {
    // 指尖离球心多远开始算接触（球半径的倍数）
    // 重叠度：关键点离球心多近才算压在上面（球半径的倍数）
    overlapInner: 0.55,
    overlapOuter: 1.15,
    // 捏的手势门：gather 低于 gatherGate 完全不形变，到 gatherFull 全开。
    // 张开的手掌压上去应该一点都不凹——凹不凹取决于"在不在捏"，不是"碰没碰到"。
    gatherGate: 0.3,
    gatherFull: 0.75,
    reach: 1.35,
    // 整只手压上去的那个大接触点
    palmFalloff: 1.5,   // 影响范围：比指尖(0.62)宽得多，覆盖大半个捏捏
    palmGain: 1.1,      // 相对指尖的力度。手指点变多了，手掌不用那么强势
    // 单个指尖最深能凹多少（球半径的比例）
    maxPress: 0.8,
    // 凹陷的影响半径（球半径的比例）——越小越像"戳"，越大越像"捂"
    falloff: 0.9,       // 凹陷影响范围：宽 = 圆钝的黏土坑，窄 = 尖锐的折痕
    // 凹陷周围被挤出来的隆起
    bulge: 0.18,        // 凹陷边上拱起的那一圈。纸会拱，黏土基本不拱
    // 按到这个深度就响一声
    soundThreshold: 0.22,
    // 位置本身能压多少（没用力，只是手指搭上去）
    idleShare: 0.1,
    // 按住不放时继续往下陷：多久到底，最多再加多少
    holdTime: 0.7,
    holdGain: 0.45,
    // 每个接触点自己的弹簧
    spring: 140,
    damping: 13,
  },

  // 蜡壳 + 黏土：按得够重够久会留下永久凹陷，蜡壳在那里裂开。
  // 每个捏捏可以在 presets.js 的 wax 段里改。
  plastic: {
    threshold: 0.16,     // 按到这个力度以上才开始留痕
    rate: 2.2,           // 留痕速度（每秒）
    maxDepth: 1.0,       // 单个疤最深能到多少
    mergeRadius: 0.45,   // 这个距离内的两次按压算同一个疤（真手会抖，放宽一点）
    scarRadius: 0.72,    // 一个疤影响多大一片。黏土的坑是钝的，要宽一些
    plastic: 0,          // 疤压掉多深（0 = 完全弹回来，纯弹性）
    // 没在碰的时候凹陷每秒长平多少。
    // 0 = 捏成什么样就一直是什么样，只有按 R 才复原。真捏捏就是这样。
    heal: 0,
    // 体积守恒：凹进去的料摊到没被压的地方鼓出来。
    // 1 = 总体积基本不变，0 = 捏哪儿瘪哪儿、整体越捏越小。
    volumeKeep: 1,
    volumeRing: 0.8,     // 鼓在哪儿：0 = 整个表面均摊，1 = 全堆在坑沿
    // 严格守恒算出来的鼓起高度能到半径的三分之一——凹陷本来就深、
    // 占了三分之一表面，料确实有那么多。但那个幅度看着像整个炸开。
    // 所以这里按"看着对"来定，不追求严格守恒。
    volumeGain: 0.6,
    volumeMax: 0.06,     // 鼓起高度的硬上限（球半径的倍数）。保命用的，别去掉
    crack: 0,            // 裂纹明不明显
  },

  // 脆皮：一层裂成多边形的薄壳，按狠了会一片片掉下来
  shell: {
    cells: 46,         // 分成多少片
    jitter: 0.9,       // 形状乱到什么程度：0 = 规整，1 以上很乱
    sizeVary: 0.6,     // 大小差多少：0 = 每片差不多大，1 = 有的一大片有的小碎块
    thickness: 0.045,  // 壳比本体高多少（也是缝的深度）
    gap: 0.055,        // 缝最大能开多宽（静止时是 0，完全合上）
    // 压力换算成开缝的倍率。实测真手用力捏到 press ≈ 0.3，
    // 所以 0.3 就要顶满：3.2 ≈ 1 / 0.31。换人要重标。
    pressOpen: 3.2,
    plateLift: 0.05,   // 缝张开时这片的边翘起多高
    slide: 0.06,       // 这片沿着表面错开多远
    twist: 0.1,        // 这片绕自己中心转多少弧度（每片方向不同）
    openSpeed: 14,     // 缝张开多快
    closeSpeed: 6,     // 松手合回去多快（比张开慢，像蜡在回弹）
    // 累积伤害到这个程度这一片就崩下来。
    // 这条是"按得够狠"的路，上面 detachHold 是"按得够久"的路，哪条先到算哪条。
    // 调高 = 轻捏怎么按都掉不下来，只有真用力才掉。
    detachAt: 0.85,
    detachOpen: 0.88,  // 缝张到这个程度算"撑开了"（高 = 要捏得更狠才开始掉）
    detachHold: 1.3,   // 撑开后还要再撑这么久（秒）才掉。长 = 难捏下来
    pop: 1.0,          // 崩下来时往外弹多少（小一点，主要靠重力掉下去）
    gravity: 5.0,      // 掉落加速度
    regrow: 0,         // 掉下去的皮过几秒长回来。0 = 不长，掉了就是掉了
    drag: 1.8,         // 横向阻力：越大越快变成竖直下落
  },

  ball: {
    // 看着有没有分量，八成靠暗部。两个都调 0 会变回那种发白的薄壳感。
    ao: 0.45,          // 凹陷/褶皱里压多暗
    edgeAO: 0.35,      // 轮廓边缘压多暗
    radius: 1.0,
    segments: 128,
    // grip → 最大凹陷深度（半径比例）
    maxDent: 0.42,
    // 褶皱噪声
    innerDark: 0.34,       // 内壁压多暗。实心的东西从洞口看进去是暗的，
                           // 跟外面一样亮就成了空心灯笼
    oilFollow: 3.0,        // 转动之后油要多快重新找到"下"
    wrinkleScale: 5.5,
    wrinkleAmount: 0.12,
    // 松手回弹的弹簧
    // 松手之后整体晃动的弹簧
    wobbleSpring: { stiffness: 190, damping: 9 },
    breatheAmp: 0.012,
    breatheSpeed: 0.9,
  },

  audio: {
    // 样本按捏捏分组，见 src/presets.js 的 audio 段
    // gripSpeed → 音量 / 音高
    gainRange: [0.25, 1.0],
    rateRange: [0.88, 1.18],
    releaseGain: 0.55,
    // 掉一片皮的脆响。没单独录碎片音，是拿捏的样本提速 + 高通出来的。
    shard: {
      rate: [2.2, 3.4],   // 放快多少倍
      highpass: 1800,     // 只留亮的那部分，和捏的闷响分开
      decay: 0.07,        // 多短一声
      gain: 1.4,          // 高通滤掉一多半能量，所以这个数要给得比直觉大
    },
    // 手压得越多声音越响：完全没压上去时只剩这个比例
    overlapFloor: 0.25,
    // 每次播放的微抖：同一条样本连捏几下也不会听出是循环
    rateJitter: 0.06,
    gainJitter: 0.1,
    // 上一声被下一次捏打断时的淡出时间
    cutFade: 0.05,
  },

  fog: {
    // 白蒙版：固定 50%
    baseAlpha: 0.5,
    // 节奏好时最薄到这里（想完全不变就写成和 baseAlpha 一样）
    minAlpha: 0.38,
    easePerSecond: 0.35,
  },

  // 遮挡：把摄像头画面按手的轮廓裁出来盖在 3D 之上，
  // 看起来就是手挡着捏捏。轮廓是拿关键点拼的，不够稳，先关掉。
  // 代码都留着，按 O 随时打开对比。要做稳得上分割模型真抠图。
  occlusion: {
    enabled: false,
    fingerWidth: 0.42,   // 手指画多粗（相对手腕→中指根的长度）
    palmGrow: 0.22,      // 手掌轮廓往外撑多少
    feather: 7,          // 边缘羽化，px
    // 只让朝镜头那一侧的手指遮挡；关掉就是整只手都挡
    frontOnly: true,
    zBias: 0.015,        // 判定前后的容差，手抖时别一闪一闪
  },

  metrics: {
    // 节奏：看最近几次攥握的间隔
    rhythmWindow: 6,
    // 间隔方差小于这个值算"有律动"
    rhythmTolerance: 0.18,
  },
}
