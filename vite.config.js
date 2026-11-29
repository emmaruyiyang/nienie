import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  // 发到 GitHub Pages 时站点在 用户名.github.io/仓库名/ 下，
  // 所有资源路径都要带这个前缀。本地开发保持 '/'。
  // 构建时用 BASE_PATH 环境变量指定，见 .github/workflows/pages.yml
  base: process.env.BASE_PATH || '/',
  server: { host: 'localhost', port: 5173 },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        studio: resolve(import.meta.dirname, 'studio.html'),
      },
    },
  },
})
