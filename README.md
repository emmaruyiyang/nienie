# 脆 Crisp — squishy-cam

一个纯白的网页：手里攥着真实的捏捏，摄像头读你的手，屏幕上一颗白色的数字捏捏
跟着一起变形，并发出脆皮捏捏的响声。全部在浏览器里跑，没有后端。

## 跑起来

```bash
npm install
npm run dev
```

打开 http://localhost:5173 ，点中间的"捏"字（摄像头和声音都需要一次用户手势）。
按 `D` 打开 grip / gripSpeed 的实时曲线。

## 结构

```
index.html            三层：摄像头 video → 白雾 div → three.js canvas
src/config.js         所有手感参数都在这里，调手感只改这个文件
src/hand/tracker.js   摄像头 + MediaPipe 手部 21 点
src/hand/grip.js      21 点 → grip(0–1) 与 gripSpeed；切出"一次攥握"
src/metrics.js        深度 / 脆度 / 节奏
src/visual/ball.js    three.js 白球，顶点着色器做挤压与褶皱，弹簧回弹
src/visual/fog.js     雾层厚度（节奏越稳越薄）
src/audio/engine.js   样本播放，缺样本时退回合成的"咔"
src/ui/debugOverlay.js 实时曲线
```

一路信号两路输出：`grip` 是中心，球和声音都只读它。

## 声音素材

1. 参考视频放在 `audio/raw/`（不进 git）。
2. `npm run audio:extract` 把视频音轨抽成 `public/clips/*.wav` 并生成波形数据。
3. `npm run dev` 后打开 http://localhost:5173/studio.html ：
   左边放视频、右边看波形，任意拖一段起止，试听/循环/导出。
4. 导出的文件按 `squeeze-1.wav` / `release-1.wav` 命名放进 `audio/`，
   页面会自动用它们替换合成音（命名见 `src/config.js` 的 `audio.samples`）。

## 待办

见项目文档。先做里程碑 1（信号干净）→ 2（球）→ 3（声音）→ 4（雾）→ 5（手感）。
