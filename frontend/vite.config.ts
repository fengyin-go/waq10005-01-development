import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
// 普通 vite build 仍然只出公开产物（无 sourcemap）；
// 值班发布走 scripts/release.ts，通过 RELEASE_* 环境变量产出带 hidden sourcemap 的暂存目录，
// 再拆成公开发布包（0 个 sourcemap）与内部诊断包（同次构建的 sourcemap）。
const releaseVersion = process.env.RELEASE_VERSION ?? '0.0.0-local'
const releaseBuildId = process.env.RELEASE_BUILD_ID ?? `local-${Date.now()}`
const releaseOutDir = process.env.RELEASE_OUT_DIR ?? 'dist'
const releaseSourcemap =
  process.env.RELEASE_SOURCEMAP === '1'
    ? 'hidden'
    : process.env.INTERNAL_DEBUG === '1'
      ? 'hidden'
      : false

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    // 浏览器报错采集靠这两个常量把报告钉在具体发布上。
    __RELEASE_VERSION__: JSON.stringify(releaseVersion),
    __RELEASE_BUILD_ID__: JSON.stringify(releaseBuildId),
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: releaseOutDir,
    emptyOutDir: true,
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: releaseSourcemap,
  },
})
