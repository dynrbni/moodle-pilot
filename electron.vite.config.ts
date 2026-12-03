import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig(({ command }) => ({
  main: {},
  preload: {},
  renderer: {
    build: { minify: true },
    plugins: [
      {
        name: 'renderer-content-security-policy',
        transformIndexHtml: {
          order: 'pre',
          handler(html) {
            const development = command === 'serve'
            const policy = [
              "default-src 'none'",
              development ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
              'media-src blob:',
              "worker-src 'self' blob:",
              "font-src 'self'",
              development ? "connect-src 'self' ws:" : "connect-src 'none'",
              "base-uri 'none'",
              "form-action 'none'",
            ]
            return html.replace('%CONTENT_SECURITY_POLICY%', policy.join('; '))
          },
        },
      },
      react(),
      tailwind(),
    ],
  },
}))
