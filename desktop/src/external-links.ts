import type { DesktopTargetConfig } from './config.js'
import { classifyNavigation } from './security-policy.js'

export type ExternalLinkOutcome = 'opened' | 'cancelled' | 'blocked'

export async function confirmAndOpenExternalLink(
  rawUrl: string,
  target: DesktopTargetConfig,
  confirm: (origin: string) => Promise<boolean>,
  openExternal: (url: string) => Promise<void>,
): Promise<ExternalLinkOutcome> {
  if (classifyNavigation(rawUrl, target) !== 'external-https') {
    return 'blocked'
  }

  const url = new URL(rawUrl)
  if (!isExpressQuery(url) && !(await confirm(url.origin))) {
    return 'cancelled'
  }

  await openExternal(url.href)
  return 'opened'
}

function isExpressQuery(url: URL): boolean {
  if (url.origin !== 'https://www.kuaidi100.com' || url.hash) return false
  if (url.pathname === '/' && !url.search) return true
  const keys = [...url.searchParams.keys()]
  return url.pathname === '/chaxun' &&
    keys.length === 2 && keys.includes('com') && keys.includes('nu') &&
    /^[a-z0-9]{2,24}$/.test(url.searchParams.get('com') || '') &&
    /^[A-Z0-9-]{5,50}$/i.test(url.searchParams.get('nu') || '')
}
