<template>
  <article class="auto-report">
    <h3>{{ report.title }}</h3>
    <p>{{ report.period }}<template v-if="report.computedAt"> · {{ date(report.computedAt) }}</template></p>
    <el-alert v-if="!report.hasData" title="此范围内没有匹配数据" type="info" :closable="false" />
    <div v-if="report.summary && report.summaryPosition === 'first'" class="narrative">
      <strong>AI 说明</strong><p>{{ report.summary }}</p>
    </div>
    <section v-for="(section, index) in report.sections" :key="index">
      <h4>{{ section.title }}</h4>
      <p v-if="section.totals && section.totalsPosition !== 'last'">{{ totalsText(section.totals) }}</p>
      <ul v-if="section.presentation === 'list'" class="report-list">
        <li v-for="(row, rowIndex) in pageRows(section.rows, index)" :key="rowIndex">
          <dl>
            <template v-for="(column, columnIndex) in section.columns" :key="columnIndex">
              <dt>{{ column }}</dt><dd>{{ row[columnIndex] }}</dd>
            </template>
          </dl>
        </li>
      </ul>
      <div v-else class="table-scroll">
        <table>
          <thead><tr><th v-for="(column, columnIndex) in section.columns" :key="columnIndex" scope="col">{{ column }}</th></tr></thead>
          <tbody>
            <tr v-for="(row, rowIndex) in pageRows(section.rows, index)" :key="rowIndex">
              <td v-for="(value, columnIndex) in row" :key="columnIndex">{{ value }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <el-pagination v-if="section.rows.length > 50" v-model:current-page="pages[index]" :page-size="50" :total="section.rows.length" layout="prev,pager,next,total" />
      <p v-if="section.totals && section.totalsPosition === 'last'">{{ totalsText(section.totals) }}</p>
    </section>
    <div v-if="report.summary && (!report.summaryPosition || report.summaryPosition === 'last')" class="narrative">
      <strong>AI 说明</strong><p>{{ report.summary }}</p>
    </div>
    <p v-for="note in report.notes" :key="note" class="note">{{ note }}</p>
  </article>
</template>
<script setup lang="ts">
import { reactive, watch } from 'vue'
import type { AutomationReport } from './automation-types'

const props = defineProps<{ report: AutomationReport }>()
const pages = reactive<Record<number, number>>({})
watch(() => props.report, () => Object.keys(pages).forEach(index => delete pages[Number(index)]))
const date = (value: string) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
const totalsText = (totals: Record<string, string | number>) => Object.entries(totals).map(([key, value]) => `${key}：${value}`).join('　')
function pageRows(rows: (string | number)[][], index: number) {
  const offset = ((pages[index] || 1) - 1) * 50
  return rows.slice(offset, offset + 50)
}
</script>
<style scoped>
.auto-report{line-height:1.7}.table-scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:10px;border-bottom:1px solid #e5eaed;white-space:nowrap}th{background:#f3f6f8}.note{font-size:12px;color:#637887}.narrative{padding:12px;background:#f1f5f7;border-radius:8px;white-space:pre-wrap}.narrative p{margin:4px 0 0}.report-list{padding-left:22px}.report-list li{padding:8px 0;border-bottom:1px solid #e5eaed}.report-list dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:4px 12px;margin:0}.report-list dt{font-weight:600}.report-list dd{margin:0;overflow-wrap:anywhere}
</style>
