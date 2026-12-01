<template>
  <div v-if="samples.length" class="sample-details">
    <table :aria-label="`${customer}的样品明细`">
      <thead>
        <tr>
          <th scope="col">样品编号</th>
          <th scope="col">检测元素</th>
          <th scope="col">费用</th>
          <th scope="col">费用状态</th>
        </tr>
      </thead>
      <tbody v-for="[date, dailySamples] in days" :key="date">
        <tr><th scope="rowgroup" colspan="4" class="sample-date">{{ date }}</th></tr>
        <tr v-for="sample in dailySamples" :key="sample.id">
          <th scope="row">{{ sample.sequence }}</th>
          <td>{{ sample.elements || '未填写' }}</td>
          <td class="sample-amount">{{ sample.amount === null ? '未填写' : `¥${sample.amount.toFixed(2)}` }}</td>
          <td>{{ sample.status }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else class="muted sample-empty">该日期范围内暂无检测样品</p>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { CustomerSampleDetail } from '@/types/financeBills'

const props = defineProps<{ customer: string; samples: CustomerSampleDetail[] }>()
const days = computed(() => {
  const groups = new Map<string, CustomerSampleDetail[]>()
  for (const sample of props.samples) {
    const group = groups.get(sample.date)
    if (group) group.push(sample)
    else groups.set(sample.date, [sample])
  }
  return groups
})
</script>

<style scoped>
.sample-details { overflow-x: auto; }
.sample-details table { width: 100%; border-collapse: collapse; font-size: 13px; }
.sample-details :is(th, td) { padding: 6px 8px; border-bottom: 1px solid var(--ui-line-soft); text-align: left; }
.sample-details :is(th, td):not(:nth-child(2)) { white-space: nowrap; }
.sample-details td:nth-child(2) { overflow-wrap: anywhere; }
.sample-date { color: var(--ui-text-muted); background: var(--ui-surface-subtle); }
.sample-amount { font-variant-numeric: tabular-nums; }
.sample-empty { margin: 6px 0; font-size: 13px; }
</style>
