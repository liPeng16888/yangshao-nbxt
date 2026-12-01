import { mockSearchCustomers } from '@/mocks/db'
import { useAuthStore } from '@/stores/auth'
import request, { useMocks } from '@/utils/request'
import type { Customer } from '@/types/customer'

export const expressCarriers = {
  shunfeng: '顺丰速运', zhongtong: '中通快递', yuantong: '圆通速递', shentong: '申通快递',
  yunda: '韵达快递', jtexpress: '极兔速递', jd: '京东物流', ems: 'EMS',
  youzhengguonei: '邮政快递包裹', debangkuaidi: '德邦快递', other: '其他快递'
} as const
export type ExpressCarrier = keyof typeof expressCarriers
export type ExpressSampleStatus = 'all' | 'pending' | 'received'

export interface ExpressSampleInput {
  carrier: ExpressCarrier
  trackingNumber: string
  senderName: string
  senderPhone: string
  samples: string[]
  note: string
}

export interface ExpressSample extends ExpressSampleInput {
  id: string
  createdAt: string
  updatedAt: string
  receivedAt: string | null
  receivedByName: string | null
}

export function trackingUrl(carrier: ExpressCarrier, trackingNumber: string) {
  if (!/^[A-Z0-9-]{5,50}$/i.test(trackingNumber)) return undefined
  if (carrier === 'other' || !Object.prototype.hasOwnProperty.call(expressCarriers, carrier)) return 'https://www.kuaidi100.com/'
  const url = new URL('https://www.kuaidi100.com/chaxun')
  url.searchParams.set('com', carrier)
  url.searchParams.set('nu', trackingNumber)
  return url.href
}

function mockKey() {
  const user = useAuthStore().user
  if (!user) throw new Error('请先登录')
  return `ys_mock_express_samples_${user.dataOwnerId || user.id}`
}

function mockRows(): ExpressSample[] {
  return JSON.parse(localStorage.getItem(mockKey()) || '[]')
}

export async function listExpressSamples(keyword: string, status: ExpressSampleStatus, page: number, signal?: AbortSignal): Promise<{ rows: ExpressSample[]; total: number }> {
  if (!useMocks) return request.get('/express-samples', { params: { keyword, status, page }, signal })
  const term = keyword.trim().toLowerCase()
  const rows = mockRows().filter((row) =>
    (status === 'all' || Boolean(row.receivedAt) === (status === 'received')) &&
    [row.trackingNumber, row.senderName, row.senderPhone].some((value) => value.toLowerCase().includes(term))
  )
  return { rows: rows.slice((page - 1) * 25, page * 25), total: rows.length }
}

export async function searchExpressSenders(keyword: string): Promise<Pick<Customer, 'id' | 'name' | 'phone'>[]> {
  if (keyword.trim().length < 2) return []
  if (useMocks) return mockSearchCustomers(keyword.slice(0, 120))
  return request.get('/express-samples/customers', { params: { keyword } })
}

export async function saveExpressSample(input: ExpressSampleInput, previous?: ExpressSample): Promise<ExpressSample> {
  if (!useMocks) {
    return previous
      ? request.patch(`/express-samples/${encodeURIComponent(previous.id)}`, { ...input, baseUpdatedAt: previous.updatedAt })
      : request.post('/express-samples', input)
  }
  const rows = mockRows()
  const current = previous && rows.find((row) => row.id === previous.id)
  if (previous && (!current || current.receivedAt || current.updatedAt !== previous.updatedAt)) {
    throw new Error('登记状态已变化，请刷新后重试')
  }
  if (rows.some((row) => row.id !== previous?.id && row.carrier === input.carrier && row.trackingNumber === input.trackingNumber)) {
    throw new Error('这家快递公司的运单号已登记')
  }
  const now = new Date().toISOString()
  const row = { id: crypto.randomUUID(), createdAt: now, receivedAt: null, receivedByName: null, ...current, ...input, updatedAt: now }
  if (current) rows[rows.indexOf(current)] = row
  else rows.unshift(row)
  localStorage.setItem(mockKey(), JSON.stringify(rows))
  return row
}

export async function receiveExpressSample(previous: ExpressSample): Promise<ExpressSample> {
  if (!useMocks) return request.post(`/express-samples/${encodeURIComponent(previous.id)}/receive`, { baseUpdatedAt: previous.updatedAt })
  const rows = mockRows()
  const row = rows.find((item) => item.id === previous.id)
  if (row?.receivedAt) return row
  if (!row || row.updatedAt !== previous.updatedAt) throw new Error('登记状态已变化，请刷新后重试')
  const now = new Date().toISOString()
  const user = useAuthStore().user
  Object.assign(row, { receivedAt: now, updatedAt: now, receivedByName: user?.username || user?.account })
  localStorage.setItem(mockKey(), JSON.stringify(rows))
  return row
}
