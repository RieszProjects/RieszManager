import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    preserveSymlinks: true,
    alias: { '@/components/UpdateBanner': path('src/desk/NoUpdates.tsx'), '@': path('.shared') },
  },
  build: { target: 'es2022', rollupOptions: { input: { game: path('index.html'), desk: path('desk.html') } } },
  server: { host: '127.0.0.1' },
})
