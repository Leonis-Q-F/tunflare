import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

function manualChunks(id: string) {
  const path = id.replace(/\\/g, '/')
  if (!path.includes('node_modules')) return undefined
  if (
    path.includes('/node_modules/react/') ||
    path.includes('/node_modules/react-dom/') ||
    path.includes('/node_modules/scheduler/') ||
    path.includes('/node_modules/react-router') ||
    path.includes('/node_modules/@tanstack/')
  )
    return 'framework'
  if (
    path.includes('/node_modules/radix-ui/') ||
    path.includes('/node_modules/@radix-ui/') ||
    path.includes('/node_modules/@floating-ui/')
  )
    return 'radix'
  return undefined
}

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false } } },
})
