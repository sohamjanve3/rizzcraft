import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base keeps asset URLs working when the app is served from a
// GitHub Pages project path such as https://user.github.io/rizzcraft/.
export default defineConfig({
  base: './',
  plugins: [react()],
})
