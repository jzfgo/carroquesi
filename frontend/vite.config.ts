import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'
import pkg from './package.json' with { type: 'json' }

const environmentLabel = process.env.VITE_ENVIRONMENT_LABEL

let canonicalUrl: string | undefined

const canonicalLink: Plugin = {
  name: 'canonical-link',
  configResolved: ({ env }) => {
    canonicalUrl = env.VITE_CANONICAL_URL
  },
  transformIndexHtml: () =>
    canonicalUrl
      ? [
          {
            tag: 'link',
            attrs: { rel: 'canonical', href: canonicalUrl },
            injectTo: 'head',
          },
        ]
      : [],
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    canonicalLink,
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      devOptions: {
        enabled: true,
        type: 'module',
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2}'],
        globIgnores: ['**/pdfjs-*.js'],
      },
      manifest: {
        name: environmentLabel
          ? `CarroQueSí (${environmentLabel})`
          : 'CarroQueSí',
        short_name: environmentLabel ? `CQS ${environmentLabel}` : 'Carroquesí',
        description: 'Lista de compra colaborativa',
        lang: 'es',
        theme_color: undefined,
        background_color: '#efeff0',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'monochrome.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'monochrome',
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'pdfjs', test: /node_modules\/pdfjs-dist\// }],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/vitest.setup.ts'],
    globals: true,
    mockReset: true,
    include: ['src/**/*.test.{ts,tsx}'],
    fakeTimers: {
      shouldAdvanceTime: true,
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      exclude: [
        'node_modules/**',
        'dist/**',
        'tests/**',
        '**/*.test.{ts,tsx}',
        '**/*.config.{ts,js}',
        'src/vitest.setup.ts',
        'eslint.config.js',
      ],
    },
  },
})
