import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' so the build works under GitHub Pages' /<repo>/ path
export default defineConfig({
  plugins: [react()],
  base: './',
})
