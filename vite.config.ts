import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Manifest } from 'vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'
import { labTotalMonitorDevPlugin } from './shared/labTotalMonitorDevPlugin'
import { VitePWA } from 'vite-plugin-pwa'
import { appShellFiles, pwaOptions } from './src/pwa/options'

let manifestPath: string | undefined

export default defineConfig({
  build: { manifest: true },
  plugins: [
    vue(),
    Components({ dirs: [], dts: false, resolvers: [ElementPlusResolver()] }),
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
