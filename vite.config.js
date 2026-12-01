import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// `bun run dev` serves the UI on 5173 and proxies /api to the always-on server on 9001.
export default defineConfig({
  plugins: [vue()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:9001' } },
})
