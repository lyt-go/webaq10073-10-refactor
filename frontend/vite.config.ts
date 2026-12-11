import { fileURLToPath, URL } from 'node:url'
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// 开发服务器下，把生产构建产出的 audit-build-manifest.json 挂到原始地址，
// 使 audit-lab 旧有的默认清单地址在 dev 模式（先执行过 build）也可读取。
function serveBuiltManifest(): Plugin {
  return {
    name: 'serve-built-audit-manifest',
    configureServer(server) {
      server.middlewares.use('/audit-build-manifest.json', (req, res, next) => {
        const manifestFile = fileURLToPath(new URL('./dist/audit-build-manifest.json', import.meta.url))
        if (existsSync(manifestFile)) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(readFileSync(manifestFile))
          return
        }
        next()
      })
    },
  }
}

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue(), serveBuiltManifest()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    manifest: 'audit-build-manifest.json',
    rollupOptions: {
      input: {
        app: 'index.html',
        desk: 'desk.html',
        auditLab: 'audit-lab.html',
        chunkTrials: 'chunk-trials.html',
      },
    },
    sourcemap: false,
  },
})
