import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: __dirname,
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5317,
    proxy: {
      '^/api/': { target: 'http://127.0.0.1:8797', ws: true },
      '^/v/': 'http://127.0.0.1:8797',
      '^/s/': 'http://127.0.0.1:8797',
    },
  },
})
