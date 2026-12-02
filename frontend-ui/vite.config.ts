import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['.loca.lt'],
    proxy: {
      '/auth': 'http://127.0.0.1:8001',
      '/users': 'http://127.0.0.1:8001',
      '/tourism-api': {
        target: 'http://127.0.0.1:8002',
        rewrite: (path) => path.replace(/^\/tourism-api/, ''),
      },
    },
  },
})
