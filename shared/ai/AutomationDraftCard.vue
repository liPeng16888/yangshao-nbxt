<template>
  <article class="automation-draft">
    <header><strong>{{ draft.definition.name }}</strong><el-tag>{{ confirmed ? '已启用' : '待核对' }}</el-tag></header>
    <dl><dt>数据账号</dt><dd>{{ Object.values(draft.accounts).join('、') }}</dd><dt>执行时间</dt><dd>{{ automationSchedule(draft.definition.schedule) }}</dd><dt>统计期间</dt><dd>{{ automationPeriod(draft.definition.period) }}</dd><dt>报告类型</dt><dd>{{ draft.definition.kind==='report'?'检测样品与收入账单双口径':draft.definition.kind==='overdue'?`仅未结款样品，满 ${draft.definition.overdueDays} 天`:'自定义读取统计' }}</dd><dt>接收位置</dt><dd>{{ draft.destinations.map(x=>x.name).join('、') }}</dd><dt>发送条件</dt><dd>{{ draft.definition.sendWhen==='always'?'每次发送（无数据也说明）':'仅有匹配数据时发送' }}</dd><dt>模型</dt><dd>{{ modelName || draft.definition.modelId }}</dd></dl>
    <details><summary>查看菜单、字段与筛选规则</summary><p v-for="r in draft.requirements" :key="r.resource">{{ r.label }}：{{ r.fields.map(f=>fieldName(r.resource,f)).join('、') }}</p><div v-for="(s,i) in draft.definition.steps" :key="i"><p v-for="(f,j) in s.filters" :key="j">{{ fieldName(s.resource,f.field) }} {{ operators[f.op]||f.op }} {{ f.value }}</p><p v-if="s.groupBy.length">分组：{{ s.groupBy.map(f=>fieldName(s.resource,f)).join('、') }}</p><p v-if="s.sumFields.length">求和：{{ s.sumFields.map(f=>fieldName(s.resource,f)).join('、') }}</p></div><p>说明要求：{{ draft.definition.instructions }}</p></details>
    <p>接下来执行：{{ draft.nextRuns.map(t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})).join('；') }}</p>
    <p v-for="w in draft.warnings" :key="w" class="notice">{{ w }}</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template v-if="!confirmed"><el-checkbox v-model="reviewed" :disabled="disabled||busy">我已核对账号、规则、时间及接收位置</el-checkbox><el-button type="primary" :disabled="disabled||!reviewed" :loading="busy" @click="confirm">确认启用定时任务</el-button></template>
  </article>
</template>
<script setup lang="ts">
import {ref} from 'vue'
import {aiClient} from './client'
import {menuCatalog} from '../../server/src/ai/ai-menu-catalog'
import {automationPeriod,automationSchedule,type AutomationDraft} from './automation-types'
const props=defineProps<{draft:AutomationDraft;apiBase?:string;disabled?:boolean;modelName?:string}>()
const emit=defineEmits<{confirmed:[id:string]}>(),reviewed=ref(false),busy=ref(false),confirmed=ref(props.draft.status==='CONFIRMED'),error=ref('')
const operators:Record<string,string>={eq:'等于',ne:'不等于',gt:'大于',gte:'大于等于',lt:'小于',lte:'小于等于',contains:'包含'}
const fieldName=(r:string,f:string)=>menuCatalog.find(c=>c.key===r)?.fields.find(x=>x.key===f)?.label||f
async function confirm(){if(props.disabled||!reviewed.value||busy.value)return;busy.value=true;error.value='';try{const t=await aiClient('admin',props.apiBase)<{id:string}>(`/admin/ai/automations/drafts/${props.draft.id}/confirm`,{method:'POST'});confirmed.value=true;emit('confirmed',t.id)}catch(e){error.value=(e as Error).message}finally{busy.value=false}}
</script>
<style scoped>
.automation-draft{padding:18px;border:1px solid var(--ui-border-color,#dce4e9);border-radius:12px;background:var(--ui-bg-card,#fff);font-size:13px;line-height:1.65}.automation-draft header{display:flex;justify-content:space-between;gap:12px}.automation-draft dl{display:grid;grid-template-columns:76px 1fr;gap:8px}.automation-draft dt,.notice{color:#6d7d87}.automation-draft dd{margin:0;overflow-wrap:anywhere}.automation-draft details{border-top:1px solid #edf0f3;padding-top:10px}.automation-draft summary{cursor:pointer}.automation-draft .el-checkbox{white-space:normal;height:auto;margin:12px 0;display:flex}.automation-draft :deep(.el-checkbox__label){white-space:normal}
</style>
