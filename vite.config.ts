import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Manifest } from 'vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { labTotalMonitorDevPlugin } from './shared/labTotalMonitorDevPlugin'
import { VitePWA } from 'vite-plugin-pwa'
import { appShellFiles, pwaOptions } from './src/pwa/options'
import { isVersionedAssetPath } from './src/pwa/featureDownloads'

let manifestPath: string | undefined

export default defineConfig({
  build: { manifest: true },
  plugins: [
    vue(),
    Components({ dirs: [], dts: false, resolvers: [ElementPlusResolver()] }),
    {
      name: 'feature-download-list',
      apply: 'build',
      generateBundle: {
        order: 'post',
        handler(_options, bundle) {
          const html = bundle['index.html']
          if (html?.type !== 'asset' || typeof html.source !== 'string') {
            throw new Error('Missing HTML entry for the feature download list')
          }

          const paths = Object.keys(bundle).map((file) => `/${file}`).filter(isVersionedAssetPath)
          const source = JSON.stringify(paths.sort())
          const hash = createHash('sha256').update(source).digest('hex').slice(0, 12)
          const fileName = `assets/feature-assets-${hash}.json`
          this.emitFile({ type: 'asset', fileName, source })
          html.source = html.source.replace('</head>', `  <meta name="ys-feature-assets" content="/${fileName}">\n</head>`)
        }
      }
    },
    {
      name: 'app-shell-manifest',
      configResolved(config) {
        manifestPath = config.command === 'build'
          ? resolve(config.root, config.build.outDir, '.vite/manifest.json')
          : undefined
      }
    },
    VitePWA({
      ...pwaOptions,
      workbox: {
        ...pwaOptions.workbox,
        manifestTransforms: [
          (entries) => {
            if (!manifestPath) return { manifest: entries }
            const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
            const files = appShellFiles(manifest)
            return { manifest: entries.filter((entry) => files.has(entry.url)) }
          }
        ]
      }
    }),
    labTotalMonitorDevPlugin('frontend')
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      }
    }
  }
})
