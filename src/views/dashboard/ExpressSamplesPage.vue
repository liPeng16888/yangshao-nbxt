<template>
  <div class="page-stack" :class="isMobileLayout ? 'express-mobile' : 'express-desktop'">
    <section class="panel">
      <div class="panel__header express-header">
        <h2>运单记录</h2>
        <el-button type="primary" :icon="Plus" @click="openEditor()">新增登记</el-button>
      </div>
      <div class="panel__body">
        <form class="express-filters" @submit.prevent="applyFilters">
          <el-input v-model="keyword" aria-label="搜索运单号、寄件人或电话" placeholder="搜索运单号、寄件人或电话" clearable @clear="applyFilters" />
          <el-select v-model="status" aria-label="收样状态" @change="applyFilters">
            <el-option label="全部状态" value="all" />
            <el-option label="待收样" value="pending" />
            <el-option label="已收样" value="received" />
          </el-select>
          <el-button native-type="submit" :loading="loading">查询</el-button>
        </form>

        <el-alert v-if="loadError" title="登记列表加载失败，请重新查询。" type="error" :closable="false" />
        <div v-loading="loading" class="express-records">
          <el-empty v-if="!rows.length && !loading && !loadError" description="暂无快递样品登记" :image-size="72" />
          <div v-if="rows.length" class="express-columns" aria-hidden="true">
            <span>运单信息</span><span>寄件人</span><span>样品</span><span>收样状态</span><span>操作</span>
          </div>
          <article v-for="row in rows" :key="row.id" class="express-record">
            <header class="express-waybill">
              <div class="express-number">
                <h3>{{ row.trackingNumber }}</h3>
                <el-button link :icon="CopyDocument" class="express-copy" aria-label="复制单号" title="复制单号" @click="copyNumber(row.trackingNumber)" />
              </div>
              <span class="express-carrier">{{ expressCarriers[row.carrier] }}</span>
              <time class="express-meta" :datetime="row.createdAt">{{ formatDate(row.createdAt) }}</time>
            </header>
            <div class="express-sender">
              <span class="express-field-label">寄件人</span>
              <strong>{{ row.senderName }}</strong>
              <span v-if="row.senderPhone" class="express-meta">{{ row.senderPhone }}</span>
            </div>
            <div class="express-samples">
              <span class="express-field-label">样品</span>
              <span>{{ row.samples.join('、') }}</span>
              <span v-if="row.note" class="express-meta">备注 · {{ row.note }}</span>
            </div>
            <div class="express-state">
              <span class="express-status" :class="{ 'express-status--received': row.receivedAt }">
                {{ row.receivedAt ? '已收样' : '待收样' }}
              </span>
              <template v-if="row.receivedAt">
                <span class="express-meta">{{ row.receivedByName }}</span>
                <time class="express-meta" :datetime="row.receivedAt">{{ formatDate(row.receivedAt) }}</time>
              </template>
            </div>
            <footer class="express-actions">
              <a v-if="trackingUrl(row.carrier, row.trackingNumber)" class="express-track" :href="trackingUrl(row.carrier, row.trackingNumber)" target="_blank" rel="noopener noreferrer" title="在浏览器打开快递100">
                查物流 <el-icon><TopRight /></el-icon>
              </a>
              <el-button v-if="!row.receivedAt" class="express-edit" link @click="openEditor(row)">编辑</el-button>
              <el-button v-if="!row.receivedAt" type="primary" size="small" :disabled="receiving !== null" :loading="receiving === row.id" @click="confirmReceived(row)">确认已收样</el-button>
            </footer>
          </article>
        </div>
        <el-pagination
          v-if="total > 25"
          v-model:current-page="page"
          :page-size="25"
          :total="total"
          :pager-count="5"
          layout="prev, pager, next"
          class="express-pagination"
          @current-change="loadRows"
        />
      </div>
    </section>

    <el-dialog v-model="editorOpen" :title="editing ? '编辑快递登记' : '新增快递登记'" width="min(540px, calc(100% - 24px))" :close-on-click-modal="!saving" :close-on-press-escape="!saving" :show-close="!saving">
      <el-form id="express-sample-form" label-position="top" @submit.prevent="save">
        <div class="express-form-grid">
          <el-form-item label="快递公司" required>
            <el-select v-model="form.carrier" aria-label="快递公司" placeholder="请选择快递公司" filterable>
              <el-option v-for="(label, code) in expressCarriers" :key="code" :label="label" :value="code" />
            </el-select>
          </el-form-item>
          <el-form-item label="运单号" required>
            <el-input v-model="form.trackingNumber" aria-label="运单号" maxlength="50" placeholder="输入运单号" />
          </el-form-item>
        </div>
        <el-form-item label="从客户档案填写寄件人">
          <el-select v-model="senderId" aria-label="搜索客户档案" filterable remote :remote-method="lookupSenders" :loading="lookingUp" placeholder="输入客户名称或电话" @change="fillSender">
            <el-option v-for="customer in senderOptions" :key="customer.id" :value="customer.id" :label="[customer.name, customer.phone].filter(Boolean).join(' · ')" />
          </el-select>
        </el-form-item>
        <div class="express-form-grid">
          <el-form-item label="寄件人" required>
            <el-input v-model="form.senderName" aria-label="寄件人" maxlength="120" />
          </el-form-item>
          <el-form-item label="寄件人电话">
            <el-input v-model="form.senderPhone" aria-label="寄件人电话" type="tel" maxlength="40" />
          </el-form-item>
        </div>
        <el-form-item label="样品信息" required>
          <el-input v-model="form.sampleText" aria-label="样品信息" type="textarea" :rows="3" placeholder="每行登记一个样品，填写名称或标记" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.note" aria-label="备注" type="textarea" :rows="2" maxlength="500" />
        </el-form-item>
        <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" />
      </el-form>
      <template #footer>
        <el-button :disabled="saving" @click="editorOpen = false">取消</el-button>
        <el-button type="primary" native-type="submit" form="express-sample-form" :loading="saving">保存登记</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { CopyDocument, Plus, TopRight } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  expressCarriers, listExpressSamples, receiveExpressSample, saveExpressSample, searchExpressSenders, trackingUrl,
  type ExpressCarrier, type ExpressSample, type ExpressSampleStatus
} from '@/api/expressSamples'
import { writeTextToClipboard } from '@/utils/clipboard'
import { useMobileLayout } from '@/composables/useMobileLayout'

const { isMobileLayout } = useMobileLayout()
const keyword = ref('')
const appliedKeyword = ref('')
const status = ref<ExpressSampleStatus>('all')
const page = ref(1)
const rows = ref<ExpressSample[]>([])
const total = ref(0)
const loading = ref(false)
const loadError = ref(false)
let listRequest: AbortController | undefined
const editing = ref<ExpressSample>()
const editorOpen = ref(false)
const saving = ref(false)
const saveError = ref('')
const receiving = ref<string | null>(null)
const form = reactive({
  carrier: '' as ExpressCarrier | '', trackingNumber: '', senderName: '', senderPhone: '', sampleText: '', note: ''
})
const senderId = ref('')
const senderOptions = ref<Awaited<ReturnType<typeof searchExpressSenders>>>([])
const lookingUp = ref(false)
let senderQuery = 0
const formatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
})
const formatDate = (value: string) => formatter.format(new Date(value))

async function loadRows() {
  listRequest?.abort()
  const request = new AbortController()
  listRequest = request
  loading.value = true
  loadError.value = false
  try {
    const result = await listExpressSamples(appliedKeyword.value, status.value, page.value, request.signal)
    if (request.signal.aborted) return
    total.value = result.total
    const lastPage = Math.max(1, Math.ceil(result.total / 25))
    if (page.value > lastPage) {
      page.value = lastPage
      await loadRows()
    } else {
      rows.value = result.rows
    }
  } catch {
    if (!request.signal.aborted) loadError.value = true
  } finally {
    if (listRequest === request) loading.value = false
  }
}

function applyFilters() {
  appliedKeyword.value = keyword.value
  page.value = 1
  void loadRows()
}

function openEditor(row?: ExpressSample) {
  editing.value = row
  Object.assign(form, {
    carrier: row?.carrier ?? '', trackingNumber: row?.trackingNumber ?? '',
    senderName: row?.senderName ?? '', senderPhone: row?.senderPhone ?? '',
    sampleText: row?.samples.join('\n') ?? '', note: row?.note ?? ''
  })
  senderQuery += 1
  senderId.value = ''
  senderOptions.value = []
  lookingUp.value = false
  saveError.value = ''
  editorOpen.value = true
}

async function lookupSenders(keyword: string) {
  const generation = ++senderQuery
  lookingUp.value = true
  try {
    const matches = await searchExpressSenders(keyword)
    if (generation === senderQuery) senderOptions.value = matches
  } catch {
    if (generation === senderQuery) senderOptions.value = []
  } finally {
    if (generation === senderQuery) lookingUp.value = false
  }
}

function fillSender(id: string) {
  const customer = senderOptions.value.find((item) => item.id === id)
  if (!customer) return
  form.senderName = customer.name
  form.senderPhone = customer.phone || ''
}

function failureMessage(error: unknown, fallback: string) {
  // Network request errors already display a toast via the shared interceptor.
  return error instanceof Error && !('response' in error) ? error.message : fallback
}

async function save() {
  if (saving.value) return
  const { carrier } = form
  const trackingNumber = form.trackingNumber.trim().toUpperCase()
  const senderName = form.senderName.trim()
  const samples = form.sampleText.split(/\r?\n/).map((text) => text.trim()).filter(Boolean)
  if (!carrier || !trackingUrl(carrier, trackingNumber) || !senderName || !samples.length) {
    saveError.value = '请选择快递公司，填写有效运单号、寄件人及至少一个样品。'
    return
  }
  if (samples.length > 50 || samples.some((text) => text.length > 120)) {
    saveError.value = '每单最多登记 50 个样品，每行样品信息最多 120 字。'
    return
  }
  saving.value = true
  saveError.value = ''
  try {
    await saveExpressSample({ carrier, trackingNumber, senderName, senderPhone: form.senderPhone.trim(), samples, note: form.note.trim() }, editing.value)
    editorOpen.value = false
    ElMessage.success('登记已保存')
    if (!editing.value) {
      keyword.value = ''
      appliedKeyword.value = ''
      status.value = 'all'
      page.value = 1
    }
    await loadRows()
  } catch (error) {
    saveError.value = failureMessage(error, '登记保存失败，请检查输入或当前收样状态。')
  } finally {
    saving.value = false
  }
}

async function confirmReceived(row: ExpressSample) {
  if (receiving.value) return
  receiving.value = row.id
  try {
    await ElMessageBox.confirm(`确认实验室已经收到运单 ${row.trackingNumber} 的样品？`, '确认已收样', {
      confirmButtonText: '确认收到', cancelButtonText: '取消', type: 'warning'
    })
    await receiveExpressSample(row)
    ElMessage.success('已确认收样')
    await loadRows()
  } catch (error) {
    if (error instanceof Error && !('response' in error)) ElMessage.error(error.message)
  } finally {
    receiving.value = null
  }
}

async function copyNumber(number: string) {
  try {
    await writeTextToClipboard(number)
    ElMessage.success('运单号已复制')
  } catch {
    ElMessage.error('复制失败，请手动复制运单号')
  }
}

onMounted(loadRows)
onBeforeUnmount(() => listRequest?.abort())
</script>

<style scoped>
.express-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.express-filters { display: grid; grid-template-columns: minmax(0, 340px) 132px auto; justify-content: start; gap: 8px; margin-bottom: 16px; }
.express-filters :deep(.el-select) { width: 100%; }
.express-records {
  --record-columns: minmax(156px, 1.25fr) minmax(105px, .8fr) minmax(120px, 1.2fr) minmax(112px, .75fr) auto;
  container-type: inline-size;
  min-height: 48px;
  margin-top: 10px;
  border: 1px solid var(--ui-line);
  border-radius: 8px;
  overflow: clip;
}
.express-columns, .express-record {
  display: grid;
  grid-template-columns: var(--record-columns);
  align-items: center;
  gap: 16px;
  padding-inline: 16px;
}
.express-columns {
  min-height: 40px;
  background: var(--ui-surface-subtle);
  color: var(--ui-text-secondary);
  font-size: 13px;
  font-weight: 600;
}
.express-columns > :last-child { min-width: 200px; }
.express-record { min-height: 76px; padding-block: 12px; border-top: 1px solid var(--ui-line-soft); }
.express-record:hover { background: var(--ui-surface-subtle); }
.express-waybill, .express-sender, .express-samples, .express-state {
  display: grid;
  justify-items: start;
  gap: 3px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.express-number { display: flex; align-items: center; gap: 6px; min-width: 0; }
.express-number h3 { margin: 0; font-size: 15px; font-variant-numeric: tabular-nums; }
.express-copy { flex-shrink: 0; min-width: 24px; min-height: 24px; color: var(--ui-text-muted); }
.express-carrier, .express-field-label { color: var(--ui-text-secondary); font-size: 13px; }
.express-meta { font-size: 12px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
.express-field-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.express-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 4px;
  background: #fff4e1;
  color: #805314;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
}
.express-status::before { width: 5px; height: 5px; border-radius: 50%; background: currentColor; content: ''; }
.express-status--received { background: #e9f5ee; color: #286144; }
.express-actions { display: flex; align-items: center; gap: 10px; min-width: 200px; white-space: nowrap; }
.express-actions :deep(.el-button) { margin-left: 0; }
.express-edit { color: var(--ui-text-secondary); }
.express-track { display: inline-flex; align-items: center; gap: 3px; font-size: 13px; font-weight: 600; color: var(--el-color-primary); }
.express-track:hover { text-decoration: underline; }
.express-pagination { margin-top: 12px; justify-content: end; }
.express-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.express-mobile .express-filters { grid-template-columns: minmax(0, 1fr) auto; justify-content: stretch; }
.express-mobile .express-filters > :first-child { grid-column: 1 / -1; }
@container (max-width: 800px) {
  .express-columns { display: none; }
  .express-record {
    grid-template-columns: minmax(0, 1fr) minmax(100px, .7fr);
    grid-template-areas: 'waybill state' 'sender samples' 'actions actions';
    align-items: start;
    gap: 12px;
    padding: 12px;
  }
  .express-record:first-of-type { border-top: 0; }
  .express-waybill { grid-area: waybill; }
  .express-sender { grid-area: sender; }
  .express-samples { grid-area: samples; }
  .express-state { grid-area: state; justify-self: end; justify-items: end; text-align: right; }
  .express-field-label { position: static; width: auto; height: auto; clip-path: none; }
  .express-actions {
    grid-area: actions;
    justify-content: flex-end;
    flex-wrap: wrap;
    min-width: 0;
    padding-top: 9px;
    border-top: 1px solid var(--ui-line-soft);
  }
  .express-actions > :nth-child(2):not(:last-child) { margin-left: auto; }
  .express-track, .express-edit { min-height: 32px; }
}
</style>
