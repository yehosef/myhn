import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// `bun run dev` serves the UI on 5173 and proxies /api to the always-on server on 9001.
export default defineConfig({
  plugins: [vue()],
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:9001', changeOrigin: false } } },
})
