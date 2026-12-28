import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './', // funciona na raiz de um domínio ou em uma subpasta (GitHub Pages)
  build: {
    rolldownOptions: {
      output: {
        // tudo que só a importação usa vai para uma pasta própria
        chunkFileNames: (c) => (c.moduleIds.some((m) => /pdfjs-dist|tesseract|read-excel-file/.test(m)) ? 'leitor/[name]-[hash].js' : 'assets/[name]-[hash].js'),
        assetFileNames: (a) => (a.names[0] === 'por.traineddata.gz' ? 'leitor/por.traineddata.gz' : /worker|tesseract|traineddata/.test(a.names[0] ?? '') ? 'leitor/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Nossos Gastos',
        short_name: 'Nossos Gastos',
        description: 'Gastos, entradas, dívidas e listas da casa, sincronizados em tempo real.',
        lang: 'pt-BR',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#000000',
        theme_color: '#000000',
        categories: ['finance'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // leitores de fatura são grandes: baixados só por quem importa, e guardados depois
        globIgnores: ['leitor/**'],
        runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.includes('/leitor/'), handler: 'CacheFirst', options: { cacheName: 'leitor', expiration: { maxEntries: 12 } } }],
        ignoreURLParametersMatching: [/^convite$/],
      },
    }),
  ],
})
