
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/Extractor_concedii/', // <<-- numele repo-ului tău
})
