<template>
  <div class="page-stack" :class="{ 'mobile-page': isMobileLayout }">
    <section class="panel">
      <div class="panel__header"><h2>客户样品统计</h2></div>
      <div class="panel__body">
        <form class="stats-filters" @submit.prevent="loadReport">
          <label>
            <span>开始日期</span>
            <input v-model="startDate" type="date" :max="endDate || undefined" required />
          </label>
          <label>
            <span>结束日期</span>
            <input v-model="endDate" type="date" :min="startDate || undefined" required />
          </label>
          <label class="stats-customer-filter">
            <span>付款客户</span>
            <el-select
              v-model="selectedCustomers"
              aria-label="付款客户"
              placeholder="全部客户，可搜索多选"
              multiple
              filterable
              clearable
              collapse-tags
              collapse-tags-tooltip
              :max-collapse-tags="2"
            >
              <el-option v-for="customer in customers" :key="customer" :label="customer" :value="customer" />
            </el-select>
          </label>
          <el-button class="stats-query" type="primary" native-type="submit" :disabled="!validRange" :loading="loading">查询</el-button>
        </form>
        <p class="stats-note muted">按样品表的业务日期统计，包含起止日期。有检测数据的主样每个计一次。</p>
        <el-alert v-if="error" title="样品统计加载失败，请重新查询。" type="error" :closable="false" show-icon />
      </div>
    </section>

    <section v-if="report" class="panel" :aria-busy="loading">
      <div class="panel__header stats-results-header">
        <h2>统计结果</h2>
        <span class="muted">{{ appliedRange }}</span>
      </div>
      <div class="panel__body">
        <dl class="stats-summary">
          <div class="stats-summary-total"><dt>样品总数</dt><dd>{{ totals.total }}</dd></div>
          <div v-for="status in statuses" :key="status"><dt>{{ status }}</dt><dd>{{ totals.counts[status] }}</dd></div>
        </dl>
        <div v-if="visibleRows.length && isMobileLayout" class="stats-customer-cards">
          <article v-for="row in visibleRows" :key="row.customer" class="stats-customer-card">
            <header><h3>{{ row.customer }}</h3><strong>{{ row.total }} 个样品</strong></header>
            <dl>
              <div v-for="status in statuses" :key="status"><dt>{{ status }}</dt><dd>{{ row.counts[status] }}</dd></div>
            </dl>
            <button class="stats-details-toggle" type="button" :aria-expanded="expandedCustomers.has(row.customer)" @click="toggleDetails(row.customer)">
              {{ expandedCustomers.has(row.customer) ? '收起样品明细' : '展开样品明细' }}
            </button>
            <CustomerSampleDetails v-if="expandedCustomers.has(row.customer)" :customer="row.customer" :samples="row.samples ?? []" />
          </article>
        </div>
        <div v-else-if="visibleRows.length" class="stats-table-wrap">
          <table class="stats-table" aria-label="客户样品数量及付款状态">
            <thead>
              <tr>
                <th scope="col">付款客户</th>
                <th scope="col">样品总数</th>
                <th v-for="status in statuses" :key="status" scope="col">{{ status }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="row in visibleRows" :key="row.customer">
                <tr>
                  <th scope="row">
                    <span class="stats-customer-name">{{ row.customer }}</span>
                    <button class="stats-details-toggle" type="button" :aria-expanded="expandedCustomers.has(row.customer)" @click="toggleDetails(row.customer)">
                      {{ expandedCustomers.has(row.customer) ? '收起样品明细' : '展开样品明细' }}
                    </button>
                  </th>
                  <td><strong>{{ row.total }}</strong></td>
                  <td v-for="status in statuses" :key="status">{{ row.counts[status] }}</td>
                </tr>
                <tr v-if="expandedCustomers.has(row.customer)">
                  <td :colspan="2 + statuses.length">
                    <CustomerSampleDetails :customer="row.customer" :samples="row.samples ?? []" />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <el-empty v-else description="该日期范围内暂无客户检测样品" :image-size="72" />
      </div>
    </section>
    <p v-else-if="loading" class="muted" role="status">正在查询样品统计…</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getCustomerSampleStats } from '@/api/financeBills'
import CustomerSampleDetails from '@/components/finance/CustomerSampleDetails.vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import type { CustomerSampleStatsReport } from '@/types/financeBills'
import { businessDateInBeijing } from '@/utils/date'
import { emptyCustomerSampleStats, incomePaymentStatuses as statuses } from '@/utils/financeBills'

const today = businessDateInBeijing()
const { isMobileLayout } = useMobileLayout()
const startDate = ref(`${today.slice(0, 7)}-01`)
const endDate = ref(today)
const selectedCustomers = ref<string[]>([])
const expandedCustomers = ref(new Set<string>())
const report = ref<CustomerSampleStatsReport | null>(null)
const appliedRange = ref('')
const loading = ref(false)
const error = ref(false)
let activeRequest: AbortController | undefined

const validRange = computed(() => Boolean(startDate.value && endDate.value && startDate.value <= endDate.value))
const customers = computed(() => [...new Set([...(report.value?.customerOptions ?? []), ...selectedCustomers.value])])
const visibleRows = computed(() => {
  const rows = report.value?.rows ?? []
  if (!selectedCustomers.value.length) return rows
  const byCustomer = new Map(rows.map((row) => [row.customer, row]))
  return selectedCustomers.value.map((customer) => byCustomer.get(customer) ?? emptyCustomerSampleStats(customer))
})
const totals = computed(() => {
  const sum = emptyCustomerSampleStats('')
  for (const row of visibleRows.value) {
    sum.total += row.total
    for (const status of statuses) sum.counts[status] += row.counts[status]
  }
  return sum
})

function toggleDetails(customer: string) {
  const expanded = expandedCustomers.value
  if (expanded.has(customer)) expanded.delete(customer)
  else expanded.add(customer)
}

async function loadReport() {
  if (!validRange.value || loading.value) return
  const from = startDate.value
  const to = endDate.value
  const request = new AbortController()
  activeRequest = request
  loading.value = true
  error.value = false
  try {
    const result = await getCustomerSampleStats(from, to, request.signal)
    if (request.signal.aborted) return
    report.value = result
    expandedCustomers.value.clear()
    appliedRange.value = `${from} 至 ${to}`
  } catch {
    if (!request.signal.aborted) error.value = true
  } finally {
    activeRequest = undefined
    loading.value = false
  }
}

onMounted(loadReport)
onBeforeUnmount(() => activeRequest?.abort())
</script>

<style scoped>
.stats-filters {
  display: grid;
  grid-template-columns: minmax(130px, 165px) minmax(130px, 165px) minmax(180px, 1fr) auto;
  align-items: end;
  gap: 12px;
}

.stats-filters label {
  display: grid;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
}

.stats-filters input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 0 8px;
  border: 1px solid var(--ui-line);
  border-radius: 4px;
  background: var(--ui-surface, #fff);
  color: var(--ui-text);
  font: inherit;
}

.stats-note { margin: 12px 0 0; font-size: 13px; }
.stats-results-header { flex-wrap: wrap; }
.stats-results-header .muted { font-size: 13px; }

.stats-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
  gap: 8px;
  margin: 0 0 16px;
}

.stats-summary > div {
  padding: 10px 12px;
  border: 1px solid var(--ui-line-soft);
  border-radius: 6px;
  background: var(--ui-surface-subtle);
}

.stats-summary dt { color: var(--ui-text-muted); font-size: 13px; }
.stats-summary dd { margin: 3px 0 0; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.stats-summary-total dd { color: var(--ui-accent); }
.stats-table-wrap { overflow-x: auto; }
.stats-table { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
.stats-table :is(th, td) { padding: 10px 12px; border-bottom: 1px solid var(--ui-line-soft); text-align: right; white-space: nowrap; }
.stats-table thead { background: var(--ui-surface-subtle); }
.stats-table tr > :first-child { min-width: 112px; text-align: left; white-space: normal; overflow-wrap: anywhere; }
.stats-details-toggle {
  display: block;
  margin: 4px 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ui-accent);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.stats-details-toggle:hover { text-decoration: underline; }
.stats-customer-cards { display: grid; gap: 10px; }
.stats-customer-card { padding: 12px; border: 1px solid var(--ui-line); border-radius: 6px; }
.stats-customer-card header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.stats-customer-card h3 { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
.stats-customer-card header strong { flex-shrink: 0; font-size: 13px; }
.stats-customer-card dl { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 0; }
.stats-customer-card dt { color: var(--ui-text-muted); font-size: 12px; }
.stats-customer-card dd { margin: 0; font-weight: 600; }

@media (max-width: 767px) {
  .stats-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stats-customer-filter, .stats-query { grid-column: 1 / -1; }
  .stats-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
