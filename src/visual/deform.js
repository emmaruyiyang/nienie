// 本体和脆皮共用的一段 GLSL。
// 两个是各自独立的 mesh、各自的材质，但形变跑的是同一套代码——
// 所以壳永远贴着本体走，不会脱节。
import { CONFIG } from '../config.js'
import { MAX_CONTACTS } from '../hand/contacts.js'

// 留疤的位置：按得够重够久，蜡壳就在这里裂开、而且永远弹不回去了
export const MAX_SCARS = 12

// 形变注入到 MeshPhysicalMaterial 的顶点着色器里：
// 形状和凹陷还是我们自己算，光照交给 three 的 PBR（高光、环境反射、次表面感）。
export const COMMON_GLSL = /* glsl */ `
  #define MAX_CONTACTS ${MAX_CONTACTS}
  #define MAX_SCARS ${MAX_SCARS}

  uniform vec4  uScarPos[MAX_SCARS];   // xyz = 疤的位置, w = 深度(0..1)
  uniform vec3  uScarDir[MAX_SCARS];
  uniform float uScarFalloff;

  vec3 hash3(vec3 p){
    p = vec3(dot(p,vec3(127.1,311.7,74.7)),
             dot(p,vec3(269.5,183.3,246.1)),
             dot(p,vec3(113.5,271.9,124.6)));
    return fract(sin(p)*43758.5453123)*2.0-1.0;
  }
  float dnoise(vec3 p){
    vec3 i = floor(p), f = fract(p);
    vec3 u = f*f*(3.0-2.0*f);
    float n = 0.0;
    for(int x=0;x<2;x++) for(int y=0;y<2;y++) for(int z=0;z<2;z++){
      vec3 o = vec3(float(x),float(y),float(z));
      n += dot(hash3(i+o), f-o) *
           mix(1.0-u.x,u.x,o.x) * mix(1.0-u.y,u.y,o.y) * mix(1.0-u.z,u.z,o.z);
    }
    return n;
  }

  // 这一点上累积了多少永久伤害
  float scarAt(vec3 base){
    float s = 0.0;
    for (int i = 0; i < MAX_SCARS; i++) {
      float w = uScarPos[i].w;
      if (w <= 0.001) continue;
      s = max(s, w * smoothstep(uScarFalloff, 0.0, distance(base, uScarPos[i].xyz)));
    }
    return s;
  }
`

export const DEFORM_GLSL = /* glsl */ `
  uniform float uDTime;
  uniform float uGrip;
  uniform float uWobble;     // 松手之后的晃动
  uniform float uWrinkle;
  uniform float uBreathe;
  uniform float uMaxDent;
  uniform vec3  uShape;
  uniform float uTaper;
  uniform float uSquat;      // 底部压平：像放在桌面上被自重压扁
  uniform float uPlastic;    // 疤能压掉多深（0 = 完全弹回来）
  uniform float uElastic;    // 手还按着时的那份形变有多深（松手会全还回去的那一份）
  uniform vec4  uContactPos[MAX_CONTACTS];   // xyz = 接触点, w = 按压量
  uniform vec3  uContactDir[MAX_CONTACTS];
  uniform float uContactR[MAX_CONTACTS];   // 每个接触点影响多大一片
  uniform float uFalloff;
  uniform float uBulge;
  uniform float uSwell;      // 体积守恒：凹进去的料要鼓到别处去，鼓多高
  uniform float uSwellRing;  // 鼓在哪儿：0 = 整个球面均摊，1 = 全集中在坑边上那一圈

  varying vec3 vSphere;
  varying vec3 vBase;
  varying float vPress;

  vec3 shapeOf(vec3 sphere) {
    vec3 p = sphere * uShape;
    p.xz *= 1.0 - uTaper * smoothstep(-0.2, 1.0, sphere.y);
    // 底部往上收 + 往外摊开：坐在桌面上被自重压扁的样子
    float low = smoothstep(0.1, -1.0, sphere.y);
    p.y += uSquat * low * 0.55;
    p.xz *= 1.0 + uSquat * low * 0.22;
    return p;
  }

  vec3 displaceAt(vec3 base, vec3 n, out float dentOut) {
    vec3 p = base;
    float dent = 0.0;
    float cover = 0.0;   // 这一点被凹陷波及了多少（1 = 正在坑底）
    for (int i = 0; i < MAX_CONTACTS; i++) {
      float press = uContactPos[i].w;
      if (press <= 0.001) continue;
      float d = distance(base, uContactPos[i].xyz);
      float fall = smoothstep(uContactR[i], 0.0, d);
      p += uContactDir[i] * press * fall * uMaxDent * uElastic;
      float ring = fall * (1.0 - fall) * 4.0;
      p += n * press * ring * uBulge * uMaxDent * uElastic;
      dent = max(dent, press * fall);
      cover = max(cover, fall);
    }
    // 永久凹陷：松手也留在那儿
    for (int i = 0; i < MAX_SCARS; i++) {
      float w = uScarPos[i].w;
      if (w <= 0.001) continue;
      float fall = smoothstep(uScarFalloff, 0.0, distance(base, uScarPos[i].xyz));
      p += uScarDir[i] * w * fall * uMaxDent * uPlastic;
      cover = max(cover, fall);
      // 疤的边缘被挤出来一圈
      p += n * w * fall * (1.0 - fall) * 3.0 * uBulge * uMaxDent * uPlastic * 0.6;
    }
    // 整体的那一下缩放也算弹性：黏土不该整个鼓一下
    // 体积守恒：捏瘪的那块挤出去的料要跑到别处去。
    // 摊到整个球面上几乎看不见，真黏土是坑边上鼓起一圈，
    // 所以用 cover*(1-cover) 这个在坑沿最大的权重把料堆过去。
    float ring_ = cover * (1.0 - cover) * 4.0;
    p += n * uSwell * mix(1.0 - cover, ring_, uSwellRing);

    // 整体的那一下缩放也算弹性：黏土不该整个鼓一下
    float squash = uGrip * uMaxDent * 0.18 * uElastic;
    p.x *= 1.0 - squash + uWobble;
    p.y *= 1.0 + squash * 0.45 - uWobble;
    p.z *= 1.0 + uWobble * 0.5;
    p += n * dnoise(base * ${CONFIG.ball.wrinkleScale.toFixed(2)} + uDTime * 0.25)
           * uWrinkle * max(dent, uGrip * 0.3);
    p += n * sin(uDTime * ${CONFIG.ball.breatheSpeed.toFixed(2)}) * uBreathe;
    dentOut = dent;
    return p;
  }

  // 位置和法线一起算：法线靠有限差分，否则凹陷没有明暗
  // lift = 沿法线往外抬多少（壳比本体高一点）
  void computeDeformAt(vec3 sphere, float lift, out vec3 dPos, out vec3 dNor) {
    vec3 base = shapeOf(sphere);
    vec3 n = normalize(base / max(uShape, vec3(0.05)));
    float dent;
    dPos = displaceAt(base, n, dent);

    vSphere = sphere;
    vBase = base;
    vPress = dent;

    vec3 t1 = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0,1.0,0.0)) : cross(n, vec3(1.0,0.0,0.0)));
    vec3 t2 = cross(n, t1);
    float e = 0.035;
    float junk;
    vec3 pa = displaceAt(shapeOf(normalize(sphere + t1 * e)), n, junk);
    vec3 pb = displaceAt(shapeOf(normalize(sphere + t2 * e)), n, junk);
    dNor = normalize(cross(pa - dPos, pb - dPos));
    if (dot(dNor, n) < 0.0) dNor = -dNor;
    dPos += dNor * lift;
  }

  void computeDeform(out vec3 dPos, out vec3 dNor) {
    computeDeformAt(normalize(position), 0.0, dPos, dNor);
  }
`

// 表面：外层是一层薄蜡（有花纹、有光），底下是哑光的黏土。
// 捏裂了就从裂缝里露出黏土。
export const SURFACE_GLSL = /* glsl */ `
  uniform float uSkin;        // 0 = 纯色, 1 = 苹果片
  uniform vec3  uSkinRim;     // 果皮红
  uniform vec3  uSkinFlesh;   // 果肉
  uniform vec3  uSkinCore;    // 中心的小星星
  uniform vec3  uClay;        // 蜡底下的黏土
  uniform float uHoleAt;      // 伤到这个程度，本体就在这儿破个洞（露出里面那层）
  uniform vec4  uHolePos;     // 唯一那个破口：xyz = 位置, w = 深度（0 = 还没破）

  // 破洞只认这一个疤，不是每个疤各开各的。
  // 真的蛋白不会被捏出一排圆孔，它只在一处破开、然后那个口子越撑越大。
  float holeDamage(vec3 base){
    if (uHolePos.w <= 0.001) return 0.0;
    return uHolePos.w * smoothstep(uScarFalloff, 0.0, distance(base, uHolePos.xyz));
  }
  uniform float uAO;          // 凹陷和褶皱里压多暗。有暗部才看着有厚度有分量
  uniform float uEdgeAO;      // 轮廓边缘压多暗：掠射角看过去是物体的厚度
  uniform float uInnerDark;   // 内壁压多暗
  uniform float uCrackAmt;    // 这个捏捏裂得厉害不厉害

  varying vec3 vSphere;
  varying vec3 vBase;
  varying float vPress;

  // 蜡壳的裂纹：噪声过零的地方拉出细线
  float crackLines(vec3 p){
    float n = dnoise(p * 3.0) + 0.5 * dnoise(p * 7.0) + 0.22 * dnoise(p * 17.0);
    return 1.0 - smoothstep(0.0, 0.042, abs(n));
  }

  // ——— 咸蛋黄的油 ———
  // 破口里渗出来的油，顺着蛋白的外表面往下淌。
  // 它不是自由落体的液滴：表面张力把它按在壳上，所以这是一条贴着面走的痕迹，
  // 而不是一团飞出去的东西。方向永远是世界的下方（uGravity 已经转进物体坐标系），
  // 所以你把蛋转过去，油还是往下流。
  uniform vec3  uGravity;     // 重力方向，物体坐标系
  uniform vec3  uOilSrc;      // 油从哪儿渗出来：就是那个唯一的破口
  uniform float uOilLen;      // 淌出去多长；0 = 还没破
  uniform vec3  uOilColor;
  uniform float uOilWidth;
  uniform float uOilRough;    // 油面有多亮（越小越亮）

  // 油只有一个源头：那个唯一的破口（见 body.js 的 holeScar）。
  // 以前是每个疤各淌各的，一只手捏下去十几个疤，油糊成一片。
  float oilAt(vec3 p){
    float L = uOilLen;
    if (L <= 0.001) return 0.0;
    vec3 nrm = normalize(p);
    // 只画在破口这一面，不然会绕到背面去
    if (dot(nrm, normalize(uOilSrc)) < -0.1) return 0.0;

    vec3  d  = p - uOilSrc;
    float dn = dot(d, uGravity);                        // 向下为正
    vec3  tx = normalize(cross(uGravity, nrm) + vec3(1e-4));
    float lx = dot(d, tx);                              // 左右偏移，带正负

    // ① 洞口那一摊：渗出来的油先在破口边上积住，往下拉成水滴形。
    //    这一摊才是「流油」的主体——只有一条细线看着像划痕不像油。
    //    也得够宽：比洞还窄的话整摊都藏在洞里，外面什么都看不见。
    float pr = uOilWidth * 3.0;
    float ry = dn > 0.0 ? dn / (pr + L * 0.3)           // 往下淌得远
                        : -dn / (pr * 0.3);             // 往上几乎不扩散
    float a = 1.0 - smoothstep(0.62, 1.0, length(vec2(lx / pr, ry)));

    // ② 细流：从那摊底下继续往下爬，末端鼓一个圆头（表面张力）
    if (dn <= 0.0) return a;
    float t = dn / L;
    if (t > 1.0) return a;
    float w   = uOilWidth * (0.85 - 0.3 * t) * (1.0 + 1.5 * smoothstep(0.72, 0.95, t));
    // 不走直线：左右晃一点。噪声的后两个坐标要避开整数格点，否则退化成 0
    float wob = dnoise(vec3(dn * 3.2, 1.7, 4.1)) * uOilWidth * 1.1;
    float edge = smoothstep(w, w * 0.2, abs(lx - wob));
    return max(a, edge * (1.0 - smoothstep(0.92, 1.0, t)));
  }

  vec3 skinColor(vec3 flat_){
    if (uSkin < 0.5) return flat_;
    float rr = length(vSphere.xy);              // 0 = 圆心, 1 = 外缘
    float a  = atan(vSphere.y, vSphere.x);

    // 外缘那一圈红皮，稍微卷到正面来一点
    float rim = smoothstep(0.62, 0.80, rr);
    vec3 col = mix(uSkinFlesh, uSkinRim, rim);

    // 果肉：靠近皮的地方偏黄、有极淡的放射纹
    col *= 1.0 - 0.05 * smoothstep(0.2, 0.85, rr);
    col *= 1.0 + 0.018 * sin(a * 31.0) * (1.0 - rim);

    // 中心的五角星核
    float lobe = pow(max(cos(a * 5.0), 0.0), 0.45);
    float sr = 0.035 + 0.11 * lobe;
    float star = smoothstep(sr, sr * 0.55, rr);
    col = mix(col, uSkinCore, star * (1.0 - rim));

    // 红皮上一点不均匀，别像塑料
    col *= 1.0 + 0.06 * dnoise(vBase * 7.0) * rim;
    return col;
  }
`

