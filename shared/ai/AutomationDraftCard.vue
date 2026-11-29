<template>
  <article class="automation-draft">
    <header><strong>{{ draft.definition.name }}</strong><el-tag>{{ confirmed ? '已启用' : draft.status === 'PENDING' ? '待核对' : '草稿已失效' }}</el-tag></header>
    <dl><dt>数据账号</dt><dd>{{ Object.values(draft.accounts).join('、') }}</dd><dt>执行时间</dt><dd>{{ automationSchedule(draft.definition.schedule) }}</dd><dt>统计期间</dt><dd>{{ automationPeriod(draft.definition.period) }}</dd><dt>报告类型</dt><dd>{{ draft.definition.kind==='report'?'检测样品与收入账单双口径':draft.definition.kind==='sample_revenue'?'检测样品与充值收入':draft.definition.kind==='sample_payment'?'检测样品与费用状态统计':draft.definition.kind==='overdue'?`仅未结款样品，满 ${draft.definition.overdueDays} 天`:'自定义读取统计' }}</dd><dt>接收位置</dt><dd>{{ draft.destinations.map(x=>x.name).join('、') }}</dd><dt>发送条件</dt><dd>{{ draft.definition.sendWhen==='always'?'每次发送（无数据也说明）':'仅有匹配数据时发送' }}</dd><dt>模型</dt><dd>{{ modelName || draft.definition.modelId }}</dd></dl>
    <section v-if="draft.calculationRules?.length" class="calculation-rules">
      <h4>计算口径</h4>
      <section v-for="(rule, index) in draft.calculationRules" :key="index">
        <h5>{{ rule.title }}</h5>
        <ul><li v-for="(line, lineIndex) in rule.lines" :key="lineIndex">{{ line }}</li></ul>
      </section>
    </section>
    <section v-if="draft.preview" class="layout-preview">
      <h4>后台完整报告预览</h4>
      <el-button v-if="draft.status === 'PENDING' && !confirmed" :disabled="disabled || busy" :loading="calculating" @click="calculate">
        {{ calculation ? '重新试算' : '用实际数据试算' }}
      </el-button>
      <p v-if="calculation" class="notice">试算使用当前授权数据和统计期间。</p>
      <ReportView :report="calculation || draft.preview" />
    </section>
    <details v-if="feishuPreview" class="mobile-preview" :open="Boolean(calculation?.feishuPreview)">
      <summary>查看飞书手机版预览</summary>
      <p class="notice">{{ calculation?.feishuPreview ? '此处显示本次试算的实际统计结果。' : '此处使用示例数据。定时推送按同一格式展示实际统计结果。' }}</p>
      <article>
        <h4>{{ feishuPreview.title }}</h4>
        <p>{{ feishuPreview.period }}</p>
        <p v-if="feishuPreview.sourceAccounts?.length">数据来源账号：{{ feishuPreview.sourceAccounts.join('、') }}</p>
        <section v-for="(section, index) in feishuPreview.sections" :key="index">
          <strong>{{ section.title }}</strong>
          <p v-for="(block, blockIndex) in section.blocks" :key="blockIndex">{{ block }}</p>
        </section>
        <p v-for="note in feishuPreview.notes" :key="note">{{ note }}</p>
      </article>
    </details>
    <details><summary>查看菜单、字段与筛选规则</summary><p v-for="r in draft.requirements" :key="r.resource">{{ r.label }}：{{ r.fields.map(f=>fieldName(r.resource,f)).join('、') }}</p><div v-for="(s,i) in draft.definition.steps.filter(step => !step.metrics)" :key="i"><p v-for="(f,j) in s.filters" :key="j">{{ fieldName(s.resource,f.field) }} {{ operators[f.op]||f.op }} {{ f.value }}</p><p v-if="s.groupBy.length">分组：{{ s.groupBy.map(f=>fieldName(s.resource,f)).join('、') }}</p><p v-if="s.sumFields.length">求和：{{ s.sumFields.map(f=>fieldName(s.resource,f)).join('、') }}</p></div></details>
    <p>接下来执行：{{ draft.nextRuns.map(t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})).join('；') }}</p>
    <p v-for="w in draft.warnings" :key="w" class="notice">{{ w }}</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template v-if="!confirmed && draft.status === 'PENDING'"><el-checkbox v-model="reviewed" :disabled="disabled||busy||calculating">我已核对排版、账号、规则、时间及接收位置</el-checkbox><el-button type="primary" :disabled="disabled||!reviewed||calculating" :loading="busy" @click="confirm">确认启用定时任务</el-button></template>
  </article>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import ReportView from './AutomationReport.vue'
import {aiClient} from './client'
import {menuCatalog} from '../../server/src/ai/ai-menu-catalog'
import {automationPeriod,automationSchedule,type AutomationDraft,type AutomationReport,type FeishuAutomationPreview} from './automation-types'
const props=defineProps<{draft:AutomationDraft;apiBase?:string;disabled?:boolean;modelName?:string}>()
const emit=defineEmits<{confirmed:[id:string]}>(),reviewed=ref(false),busy=ref(false),confirmed=ref(props.draft.status==='CONFIRMED'),error=ref('')
const operators:Record<string,string>={eq:'等于',ne:'不等于',gt:'大于',gte:'大于等于',lt:'小于',lte:'小于等于',contains:'包含'}
const fieldName=(r:string,f:string)=>menuCatalog.find(c=>c.key===r)?.fields.find(x=>x.key===f)?.label||f
let mounted = true
onBeforeUnmount(() => { mounted = false })

type TrialReport = AutomationReport & { feishuPreview?: FeishuAutomationPreview }
const calculation = ref<TrialReport>()
const feishuPreview = computed(() => calculation.value?.feishuPreview ?? props.draft.feishuPreview)
const calculating = ref(false)

async function calculate() {
  if (calculating.value || busy.value || props.disabled || props.draft.status !== 'PENDING') return
  calculation.value = undefined
  calculating.value = true
  error.value = ''
  try {
    calculation.value = await aiClient('admin', props.apiBase)<TrialReport>(
      `/admin/ai/automations/drafts/${props.draft.id}/preview`, { method: 'POST' }
    )
  } catch (cause) {
    error.value = (cause as Error).message
  } finally {
    calculating.value = false
  }
}

async function confirm() {
  if (props.disabled || !reviewed.value || busy.value || calculating.value || props.draft.status !== 'PENDING') return
  busy.value = true
  error.value = ''
  const draft = props.draft
  try {
    await ElMessageBox.confirm(
      `「${draft.definition.name}」定于${automationSchedule(draft.definition.schedule)}执行。报告将用飞书手机版排版发送至${draft.destinations.map(target => target.name).join('、')}。确认启用？`,
      '确认启用定时任务',
      { confirmButtonText: '确认启用', cancelButtonText: '继续修改', type: 'warning' }
    )
    if (!mounted || props.disabled || props.draft.id !== draft.id) return
    const task = await aiClient('admin', props.apiBase)<{id:string}>(`/admin/ai/automations/drafts/${draft.id}/confirm`, { method: 'POST' })
    confirmed.value = true
    emit('confirmed', task.id)
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') error.value = (cause as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.automation-draft{padding:18px;border:1px solid var(--ui-border-color,#dce4e9);border-radius:12px;background:var(--ui-bg-card,#fff);font-size:13px;line-height:1.65}.automation-draft header{display:flex;justify-content:space-between;gap:12px}.automation-draft dl{display:grid;grid-template-columns:76px 1fr;gap:8px}.automation-draft dt,.notice{color:#6d7d87}.automation-draft dd{margin:0;overflow-wrap:anywhere}.automation-draft details{border-top:1px solid #edf0f3;padding-top:10px}.layout-preview{border:1px solid #e5eaed;border-radius:8px;padding:12px;margin:14px 0}.layout-preview>h4{margin:0;color:#526875}.calculation-rules h4,.calculation-rules h5{margin:8px 0 2px}.calculation-rules ul{margin:4px 0 12px;padding-left:1.5em}.mobile-preview article{max-width:360px;padding:12px;margin:8px 0;border:1px solid #e5eaed;border-radius:8px}.mobile-preview section{border-top:1px solid #e5eaed;padding-top:8px}.mobile-preview p{white-space:pre-line;overflow-wrap:anywhere}.automation-draft summary{cursor:pointer}.automation-draft .el-checkbox{white-space:normal;height:auto;margin:12px 0;display:flex}.automation-draft :deep(.el-checkbox__label){white-space:normal}
</style>
