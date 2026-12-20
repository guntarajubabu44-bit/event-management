import process from 'node:process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const apiProxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:5000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
            return 'vendor-charts'
          }
          if (id.includes('node_modules/@tanstack/react-query')) {
            return 'vendor-query'
          }
          if (
            id.includes('node_modules/socket.io-client') ||
            id.includes('node_modules/engine.io-client')
          ) {
            return 'vendor-socket'
          }
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react-router')
          ) {
            return 'vendor-react'
          }
          return undefined
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('error', (error, request) => {
            const route = String(request?.url || '').split('?')[0]
            process.stderr.write(
              `[vite proxy] ${request?.method || 'GET'} ${route} failed: ${error?.code || 'UPSTREAM_ERROR'}\n`,
            )
          })
        },
      },
      '/socket.io': {
        target: apiProxyTarget,
        ws: true,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('error', (error, request) => {
            const route = String(request?.url || '').split('?')[0]
            process.stderr.write(
              `[vite proxy] ${request?.method || 'GET'} ${route} failed: ${error?.code || 'UPSTREAM_ERROR'}\n`,
            )
          })
        },
      },
    },
  },
})
