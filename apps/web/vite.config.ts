import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The demo is served from a folder on GitHub Pages, so its files are found relative to the page.
// The full app is served from the root, at addresses of any depth.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'demo' ? './' : '/',
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist', license: { fileName: 'licences.md' } },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8080', ws: true } } },
}))
