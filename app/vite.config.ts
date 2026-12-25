import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// base './' so the same build works when served by the PC, inside Electron and inside the phone app.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist', chunkSizeWarningLimit: 700,
    // libraries that seldom change stay in files of their own, so an update of the studio is a small download
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|zustand)[\\/]/, priority: 3 },
      { name: 'motion', test: /node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/, priority: 2 },
      { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, priority: 1 },
    ] } } },
  },
  server: { port: 5173 },
})
