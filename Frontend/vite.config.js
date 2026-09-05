import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // ตอน dev ให้ Vite เป็นตัวกลางส่งต่อ /api ไปที่ Flask
    // ทำให้ browser เห็นว่าเป็น origin เดียวกัน จึงไม่ติดปัญหา CORS
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
})
