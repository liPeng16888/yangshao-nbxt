import type { Manifest } from 'vite'

const manifestIcons = [
  { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
  { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
  { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' as const }
]

export function appShellFiles(manifest: Manifest) {
  const files = new Set(['index.html', 'apple-touch-icon.png'])
  const pending = ['index.html']
  const visited = new Set<string>()

  for (const key of pending) {
    if (visited.has(key)) continue
    visited.add(key)
    const chunk = manifest[key]
    if (!chunk) throw new Error(`Missing app shell chunk in Vite manifest: ${key}`)
    files.add(chunk.file)
    chunk.css?.forEach((file) => files.add(file))
    chunk.assets?.forEach((file) => files.add(file))
    pending.push(...(chunk.imports ?? []))
  }

  return files
}

const networkOnlyBusinessData = ({ url }: { url: URL }) => (
  url.pathname === '/api' ||
  url.pathname.startsWith('/api/') ||
  url.pathname === '/uploads' ||
  url.pathname.startsWith('/uploads/')
)

export const pwaOptions = {
  registerType: 'prompt' as const,
  includeManifestIcons: false,
  manifest: {
    name: '仰韶化验室',
    short_name: '仰韶化验',
    description: '仰韶化验室数据计算系统',
    lang: 'zh-CN',
    display: 'standalone' as const,
    start_url: '/data',
    scope: '/',
    orientation: 'any' as const,
    theme_color: '#10233f',
    background_color: '#eef3f8',
    icons: manifestIcons
  },
  workbox: {
    globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
    cleanupOutdatedCaches: true,
    clientsClaim: true,
    navigateFallback: 'index.html',
    navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/uploads(?:\/|$)/],
    runtimeCaching: [
      {
        urlPattern: networkOnlyBusinessData,
        handler: 'NetworkOnly' as const
      },
      {
        urlPattern: ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) =>
          sameOrigin && /^\/assets\/[^/]+-[\w-]{8}\.(js|css|png|svg|ico|woff2)$/.test(url.pathname),
        handler: 'CacheFirst' as const,
        options: {
          cacheName: 'ys-versioned-assets',
          cacheableResponse: { statuses: [200] },
          expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 }
        }
      }
    ]
  },
  devOptions: {
    enabled: true,
    suppressWarnings: true
  }
}
