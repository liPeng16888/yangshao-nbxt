<template>
  <article class="auto-report"><h3>{{ report.title }}</h3><p>{{ report.period }} · {{ date(report.computedAt) }}</p><el-alert v-if="!report.hasData" title="此范围内没有匹配数据" type="info" :closable="false" />
    <section v-for="(s,i) in report.sections" :key="i"><h4>{{ s.title }}</h4><p v-if="s.totals">{{ Object.entries(s.totals).map(([k,v])=>`${k}：${v}`).join('　') }}</p><div class="table-scroll"><table><thead><tr><th v-for="(c,j) in s.columns" :key="j">{{ c }}</th></tr></thead><tbody><tr v-for="(r,k) in s.rows.slice(((pages[i]||1)-1)*50,(pages[i]||1)*50)" :key="k"><td v-for="(v,j) in r" :key="j">{{ v }}</td></tr></tbody></table></div><el-pagination v-if="s.rows.length>50" v-model:current-page="pages[i]" :page-size="50" :total="s.rows.length" layout="prev,pager,next,total" /></section>
    <div v-if="report.summary" class="narrative"><strong>AI 说明（数字以表格为准）</strong><p>{{ report.summary }}</p></div><p v-for="note in report.notes" :key="note" class="note">{{ note }}</p>
  </article>
</template>
<script setup lang="ts">
import {reactive,watch} from 'vue'
import type {AutomationReport} from './automation-types'
const props=defineProps<{report:AutomationReport}>(),pages=reactive<Record<number,number>>({})
watch(()=>props.report,()=>{Object.keys(pages).forEach(k=>delete pages[Number(k)])})
const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})
</script>
<style scoped>
.auto-report{line-height:1.7}.table-scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}td,th{text-align:left;padding:10px;border-bottom:1px solid #e5eaed;white-space:nowrap}th{background:#f3f6f8}.note{font-size:12px;color:#637887}.narrative{padding:12px;background:#f1f5f7;border-radius:8px;white-space:pre-wrap}
</style>
