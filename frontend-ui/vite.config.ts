import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
