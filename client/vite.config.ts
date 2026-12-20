import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Forward /api requests to the Express server, so the browser
    // talks to one origin and the API key never reaches the frontend.
    proxy: {
      '/api': 'http://localhost:5000',
    },
  },
})
