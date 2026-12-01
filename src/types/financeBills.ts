import type { SamplePaymentStatus } from './labSheet'

export type IncomePaymentStatus = SamplePaymentStatus | '未选择'

export interface CustomerSampleDetail {
  id: string
  date: string
  sequence: string
  elements: string
  amount: number | null
  status: IncomePaymentStatus
}

export interface CustomerSampleStats {
  customer: string
  total: number
  counts: Record<IncomePaymentStatus, number>
  samples: CustomerSampleDetail[]
}

export interface CustomerSampleStatsReport {
  customerOptions: string[]
  rows: CustomerSampleStats[]
}

export interface IncomeStatusSummary {
  status: IncomePaymentStatus
  count: number
  amount: number
}

export interface IncomeDailyRow {
  date: string
  sampleCount: number
  totalAmount: number
  statusSummaries: IncomeStatusSummary[]
}

export interface IncomeBillReport {
  month: string
  totalSamples: number
  totalAmount: number
  statusSummaries: IncomeStatusSummary[]
  rows: IncomeDailyRow[]
}

export interface UnsettledSampleRow {
  date: string
  sheetId: string
  blockId: string
  sequence: string
  sampleNumber: string
  customer: string
  amount: number
}

export type MonthlySettlementStatus = '已结款' | '未结款' | '部分结款'

export interface MonthlySettlementElementCount {
  key: string
  label: string
  count: number
}

export interface MonthlySettlementDailyRow {
  id: string
  date: string
  customer: string
  customerDisplay?: string
  sampleCount: number
  amount: number
  elementCounts: MonthlySettlementElementCount[]
}

export interface MonthlySettlementSummaryRow {
  id: string
  month: string
  customer: string
  customerDisplay?: string
  sampleCount: number
  amount: number
  settlementStatus: MonthlySettlementStatus
  paidAmount?: number | null
  remark?: string
  updatedAt?: string
}

export interface MonthlySettlementReport {
  month: string
  totalSamples: number
  totalAmount: number
  dailyRows: MonthlySettlementDailyRow[]
  summaryRows: MonthlySettlementSummaryRow[]
}
