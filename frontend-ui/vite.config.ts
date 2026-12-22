import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { pocketPlugin } from './pocketPlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pocketPlugin()],
  // The route viewer and the lazy cluster map must use the same Leaflet module.
  optimizeDeps: { include: ['leaflet', 'leaflet.markercluster', 'pdfmake/build/pdfmake', 'pdfmake/build/vfs_fonts'] },
  server: {
    host: "127.0.0.1",
    strictPort: true,
    allowedHosts: ['.loca.lt'],
    proxy: {
      '/auth': 'http://127.0.0.1:8001',
      '/admin/users': 'http://127.0.0.1:8001',
      '/users': 'http://127.0.0.1:8001',
      '/ai-api': {
        target: 'http://127.0.0.1:8003',
        rewrite: (path) => path.replace(/^\/ai-api/, ''),
      },
      '/tourism-api': {
        target: 'http://127.0.0.1:8002',
        rewrite: (path) => path.replace(/^\/tourism-api/, ''),
      },
    },
  },
})
