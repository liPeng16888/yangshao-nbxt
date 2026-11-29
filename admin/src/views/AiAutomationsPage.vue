<template>
  <div class="automations" v-loading="busy">
    <header class="page-head"><div><h2>AI 自动化</h2><p>核对一次，按时汇总。任务在服务端运行，关闭网页不影响执行。</p></div><div><el-button @click="refresh">刷新</el-button><el-button type="primary" @click="newTask">新建任务</el-button></div></header>
    <el-alert v-if="useAdminMocks" title="本地演示模式：仅预览界面。请连接真实后端后创建任务；此处不会调用模型或推送飞书。" type="warning" :closable="false" />
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
    <el-tabs v-model="tab"><el-tab-pane label="定时任务" name="tasks">
      <div class="overview"><div><strong>{{ tasks.length }}</strong><span>任务</span></div><div><strong>{{ tasks.filter(t=>t.status==='ACTIVE').length }}</strong><span>运行中</span></div><div><strong>{{ tasks.filter(t=>t.status==='BLOCKED').length }}</strong><span>需要处理</span></div><p>默认北京时间 · 只读统计 · 推送正文保留 90 天</p></div>
      <el-empty v-if="!tasks.length" description="还没有定时任务。"><el-button @click="newTask">创建第一个任务</el-button></el-empty>
      <el-table v-else :data="tasks"><el-table-column prop="name" label="任务名称" min-width="180" /><el-table-column label="时间与范围" min-width="240"><template #default="{row}"><div>{{ automationSchedule(row.definition.schedule) }}</div><small>{{ row.definition.ownerIds.length }} 个账号 · {{ automationPeriod(row.definition.period) }}</small></template></el-table-column><el-table-column label="状态" min-width="140"><template #default="{row}"><el-tag :type="row.status==='BLOCKED'?'danger':row.status==='ACTIVE'?'success':'info'">{{ automationStatus(row.status) }}</el-tag><div class="error-text">{{ row.lastError }}</div></template></el-table-column><el-table-column label="下次执行" width="175"><template #default="{row}">{{ row.nextRunAt?date(row.nextRunAt):'—' }}</template></el-table-column><el-table-column label="操作" min-width="280"><template #default="{row}"><el-button link type="primary" @click="edit(row)">{{ row.status==='ACTIVE'?'编辑':'核对启用' }}</el-button><el-button link @click="openRuns(row)">执行记录</el-button><el-button link :disabled="row.status!=='ACTIVE'" @click="pause(row)">暂停</el-button><el-button link type="danger" @click="remove(row)">删除</el-button></template></el-table-column></el-table>
    </el-tab-pane><el-tab-pane v-if="caps.canAdmin" label="接收位置与授权" name="settings">
      <el-alert title="群报告对全体群成员可见。这里的账号和字段限制与创建者权限同时生效。子管理员默认不开放自动化。" type="warning" :closable="false" />
      <h3>子管理员自动化权限</h3><div v-for="u in settings.users.filter(u=>u.role==='SUB_ADMIN')" :key="u.id" class="permission-row"><span>{{ u.username }}（{{ u.account }}）</span><el-switch :model-value="settings.permissions.some(p=>p.userId===u.id&&p.enabled)" :disabled="useAdminMocks" @change="(v:unknown)=>setPermission(u.id,Boolean(v))" /></div><p v-if="!settings.users.some(u=>u.role==='SUB_ADMIN')" class="muted">暂无子管理员。</p>
      <div class="page-head"><h3>允许推送的群</h3><el-button :disabled="useAdminMocks" @click="editDestination()">添加机器人所在群</el-button></div><el-table :data="settings.destinations"><el-table-column prop="name" label="群名称" /><el-table-column label="授权范围"><template #default="{row}">{{ row.ownerIds.length }} 个账号 / {{ row.rules.length }} 个菜单</template></el-table-column><el-table-column label="状态"><template #default="{row}">{{ row.enabled?'可用':'已停用' }}</template></el-table-column><el-table-column label="操作"><template #default="{row}"><el-button link @click="editDestination(row)">编辑授权</el-button></template></el-table-column></el-table>
      <p class="muted">本人私聊需要先在「AI API 配置 → 飞书接入」中完成后台机器人绑定。群名称不唯一时，请核对群 ID。</p>
    </el-tab-pane></el-tabs>

    <el-drawer v-model="editor" :title="taskId ? '修改定时任务' : '新建定时任务'" size="min(780px, 100%)" :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy">
      <el-form label-position="top" class="two-col">
        <el-form-item label="数据账号">
          <el-select v-model="scope.ownerIds" multiple filterable :multiple-limit="20" :disabled="busy" placeholder="选择任务可读取的账号" @change="resetConversation">
            <el-option v-for="account in caps.accounts" :key="account.id" :value="account.id" :label="`${account.username}（${account.account}）`" />
          </el-select>
          <el-button link :disabled="busy" @click="selectAll">选择当前全部账号</el-button>
        </el-form-item>
        <el-form-item label="使用模型">
          <el-select v-model="scope.modelId" :disabled="busy" @change="resetConversation">
            <el-option v-for="model in compatibleModels" :key="model.id" :value="model.id" :label="model.name" />
          </el-select>
        </el-form-item>
      </el-form>

      <el-alert v-if="!compatibleModels.length" title="请先在 AI API 配置中启用支持工具调用的模型。" type="info" :closable="false" />
      <p class="muted" v-if="caps.destinations.length">可在描述中指定接收位置，例如{{ caps.destinations.slice(0, 4).map(target => `「${target.name}」`).join('、') }}。</p>
      <div v-if="messages.length" class="conversation" role="log" aria-label="任务设计对话">
        <article v-for="(message, index) in messages" :key="index" class="chat-line">
          <strong>{{ message.role === 'user' ? '我' : '助手' }}</strong>
          <AiMessage :role="message.role" :content="message.content" />
        </article>
      </div>
      <AutomationDraftCard v-if="draft" :key="draft.id" :draft="draft" :api-base="apiBase"
        :disabled="busy || Boolean(prompt.trim())" :model-name="caps.models.find(model => model.id === draft?.definition.modelId)?.name" @confirmed="confirmed" />
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <section class="natural">
        <label for="automation-requirement">{{ conversationId ? '继续补充或修改' : '描述你的定时任务' }}</label>
        <el-input id="automation-requirement" v-model="prompt" type="textarea" :rows="3" maxlength="6000" :disabled="busy"
          :placeholder="conversationId ? '例如：把摘要放到最前面，欠款明细改成列表。' : '例如：每天上午 9 点汇总昨天的检测情况，用表格展示各账号数据，发给我。'" />
        <div class="actions">
          <el-button type="primary" :disabled="!canAsk" :loading="busy" @click="ask">{{ conversationId ? '发送修改或补充' : '生成排版草稿' }}</el-button>
          <el-button v-if="conversationId" link :disabled="busy" @click="resetConversation">重新描述</el-button>
        </div>
      </section>
    </el-drawer>

    <el-drawer v-model="runsOpen" title="执行记录与推送状态" size="min(1000px, 100%)"><template v-if="selected"><h3>{{ selected.name }}</h3><p>{{ automationSchedule(selected.definition.schedule) }}</p><div class="actions"><el-button @click="openRuns(selected)">刷新记录</el-button><el-button type="primary" :disabled="selected.status!=='ACTIVE'||busy" @click="execute(selected)">立即执行并推送</el-button></div><el-alert v-if="selected.lastError" :title="selected.lastError" type="error" :closable="false" /><el-empty v-if="!runs.length" description="还没有执行记录" /><section v-for="r in runs" :key="r.id" class="run"><div class="page-head"><strong>{{ date(r.scheduledFor) }} · 版本 {{ r.taskVersion }}</strong><el-tag>{{ automationStatus(r.status) }}</el-tag></div><p class="error-text">{{ r.error }}</p><el-button v-if="['READY','SENT','PARTIAL','SKIPPED'].includes(r.status)" link type="primary" @click="viewReport(r.id)">查看完整报告</el-button><el-button v-if="r.status==='MISSED'&&r.taskVersion===selected.version" link type="primary" @click="execute(selected,r.scheduledFor)">按原统计期间补报</el-button><div v-for="d in r.deliveries" :key="d.id" class="delivery"><span>{{ targetName(d.destinationId) }} · {{ automationStatus(d.status) }}<small>{{ d.error }}</small></span><el-button v-if="['FAILED','UNKNOWN'].includes(d.status)" link @click="retry(d)">{{ d.status==='UNKNOWN'?'核实后重试':'重试此推送' }}</el-button></div></section><el-button v-if="runCursor" @click="loadMoreRuns">加载更早执行记录</el-button></template></el-drawer>
    <el-dialog v-model="reportOpen" title="完整报告（受当前权限保护）" width="min(1100px, 96vw)"><ReportView v-if="report" :report="report" /></el-dialog>
    <el-dialog v-model="destinationOpen" title="群推送范围授权" width="min(760px, 96vw)" :close-on-click-modal="false"><el-alert title="请确认群内成员可以获知所选账号和字段。模型无法自行修改此授权。" type="warning" :closable="false" /><el-form label-position="top" class="task-form"><el-form-item label="机器人已加入的群"><el-select v-model="destination.chatId" filterable @change="(v:string)=>destination.name=groups.find(g=>g.id===v)?.name||''"><el-option v-for="g in groups" :key="g.id" :value="g.id" :label="`${g.name}（${g.id}）`" /></el-select></el-form-item><el-form-item label="显示名称"><el-input v-model="destination.name" /></el-form-item><el-form-item label="允许使用此群的子管理员"><el-select v-model="destination.allowedUserIds" multiple><el-option v-for="u in settings.users.filter(u=>u.role==='SUB_ADMIN')" :key="u.id" :value="u.id" :label="`${u.username}（${u.account}）`" /></el-select></el-form-item><el-form-item label="可向群内发送的数据账号"><el-select v-model="destination.ownerIds" multiple :multiple-limit="20"><el-option v-for="a in settings.accounts" :key="a.id" :value="a.id" :label="`${a.username}（${a.account}）`" /></el-select></el-form-item><el-form-item label="可向群内发送的菜单和字段"><div class="field-rules"><details v-for="m in settings.catalog" :key="m.resource"><summary>{{ m.label }}（{{ (destination.rules.find(r=>r.resource===m.resource)?.fields||[]).length }}/{{ m.fields.length }}）</summary><el-button link @click="setRule(m,m.fields.map(f=>f.key))">全选本菜单</el-button><el-button link @click="setRule(m,[])">清空</el-button><el-checkbox-group :model-value="destination.rules.find(r=>r.resource===m.resource)?.fields||[]" @update:model-value="(v:unknown)=>setRule(m,v as string[])"><el-checkbox v-for="f in m.fields" :key="f.key" :value="f.key">{{ f.label }}</el-checkbox></el-checkbox-group></details></div></el-form-item><el-switch v-model="destination.enabled" active-text="允许推送" /><div class="actions"><el-button type="primary" @click="saveDestination">保存群授权</el-button></div></el-form></el-dialog>
  </div>
</template>
<script setup lang="ts">
import {computed,onMounted,reactive,ref} from 'vue'
import {useRoute} from 'vue-router'
import {ElMessage,ElMessageBox} from 'element-plus'
import {currentAdminUser,useAdminMocks} from '../api'
import {aiClient} from '../../../shared/ai/client'
import AiMessage from '../../../shared/ai/AiMessage.vue'
import AutomationDraftCard from '../../../shared/ai/AutomationDraftCard.vue'
import ReportView from '../../../shared/ai/AutomationReport.vue'
import {automationPeriod,automationSchedule,automationStatus,type AutomationDefinition,type AutomationDraft,type AutomationReport} from '../../../shared/ai/automation-types'
import type {AiChatResponse} from '../../../shared/ai/types'
type Account={id:string;account:string;username:string};type Menu={resource:string;label:string;fields:{key:string;label:string}[]}
type Task={id:string;name:string;definition:AutomationDefinition;version:number;status:string;nextRunAt?:string;lastError?:string}
type Destination={id?:string;name:string;chatId:string;enabled:boolean;allowedUserIds:string[];ownerIds:string[];rules:{resource:string;fields:string[]}[]}
type Delivery={id:string;destinationId:string;status:string;error?:string};type Run={id:string;taskVersion:number;scheduledFor:string;status:string;error?:string;deliveries:Delivery[]}
const apiBase=import.meta.env.VITE_ADMIN_API_BASE_URL||'/api',request=aiClient('admin',apiBase),base='/admin/ai/automations',route=useRoute()
const busy=ref(false),error=ref(''),tab=ref('tasks'),editor=ref(false),tasks=ref<Task[]>([]),taskId=ref(''), draft=ref<AutomationDraft>()
const caps=reactive<{accounts:Account[];models:{id:string;name:string;tools:boolean}[];destinations:{id:string;name:string}[];menus:Menu[];canAdmin:boolean}>({accounts:[],models:[],destinations:[],menus:[],canAdmin:currentAdminUser()?.role==='ROOT_ADMIN'})
const settings=reactive<{users:(Account&{role:string})[];permissions:{userId:string;enabled:boolean}[];destinations:Destination[];accounts:Account[];catalog:Menu[]}>({users:[],permissions:[],destinations:[],accounts:[],catalog:[]})
const scope = reactive({ ownerIds: [] as string[], modelId: '' })
const prompt = ref('')
const conversationId = ref('')
const messages = ref<{role:string;content:string}[]>([])
const compatibleModels = computed(() => caps.models.filter(model => model.tools))
const canAsk = computed(() => !useAdminMocks && scope.ownerIds.length > 0 && Boolean(scope.modelId && prompt.value.trim()))
const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),copy=<T,>(v:T):T=>JSON.parse(JSON.stringify(v))
async function action(f:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await f()}catch(e){if(e!=='cancel'&&e!=='close'){error.value=(e as Error).message||'操作失败';ElMessage.error(error.value)}}finally{busy.value=false}}
async function load(){if(useAdminMocks)return;Object.assign(caps,await request(base+'/capabilities'));tasks.value=(await request<{items:Task[]}>(base)).items;if(caps.canAdmin)Object.assign(settings,await request(base+'/settings'))}
const refresh=()=>action(load)
function resetConversation() {
  conversationId.value = ''
  messages.value = []
  draft.value = undefined
  error.value = ''
}
function newTask() {
  taskId.value = ''
  scope.ownerIds = []
  scope.modelId = compatibleModels.value[0]?.id ?? ''
  resetConversation()
  prompt.value = ''
  editor.value = true
}
function selectAll() {
  if (caps.accounts.length > 20) {
    ElMessage.warning('账号超过 20 个，请明确选择本次范围')
    return
  }
  scope.ownerIds = caps.accounts.map(account => account.id)
  resetConversation()
}
function edit(task: Task) {
  newTask()
  taskId.value = task.id
  scope.ownerIds = [...task.definition.ownerIds]
  if (compatibleModels.value.some(model => model.id === task.definition.modelId)) scope.modelId = task.definition.modelId
}
const ask = () => action(async () => {
  if (!canAsk.value) return
  const text = prompt.value.trim()
  const previousId = draft.value?.id
  draft.value = undefined
  const result = await request<AiChatResponse>('/ai/chat', {
    method: 'POST',
    body: {
      modelId: scope.modelId,
      ownerIds: [...scope.ownerIds],
      text,
      automationComposer: taskId.value ? { taskId: taskId.value } : {},
      ...(conversationId.value ? { conversationId: conversationId.value } : {})
    }
  })
  messages.value.push({ role: 'user', content: text }, { role: 'assistant', content: result.answer })
  conversationId.value = result.conversationId
  draft.value = result.automationDrafts?.find(item => item.id !== previousId && item.preview && (item.taskId || '') === taskId.value)
  prompt.value = ''
})
async function confirmed() {
  editor.value = false
  ElMessage.success('任务已启用，将由服务端定时执行')
  await refresh()
}
const pause=(t:Task)=>action(async()=>{await request(`${base}/${t.id}/pause`,{method:'POST'});await load()})
const remove=(t:Task)=>action(async()=>{await ElMessageBox.confirm(`删除「${t.name}」并停止后续执行？审计状态保留。`,'删除任务',{type:'warning'});await request(`${base}/${t.id}`,{method:'DELETE'});await load()})
const selected=ref<Task>(),runsOpen=ref(false),runs=ref<Run[]>([]),runCursor=ref<string|null>(null),reportOpen=ref(false),report=ref<AutomationReport>()
const targetName=(id:string)=>id==='self'?'本人私聊':caps.destinations.find(d=>d.id===id)?.name||'已配置接收位置'
async function loadRuns(id:string,append=false){const page=await request<{items:Run[];nextCursor:string|null}>(`${base}/${id}/runs${append&&runCursor.value?'?before='+encodeURIComponent(runCursor.value):''}`);runs.value=append?[...runs.value,...page.items]:page.items;runCursor.value=page.nextCursor}
const loadMoreRuns=()=>action(()=>loadRuns(selected.value!.id,true))
const openRuns=(t:Task)=>action(async()=>{selected.value=t;await loadRuns(t.id);runsOpen.value=true})
const viewReport=(id:string)=>action(async()=>{report.value=await request<AutomationReport>(`${base}/runs/${id}/report`);reportOpen.value=true})
const execute=(t:Task,scheduledFor?:string)=>action(async()=>{await ElMessageBox.confirm(`将生成报告并发送到：${t.definition.destinationIds.map(targetName).join('、')}。${scheduledFor?'统计期间按原计划时间计算，欠款状态仍以当前状态为准。':''}`,'立即执行并推送',{type:'warning'});await request(`${base}/${t.id}/execute`,{method:'POST',body:{requestId:crypto.randomUUID(),...(scheduledFor?{scheduledFor}:{})}});await loadRuns(t.id);ElMessage.success('已加入服务端执行队列，请稍后刷新记录')})
const retry=(d:Delivery)=>action(async()=>{await ElMessageBox.confirm(d.status==='UNKNOWN'?'请先在飞书核实是否已收到。确认重新发送可能产生重复消息。':'只重试此接收位置，使用已保存报告，不重新调用模型。','重试推送',{type:'warning'});await request(`${base}/deliveries/${d.id}/retry`,{method:'POST',body:{acknowledgeUncertain:d.status==='UNKNOWN'}});await loadRuns(selected.value!.id)})
const setPermission=(id:string,enabled:boolean)=>action(async()=>{await request(`${base}/permissions/${id}`,{method:'PUT',body:{enabled}});await load()})
const destinationOpen=ref(false),groups=ref<{id:string;name:string}[]>([]),destination=reactive<Destination>({name:'',chatId:'',enabled:true,allowedUserIds:[],ownerIds:[],rules:[]})
const editDestination=(d?:Destination)=>action(async()=>{groups.value=await request(base+'/groups');Object.assign(destination,{id:undefined,name:'',chatId:'',enabled:true,allowedUserIds:[],ownerIds:[],rules:[]},d?copy(d):{});destinationOpen.value=true})
function setRule(m:Menu,fields:string[]){destination.rules=destination.rules.filter(r=>r.resource!==m.resource);if(fields.length)destination.rules.push({resource:m.resource,fields})}
const saveDestination=()=>action(async()=>{const {id,name,chatId,enabled,allowedUserIds,ownerIds,rules}=destination;await request(base+'/destinations'+(id?'/'+id:''),{method:id?'PUT':'POST',body:{name,chatId,enabled,allowedUserIds,ownerIds,rules}});destinationOpen.value=false;await load()})
onMounted(async () => {
  await refresh()
  if (typeof route.query.task === 'string') {
    const task = tasks.value.find(item => item.id === route.query.task)
    if (task) await openRuns(task)
  }
  if (typeof route.query.run === 'string') await viewReport(route.query.run)
  if (typeof route.query.draft === 'string') await action(async () => {
    const loaded = await request<AutomationDraft>(base + '/drafts/' + encodeURIComponent(String(route.query.draft)))
    newTask()
    taskId.value = loaded.taskId || ''
    scope.ownerIds = [...loaded.definition.ownerIds]
    scope.modelId = loaded.definition.modelId
    conversationId.value = loaded.conversationId || ''
    draft.value = loaded
  })
})

</script>
<style scoped>
.automations{padding:24px;background:#fff;border-radius:14px;min-height:70vh;color:#293945}.page-head{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}.page-head h2{margin:0;font-size:22px}.page-head p,.muted,small{color:#6e8190;font-size:13px}.automations>.el-alert{margin:16px 0}.overview{display:flex;align-items:center;gap:36px;padding:20px;background:#f2f6f8;border-radius:10px;margin:14px 0}.overview strong{display:block;font-size:26px}.overview span,.overview p{color:#728593;font-size:13px}.overview p{margin-left:auto}.two-col{display:grid;grid-template-columns:1fr 1fr;gap:14px}.task-form{margin-top:20px}.el-select{width:100%}.natural{padding:16px;background:#f5f8fa;border:1px solid #e0e7eb;border-radius:10px;margin-bottom:14px}.natural{margin-top:16px}.natural label{display:block;font-weight:600;margin-bottom:8px}.conversation{margin-bottom:12px}.actions{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}.actions .el-button{margin-left:0}.chat-line{margin-top:16px;border-top:1px solid #e0e7eb;padding-top:12px}.run{padding:18px;border:1px solid #e0e7eb;border-radius:10px;margin-top:16px}.delivery,.permission-row{display:flex;justify-content:space-between;align-items:center;padding:12px 0;gap:12px}.delivery small{display:block}.error-text{font-size:12px;color:#aa493e;overflow-wrap:anywhere}.field-rules{width:100%;max-height:340px;overflow:auto}.field-rules details{padding:8px;border-bottom:1px solid #e0e7eb}.field-rules summary{cursor:pointer}.field-rules :deep(.el-checkbox__label){white-space:normal}.field-rules .el-checkbox{height:auto;min-height:28px}.automation-draft{margin-top:16px}@media(max-width:650px){.automations{padding:14px}.two-col{grid-template-columns:1fr}.overview{gap:20px;flex-wrap:wrap}.overview p{margin:0}.page-head{align-items:flex-start}}
</style>
