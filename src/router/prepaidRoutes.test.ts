import { describe, expect, it } from 'vitest'
import PrepaidSettlementsPage from '@/views/dashboard/PrepaidSettlementsPage.vue'
import router, { prepaidRootRedirect } from './index'

describe('shared prepaid routes', () => {
  it.each([
    ['/prepaid/recharges', 'PREPAID_RECHARGE'],
    ['/prepaid/customers', 'PREPAID_CUSTOMERS'],
    ['/prepaid/consumptions', 'PREPAID_CONSUMPTIONS'],
    ['/prepaid/settlements', 'PREPAID_SETTLEMENTS']
  ])('resolves %s with its permission guard', (path, permission) => {
    const resolved = router.resolve(path)

    expect(resolved.matched.at(-1)?.path).toBe(path)
    expect(resolved.meta.frontendPermission).toBe(permission)
  })

  it('defines a group redirect instead of falling through to the catch-all route', () => {
    expect(router.getRoutes().find((route) => route.path === '/prepaid')?.redirect).toBeTypeOf('function')
    expect(prepaidRootRedirect({
      role: 'FRONTEND_SUB_USER',
      isFrontendSubAccount: true,
      permissions: ['PREPAID_CUSTOMERS']
    })).toBe('/prepaid/customers')
  })

  it('lazy-loads the real page for each prepaid leaf', async () => {
    const load = (path: string) => {
      const component = router.resolve(path).matched.at(-1)?.components?.default
      expect(component).toBeTypeOf('function')
      return (component as () => Promise<{ default: { __name?: string } }>)()
    }

    expect((await load('/prepaid/recharges')).default.__name).toBe('PrepaidRechargePage')
    expect((await load('/prepaid/customers')).default.__name).toBe('PrepaidCustomersPage')
    expect((await load('/prepaid/consumptions')).default.__name).toBe('PrepaidConsumptionsPage')
    expect((await load('/prepaid/settlements')).default).toBe(PrepaidSettlementsPage)
  })
})
