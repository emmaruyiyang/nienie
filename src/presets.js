// 一个捏捏 = 一个本体 + （可选）一层脆皮 + 一组声音。
// 本体在 src/bodies.js，脆皮在 src/shells.js——两件独立的东西，这里只负责配对。
import { BODIES } from './bodies.js'
import { SHELLS } from './shells.js'

// 从参考视频里切出来的真声。没给某个捏捏单独配样本时，大家先共用这一组。
//
// 路径要跟着 base 走：本地是 /，但发到 GitHub Pages 上站点在
// 用户名.github.io/仓库名/ 底下，写死 /audio/... 会 404。
const asset = (p) => import.meta.env.BASE_URL.replace(/\/$/, '') + p

export const DEFAULT_SQUEEZE = [
  asset('/audio/squeeze-1.wav'),
  asset('/audio/squeeze-2.wav'),
  asset('/audio/squeeze-3.wav'),
]

const sound = (tone, decay) => ({ squeeze: DEFAULT_SQUEEZE, release: [], tone, decay })

export const PRESETS = [
  { id: 'apple', name: '苹果片', body: BODIES.appleSlice, shell: SHELLS.appleWax,  audio: sound(4200, 4) },
  { id: 'egg',   name: '咸鸭蛋', body: BODIES.egg,        shell: SHELLS.eggShell,  audio: sound(2200, 7) },
]

export const findPreset = (id) => PRESETS.find((p) => p.id === id) ?? PRESETS[0]
