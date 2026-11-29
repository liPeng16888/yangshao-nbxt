<template>
  <div class="page-stack prepaid-page">
    <section class="panel">
      <div class="panel__header">
        <div>
          <h2>预存款充值</h2>
          <p class="muted">充值按金额记入全局共享会员账本，每笔记录永久保留归属与操作人审计信息。</p>
        </div>
      </div>
      <div class="panel__body">
        <el-alert
          v-if="realtime.hasPendingRefresh.value"
          data-testid="recharge-refresh-prompt"
          type="warning"
          :closable="false"
          show-icon
          title="共享余额或明细已变化，已保留尚未提交的内容。"
        >
          <template #default>
            <span>请先提交或重置表单，再刷新最新数据。</span>
            <el-button v-if="!hasUnsavedInput" link type="primary" @click="realtime.retryRefresh">刷新最新数据</el-button>
          </template>
        </el-alert>

        <el-alert
          v-if="mutationError"
          data-testid="recharge-mutation-error"
          type="error"
          :closable="false"
          show-icon
          :title="mutationError"
        />

        <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent>
          <div class="prepaid-form-grid">
            <el-form-item label="会员手机号" prop="phone" required>
              <el-autocomplete
                v-model="form.phone"
                data-testid="recharge-phone"
                inputmode="tel"
                maxlength="20"
                placeholder="输入手机号或选择会员"
                :fetch-suggestions="fetchPhoneSuggestions"
                :debounce="200"
                @input="onRechargePhoneInput"
                @select="selectRechargeMember"
              >
                <template #default="{ item }">{{ item.customerName || '未填写名称' }} · {{ item.phone }}</template>
              </el-autocomplete>
            </el-form-item>
            <el-form-item label="客户名称" prop="customerName" required>
              <el-autocomplete
                v-model="form.customerName"
                data-testid="recharge-customer-name"
                maxlength="100"
                placeholder="输入客户名称或选择会员"
                :fetch-suggestions="fetchNameSuggestions"
                :debounce="200"
                @select="selectRechargeMember"
              >
                <template #default="{ item }">{{ item.customerName || '未填写名称' }} · {{ item.phone }}</template>
              </el-autocomplete>
            </el-form-item>
            <el-form-item label="充值金额" prop="paidAmount" required>
              <el-input v-model="form.paidAmount" data-testid="recharge-paid" inputmode="decimal" placeholder="必填，大于 0">
                <template #prepend>¥</template>
              </el-input>
            </el-form-item>
            <el-form-item label="赠送金额" prop="giftAmount" required>
              <el-input v-model="form.giftAmount" data-testid="recharge-gift" inputmode="decimal" placeholder="必填，可填 0">
                <template #prepend>¥</template>
              </el-input>
            </el-form-item>
            <el-form-item label="充值日期" prop="rechargeDate" required>
              <el-date-picker v-model="form.rechargeDate" type="date" value-format="YYYY-MM-DD" aria-label="充值日期" placeholder="选择充值日期" />
            </el-form-item>
            <el-form-item class="prepaid-form-grid__wide" label="备注" prop="remark">
              <el-input v-model="form.remark" data-testid="recharge-remark" type="textarea" :rows="2" maxlength="500" show-word-limit placeholder="可选，说明本次充值来源" />
            </el-form-item>
          </div>

          <div v-if="isMainAccount" class="opening-balance" data-testid="opening-balance-control">
            <el-checkbox v-model="form.isOpeningBalance" aria-label="录入期初余额">录入期初余额（仅主账号）</el-checkbox>
            <p>期初余额用于新账本上线导入，会作为明确标记的充值批次并进入完整审计。</p>
          </div>

          <div class="recharge-confirmation">
            <strong>充值确认</strong>
            <span>充值金额 ¥{{ prepaidMoney(paidValue) }}</span>
            <span>赠送金额 ¥{{ prepaidMoney(giftValue) }}</span>
            <span>可用合计 ¥{{ prepaidMoney(totalValue) }}</span>
            <span>归属主账号：{{ ownerLabel }}</span>
          </div>

          <div class="form-actions">
            <el-button data-testid="recharge-submit" type="primary" :class="{ 'mobile-touch-target': isMobileLayout }" :loading="saving" @click="submitRecharge">确认充值</el-button>
            <el-button :class="{ 'mobile-touch-target': isMobileLayout }" :disabled="saving" @click="resetForm">重置</el-button>
          </div>
        </el-form>

        <el-result v-if="lastResult" data-testid="recharge-result" icon="success" title="充值已记入不可变账本">
          <template #sub-title>
            <div class="recharge-result-grid">
              <span>充值金额 ¥{{ prepaidMoney(lastResult.paidAmount) }}</span>
              <span>赠送金额 ¥{{ prepaidMoney(lastResult.giftAmount) }}</span>
              <span>可用合计 ¥{{ prepaidMoney(lastResult.totalAmount) }}</span>
              <span>新可用余额 ¥{{ prepaidMoney(lastResult.balance) }}</span>
              <span>归属主账号 {{ lastResult.ownerFrontendUserId }}</span>
              <span>实际操作账号 {{ actorLabel }}</span>
              <span>精确录入时间 {{ prepaidPreciseDateTime(lastResult.createdAt) }}</span>
            </div>
          </template>
        </el-result>
      </div>
    </section>

    <section class="panel">
      <div class="panel__header prepaid-history-header">
        <div>
          <h2>充值与期初明细</h2>
          <p class="muted">记录不可编辑或删除；主账号只能对本账号归属的未冲正充值创建反向冲正。</p>
        </div>
        <div v-if="!isMobileLayout" class="prepaid-filters">
          <label class="filter-field">
            <span>会员手机号筛选</span>
            <el-input v-model="filters.phone" data-testid="recharge-filter-phone" aria-label="会员手机号筛选" clearable placeholder="会员手机号" @keyup.enter="applyFilters" />
          </label>
          <label class="filter-field">
            <span>归属主账号筛选</span>
            <el-input v-model="filters.ownerFrontendUserId" data-testid="recharge-filter-owner" aria-label="归属主账号筛选" clearable placeholder="归属主账号 ID" @keyup.enter="applyFilters" />
          </label>
          <label class="filter-field">
            <span>充值日期范围</span>
            <el-date-picker v-model="filters.dateRange" type="daterange" value-format="YYYY-MM-DD" aria-label="充值日期范围" start-placeholder="开始日期" end-placeholder="结束日期" />
          </label>
          <label class="filter-field">
            <span>记录类型</span>
            <el-select v-model="filters.isOpeningBalance" clearable aria-label="充值记录类型" placeholder="全部记录">
              <el-option label="普通充值" :value="false" />
              <el-option label="期初余额" :value="true" />
            </el-select>
          </label>
          <el-button data-testid="recharge-filter-submit" type="primary" :loading="store.loadingByPage.recharges" @click="applyFilters">查询</el-button>
        </div>
      </div>
      <MobileFilterDrawer
        v-if="isMobileLayout"
        v-model="mobileFilterOpen"
        data-testid="mobile-recharge-filter"
        title="筛选充值明细"
        :summary="rechargeFilterSummary"
        fullscreen
        @apply="applyMobileFilters"
        @reset="resetRechargeFilters"
      >
        <div class="mobile-prepaid-filter-fields">
          <label class="filter-field"><span>会员手机号</span><el-input v-model="filters.phone" data-testid="recharge-filter-phone" inputmode="tel" /></label>
          <label class="filter-field"><span>归属主账号</span><el-input v-model="filters.ownerFrontendUserId" data-testid="recharge-filter-owner" /></label>
          <label class="filter-field"><span>充值日期范围</span><el-date-picker v-model="filters.dateRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" /></label>
          <label class="filter-field"><span>记录类型</span><el-select v-model="filters.isOpeningBalance" clearable><el-option label="普通充值" :value="false" /><el-option label="期初余额" :value="true" /></el-select></label>
        </div>
      </MobileFilterDrawer>
      <el-alert
        v-if="filterError"
        data-testid="recharge-filter-error"
        class="prepaid-error"
        type="error"
        :closable="false"
        show-icon
        :title="filterError"
      />
      <el-alert v-if="store.errorsByPage.recharges" class="prepaid-error" type="error" :closable="false" show-icon :title="store.errorsByPage.recharges">
        <template #default><el-button link type="primary" @click="loadHistory">重试</el-button></template>
      </el-alert>
      <div v-if="isMobileLayout" class="mobile-prepaid-card-list" aria-live="polite">
        <article v-for="row in store.rechargesPage.items" :key="row.id" data-testid="mobile-recharge-card" class="mobile-prepaid-card">
          <header><div><strong>{{ row.phone }}</strong><p>{{ row.customerName || '未填写名称' }}</p></div><el-tag :type="row.isOpeningBalance ? 'warning' : 'success'">{{ row.isOpeningBalance ? '期初余额' : '普通充值' }}</el-tag></header>
          <div class="mobile-prepaid-money-grid"><span>充值本金<strong>¥{{ prepaidMoney(row.paidAmount) }}</strong></span><span>赠送金额<strong>¥{{ prepaidMoney(row.giftAmount) }}</strong></span><span>批次总额<strong>¥{{ prepaidMoney(row.totalAmount) }}</strong></span><span>批次剩余<strong>¥{{ prepaidMoney(row.remainingAmount) }}</strong></span></div>
          <p>充值日期 {{ row.rechargeDate }} · {{ row.reversedAt ? '已冲正' : '有效' }}</p>
          <p>归属 {{ prepaidAccountLabel({ username: row.ownerUsername, account: row.ownerAccount }) }}</p>
          <p>操作 {{ prepaidAccountLabel({ username: row.actorUsername, account: row.actorAccount }) }}</p>
          <p>{{ prepaidPreciseDateTime(row.createdAt) }}<template v-if="row.remark"> · {{ row.remark }}</template></p>
          <el-button v-if="canReverseRecharge(row)" :data-testid="`reverse-recharge-${row.id}`" class="mobile-touch-target" type="warning" plain @click="reverseRecharge(row)">冲正</el-button>
        </article>
        <el-empty v-if="!store.loadingByPage.recharges && !store.rechargesPage.items.length" description="暂无充值记录" />
      </div>
      <el-table v-else :data="store.rechargesPage.items" border v-loading="store.loadingByPage.recharges" empty-text="暂无充值记录">
        <el-table-column prop="phone" label="会员手机号" width="140" />
        <el-table-column label="客户名称" min-width="135" show-overflow-tooltip>
          <template #default="{ row }">{{ row.customerName || '—' }}</template>
        </el-table-column>
        <el-table-column label="记录类型" width="110">
          <template #default="{ row }"><el-tag :type="row.isOpeningBalance ? 'warning' : 'success'">{{ row.isOpeningBalance ? '期初余额' : '普通充值' }}</el-tag></template>
        </el-table-column>
        <el-table-column align="right" label="充值本金" width="120"><template #default="{ row }">¥{{ prepaidMoney(row.paidAmount) }}</template></el-table-column>
        <el-table-column align="right" label="赠送金额" width="120"><template #default="{ row }">¥{{ prepaidMoney(row.giftAmount) }}</template></el-table-column>
        <el-table-column label="批次总额" width="120"><template #default="{ row }">¥{{ prepaidMoney(row.totalAmount) }}</template></el-table-column>
        <el-table-column label="批次剩余" width="120"><template #default="{ row }">¥{{ prepaidMoney(row.remainingAmount) }}</template></el-table-column>
        <el-table-column label="归属主账号" min-width="180"><template #default="{ row }">{{ prepaidAccountLabel({ username: row.ownerUsername, account: row.ownerAccount }) }}</template></el-table-column>
        <el-table-column label="实际操作账号" min-width="180"><template #default="{ row }">{{ prepaidAccountLabel({ username: row.actorUsername, account: row.actorAccount }) }}</template></el-table-column>
        <el-table-column prop="rechargeDate" label="充值日期" width="120" />
        <el-table-column label="精确录入时间" width="180"><template #default="{ row }">{{ prepaidPreciseDateTime(row.createdAt) }}</template></el-table-column>
        <el-table-column prop="remark" label="备注" min-width="150" />
        <el-table-column label="状态" width="100"><template #default="{ row }">{{ row.reversedAt ? '已冲正' : '有效' }}</template></el-table-column>
        <el-table-column v-if="isMainAccount" label="不可变更正" width="110" fixed="right">
          <template #default="{ row }">
            <el-button
              v-if="canReverseRecharge(row)"
              :data-testid="`reverse-recharge-${row.id}`"
              link
              type="warning"
              @click="reverseRecharge(row)"
            >冲正</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="prepaid-pagination">
        <el-pagination
          background
          layout="total, prev, pager, next"
          :total="store.rechargesPage.total"
          :page-size="pageSize"
          :current-page="store.rechargesPage.page"
          @current-change="changePage"
        />
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'

import { listPrepaidRechargeMembers } from '@/api/sharedPrepaid'
import MobileFilterDrawer from '@/components/mobile/MobileFilterDrawer.vue'
import { useMobileLayout } from '@/composables/useMobileLayout'
import { useSharedPrepaidRealtimeRegistration } from '@/composables/useSharedPrepaidRealtime'
import { useAuthStore } from '@/stores/auth'
import { sharedPrepaidAuthSessionSignature, useSharedPrepaidStore } from '@/stores/sharedPrepaid'
import type { PrepaidRechargeMemberOption, PrepaidRechargeMutationResult, PrepaidRechargeQuery, PrepaidRechargeRow } from '@/types/sharedPrepaid'
import { todayInBeijing } from '@/utils/date'
import {
  prepaidAccountLabel,
  prepaidErrorMessage,
  prepaidIsConflict,
  prepaidIsValidPhone,
  prepaidIsMessageBoxDismissed,
  prepaidMoney,
  prepaidNormalizePhone,
  prepaidNormalizePhoneSearch,
  prepaidPreciseDateTime
} from '@/utils/sharedPrepaidPresentation'

defineOptions({ name: 'PrepaidRechargePage' })

interface RechargeForm {
  phone: string
  customerName: string
  paidAmount: string
  giftAmount: string
  rechargeDate: string
  remark: string
  isOpeningBalance: boolean
}

const pageSize = 20
const store = useSharedPrepaidStore()
const auth = useAuthStore()
const { isMobileLayout } = useMobileLayout()
const formRef = ref<FormInstance>()
const saving = ref(false)
const mutationError = ref('')
const filterError = ref('')
const lastResult = ref<PrepaidRechargeMutationResult | null>(null)
const mobileFilterOpen = ref(false)
const initialDate = todayInBeijing()
const form = reactive<RechargeForm>({
  phone: String(store.rechargeDraft.phone || ''),
  customerName: store.rechargeDraft.customerName || '',
  paidAmount: String(store.rechargeDraft.paidAmount || ''),
  giftAmount: String(store.rechargeDraft.giftAmount || ''),
  rechargeDate: store.rechargeDraft.rechargeDate || initialDate,
  remark: store.rechargeDraft.remark || '',
  isOpeningBalance: Boolean(store.rechargeDraft.isOpeningBalance)
})
const filters = reactive<{
  phone: string
  ownerFrontendUserId: string
  dateRange: string[]
  isOpeningBalance: boolean | undefined
}>({ phone: '', ownerFrontendUserId: '', dateRange: [], isOpeningBalance: undefined })

const isMainAccount = computed(() => auth.user?.role === 'FRONTEND_USER' || auth.user?.isFrontendMainAccount === true)
const currentOwnerId = computed(() => auth.user?.dataOwnerId || auth.user?.id || '')
const paidValue = computed(() => positiveNumber(form.paidAmount))
const giftValue = computed(() => nonNegativeNumber(form.giftAmount))
const totalValue = computed(() => paidValue.value + giftValue.value)
const ownerLabel = computed(() => isMainAccount.value
  ? prepaidAccountLabel({ username: auth.user?.username, account: auth.user?.account || currentOwnerId.value })
  : `主账号 ID ${currentOwnerId.value}`)
const actorLabel = computed(() => prepaidAccountLabel({ username: auth.user?.username, account: auth.user?.account || auth.user?.id }))
const hasUnsavedInput = computed(() => Boolean(
  form.phone || form.customerName.trim() || form.paidAmount.trim() || form.giftAmount.trim() || form.remark.trim() ||
  form.isOpeningBalance || form.rechargeDate !== initialDate
))
const rechargeFilterSummary = computed(() => {
  const active = [
    filters.phone,
    filters.ownerFrontendUserId,
    filters.dateRange.length ? '日期' : '',
    filters.isOpeningBalance === undefined ? '' : (filters.isOpeningBalance ? '期初余额' : '普通充值')
  ].filter(Boolean)
  return active.length ? `已选 ${active.join('·')}` : '全部充值记录'
})

const rules: FormRules<RechargeForm> = {
  phone: [
    { required: true, message: '请输入会员手机号', trigger: 'change' },
    { validator: (_rule, value, callback) => prepaidIsValidPhone(value) ? callback() : callback(new Error('请输入 11 位中国大陆手机号')), trigger: 'change' }
  ],
  customerName: [
    { required: true, whitespace: true, message: '请输入客户名称', trigger: 'change' },
    { max: 100, message: '客户名称不能超过 100 个字符', trigger: 'change' }
  ],
  paidAmount: [
    { required: true, message: '请输入充值金额', trigger: 'change' },
    { validator: (_rule, value, callback) => validMoney(value, true) ? callback() : callback(new Error('充值金额必须大于 0，最多两位小数')), trigger: 'change' }
  ],
  giftAmount: [
    { required: true, message: '请输入赠送金额，无赠送请填 0', trigger: 'change' },
    { validator: (_rule, value, callback) => validMoney(value, false) ? callback() : callback(new Error('赠送金额不得为负数，最多两位小数')), trigger: 'change' }
  ],
  rechargeDate: [{ required: true, message: '请选择充值日期', trigger: 'change' }],
  remark: [{ max: 500, message: '备注不能超过 500 个字符', trigger: 'change' }]
}

const realtime = useSharedPrepaidRealtimeRegistration('recharges', {
  isDirty: () => hasUnsavedInput.value,
  refresh: () => loadHistory(store.rechargesPage.page)
})

watch(form, () => {
  lastResult.value = null
  if (!isMainAccount.value) form.isOpeningBalance = false
  store.setRechargeDraft({ ...form })
  store.setPageDirty('recharges', hasUnsavedInput.value)
}, { deep: true })

onMounted(() => void loadHistory())

type MemberSearchField = 'phone' | 'customerName'
type MemberSuggestions = (options: Array<PrepaidRechargeMemberOption & { value: string }>) => void
const suggestionRequests = { phone: 0, customerName: 0 }
let selectedMember: PrepaidRechargeMemberOption | null = null

function fetchPhoneSuggestions(query: string, reply: MemberSuggestions) {
  return fetchMemberSuggestions('phone', query, reply)
}

function fetchNameSuggestions(query: string, reply: MemberSuggestions) {
  return fetchMemberSuggestions('customerName', query, reply)
}

async function fetchMemberSuggestions(field: MemberSearchField, query: string, reply: MemberSuggestions) {
  const generation = ++suggestionRequests[field]
  const session = sharedPrepaidAuthSessionSignature(auth.token, auth.user)
  try {
    const value = field === 'phone' ? prepaidNormalizePhoneSearch(query) : query.trim()
    const result = await listPrepaidRechargeMembers({ [field]: value, pageSize })
    if (generation !== suggestionRequests[field] || query !== form[field] ||
      session !== sharedPrepaidAuthSessionSignature(auth.token, auth.user)) return
    reply(result.items.map((row) => ({ ...row, value: row[field] ?? '' })))
  } catch {
    if (generation === suggestionRequests[field]) reply([])
  }
}

function onRechargePhoneInput(value: string) {
  if (!selectedMember || value === selectedMember.phone) return
  if (form.customerName === selectedMember.customerName) form.customerName = ''
  selectedMember = null
}

function selectRechargeMember(member: PrepaidRechargeMemberOption) {
  selectedMember = member
  form.phone = member.phone
  form.customerName = member.customerName ?? ''
}

async function submitRecharge() {
  mutationError.value = ''
  lastResult.value = null
  if (!prepaidIsValidPhone(form.phone)) {
    mutationError.value = '请输入 11 位中国大陆手机号'
    await formRef.value?.validateField('phone').catch(() => undefined)
    return
  }
  if (!form.customerName.trim()) {
    mutationError.value = '请输入客户名称'
    await formRef.value?.validateField('customerName').catch(() => undefined)
    return
  }
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  try {
    const result = await store.createRecharge({
      phone: prepaidNormalizePhone(form.phone),
      customerName: form.customerName.trim(),
      paidAmount: form.paidAmount.trim(),
      giftAmount: form.giftAmount.trim(),
      rechargeDate: form.rechargeDate,
      isOpeningBalance: isMainAccount.value && form.isOpeningBalance,
      remark: form.remark.trim()
    })
    resetForm()
    await nextTick()
    lastResult.value = result
    await loadHistory(1)
    ElMessage.success('充值已记入共享预存款账本')
  } catch (error) {
    mutationError.value = prepaidIsConflict(error)
      ? `${prepaidErrorMessage(error, '共享余额或充值记录已变化')}；已保留了当前输入和本次操作键，请核对后直接重试。`
      : prepaidErrorMessage(error, '充值失败，已保留当前输入')
  } finally {
    saving.value = false
  }
}

function resetForm() {
  lastResult.value = null
  selectedMember = null
  Object.assign(form, {
    phone: '', customerName: '', paidAmount: '', giftAmount: '', rechargeDate: todayInBeijing(), remark: '', isOpeningBalance: false
  })
  mutationError.value = ''
  store.setRechargeDraft({ ...form })
  store.setPageDirty('recharges', false)
  formRef.value?.clearValidate()
}

function rechargeQuery(page = 1): PrepaidRechargeQuery {
  const [startDate, endDate] = filters.dateRange
  const phone = prepaidNormalizePhoneSearch(filters.phone)
  return {
    page,
    pageSize,
    ...(phone ? { phone } : {}),
    ...(filters.ownerFrontendUserId.trim() ? { ownerFrontendUserId: filters.ownerFrontendUserId.trim() } : {}),
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...(filters.isOpeningBalance === undefined ? {} : { isOpeningBalance: filters.isOpeningBalance })
  }
}

async function loadHistory(page = 1) {
  let query: PrepaidRechargeQuery
  try {
    query = rechargeQuery(page)
    filterError.value = ''
  } catch (error) {
    filterError.value = prepaidErrorMessage(error, '会员手机号格式错误')
    return
  }
  try {
    await store.loadRecharges(query)
  } catch {
    // Store keeps the persistent error for the inline retry state.
  }
}

function applyFilters() {
  return loadHistory(1)
}

async function applyMobileFilters() {
  await applyFilters()
  if (!filterError.value) mobileFilterOpen.value = false
}

function resetRechargeFilters() {
  Object.assign(filters, { phone: '', ownerFrontendUserId: '', dateRange: [], isOpeningBalance: undefined })
  return applyMobileFilters()
}

function changePage(page: number) {
  return loadHistory(page)
}

function canReverseRecharge(row: PrepaidRechargeRow) {
  return isMainAccount.value && row.ownerFrontendUserId === currentOwnerId.value && !row.reversedAt
}

async function reverseRecharge(row: PrepaidRechargeRow) {
  try {
    const { value } = await ElMessageBox.prompt(
      `将创建反向冲正流水，不会修改或删除原充值 ${row.id}。请填写原因。`,
      '确认冲正充值',
      { type: 'warning', inputPattern: /\S+/, inputErrorMessage: '请填写冲正原因', confirmButtonText: '创建冲正', cancelButtonText: '取消' }
    )
    await store.reverseRecharge(row.id, value.trim())
    await loadHistory(store.rechargesPage.page)
    ElMessage.success('充值冲正流水已创建')
  } catch (error) {
    if (!prepaidIsMessageBoxDismissed(error)) {
      mutationError.value = prepaidIsConflict(error)
        ? `${prepaidErrorMessage(error, '充值状态已变化')}，请刷新后核对批次剩余金额。`
        : prepaidErrorMessage(error, '充值冲正失败')
    }
  }
}

function validMoney(value: unknown, positive: boolean) {
  const text = String(value ?? '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return false
  const amount = Number(text)
  return Number.isFinite(amount) && (positive ? amount > 0 : amount >= 0)
}

function positiveNumber(value: unknown) {
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

function nonNegativeNumber(value: unknown) {
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 ? amount : 0
}

</script>

<style scoped>
.prepaid-page :deep(.el-alert) { margin-bottom: 14px; }
.prepaid-form-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0 14px; }
.prepaid-form-grid :deep(.el-autocomplete),
.prepaid-form-grid :deep(.el-date-editor) { width: 100%; }
.prepaid-form-grid__wide { grid-column: 1 / -1; }
.opening-balance { padding: 12px 14px; margin-bottom: 14px; background: var(--ui-warning-soft); border: 1px solid var(--ui-warning-line); border-radius: 8px; }
.opening-balance p { margin: 4px 0 0; color: var(--ui-warning); font-size: 13px; }
.recharge-confirmation { display: flex; flex-wrap: wrap; gap: 8px 18px; padding: 12px 14px; margin-bottom: 14px; background: var(--ui-surface-subtle); border: 1px solid var(--ui-line); border-radius: 8px; font-size: 13px; }
.recharge-confirmation strong { width: 100%; }
.form-actions { display: flex; gap: 10px; }
.recharge-result-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 18px; }
.prepaid-history-header { align-items: flex-start; }
.prepaid-filters { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.filter-field { display: grid; gap: 4px; color: var(--ui-text-secondary); font-size: 12px; }
.prepaid-filters > * { width: 180px; }
.filter-field :deep(.el-input), .filter-field :deep(.el-select) { width: 100%; }
.prepaid-filters :deep(.el-date-editor) { width: 250px; }
.prepaid-error { margin: 14px 16px 0; }
.prepaid-pagination { display: flex; justify-content: flex-end; padding: 14px 16px; }
.mobile-prepaid-filter-fields, .mobile-prepaid-card-list { display: grid; gap: 12px; }
.mobile-prepaid-filter-fields :deep(.el-date-editor), .mobile-prepaid-filter-fields :deep(.el-input), .mobile-prepaid-filter-fields :deep(.el-select) { width: 100%; min-height: 44px; }
.mobile-prepaid-card-list { padding: 12px; }
.mobile-prepaid-card { display: grid; gap: 8px; padding: 14px; border: 1px solid var(--ui-line); border-radius: 12px; background: #fff; }
.mobile-prepaid-card header { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mobile-prepaid-card p { margin: 0; color: var(--ui-text-muted); font-size: 13px; overflow-wrap: anywhere; }
.mobile-prepaid-money-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.mobile-prepaid-money-grid span { display: grid; gap: 3px; padding: 9px; border-radius: 8px; background: var(--ui-surface-subtle); color: var(--ui-text-muted); font-size: 12px; }
.mobile-prepaid-money-grid strong { color: var(--ui-text); font-size: 15px; }
.prepaid-page:has(.mobile-prepaid-card-list) :deep(.el-form-item__content > .el-input), .prepaid-page:has(.mobile-prepaid-card-list) :deep(.el-form-item__content > .el-date-editor) { min-height: 44px; }
@media (max-width: 1100px) { .prepaid-form-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .prepaid-history-header { flex-direction: column; } .prepaid-filters { justify-content: flex-start; width: 100%; } }
@media (max-width: 640px) { .prepaid-form-grid { grid-template-columns: 1fr; } .prepaid-form-grid__wide { grid-column: auto; } .prepaid-filters > *, .prepaid-filters :deep(.el-date-editor) { width: 100%; } }
</style>
