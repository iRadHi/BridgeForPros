import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Unique per build. Baked into the app and written to version.json, so an open app can tell a newer version was deployed.
const buildId = String(Date.now())

// base './' so the build works under GitHub Pages' /<repo>/ path
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'version-file',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId }) })
      },
    },
  ],
  base: './',
  define: { __BUILD_ID__: JSON.stringify(buildId) },
})
