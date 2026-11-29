<template>
  <el-dialog
    :model-value="visible"
    title="选择预存款会员"
    width="min(520px, calc(100vw - 24px))"
    :close-on-click-modal="false"
    @close="emit('close')"
  >
    <el-form label-position="top" @submit.prevent>
      <el-form-item label="搜索会员手机号">
        <el-input
          v-model="phone"
          data-testid="prepaid-member-phone"
          inputmode="numeric"
          placeholder="输入手机号任意一段数字"
          clearable
        />
      </el-form-item>

      <el-alert v-if="listError" :title="listError" type="error" :closable="false" show-icon />
      <p v-else-if="listLoading" class="member-list-status" role="status">正在加载会员…</p>
      <p v-else-if="!members.length" class="member-list-status" role="status">
        {{ searchPhone ? '没有匹配的会员' : '暂无预存款会员' }}
      </p>
      <ul v-else class="member-list" aria-label="预存款会员">
        <li v-for="member in members" :key="member.id">
          <button
            type="button"
            class="member-option"
            data-testid="prepaid-member-option"
            :aria-pressed="selectedMember?.id === member.id"
            @click="lookupExactPhone(member.phone)"
          >
            {{ member.phone }}
            <span v-if="selectedMember?.id === member.id">已选</span>
          </button>
        </li>
      </ul>
      <el-pagination
        v-if="totalMembers > pageSize"
        v-model:current-page="page"
        class="member-pagination"
        :page-size="pageSize"
        :total="totalMembers"
        :disabled="listLoading"
        layout="total, prev, pager, next"
        :pager-count="5"
        small
      />

      <el-alert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon />
      <p v-else-if="searching && !selectedMember" class="member-list-status" role="status">正在查询余额…</p>

      <template v-if="selectedMember">
        <div class="member-summary">
          <div>
            <span>会员手机号</span>
            <strong>{{ selectedMember.phone }}</strong>
          </div>
          <div>
            <span>客户名称</span>
            <strong>{{ selectedMember.customerName || '未填写名称' }}</strong>
          </div>
          <div>
            <span>当前余额</span>
            <strong>{{ formatMoney(selectedMember.currentBalance) }}</strong>
          </div>
          <div v-if="availableBalanceInCents !== balanceInCents">
            <span>可用余额</span>
            <strong>{{ formatMoney(availableBalanceInCents / 100) }}</strong>
          </div>
          <el-button
            data-testid="prepaid-member-refresh"
            link
            type="primary"
            :loading="searching"
            @click="lookupExactPhone(selectedMember.phone)"
          >刷新余额</el-button>
        </div>

        <el-form-item label="扣除金额" required>
          <el-input-number
            v-model="amount"
            data-testid="prepaid-deduction-amount"
            :precision="2"
            :step="0.01"
            :min="0.01"
            controls-position="right"
            placeholder="请输入扣除金额"
          />
        </el-form-item>

        <div class="balance-preview" :class="{ 'balance-preview--insufficient': isInsufficient || additionalDebtInCents > 0 }">
          <span>扣除后余额</span>
          <strong>{{ formatMoney(balanceAfterDeduction) }}</strong>
          <span v-if="isInsufficient" class="balance-preview__warning">余额不足</span>
          <span v-else-if="additionalDebtInCents > 0" class="balance-preview__warning">
            本账号新增欠费 {{ formatMoney(additionalDebtInCents / 100) }}
          </span>
        </div>
        <p class="advisory">余额仅供参考，最终以保存时服务器校验为准。</p>
      </template>
    </el-form>

    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button
        data-testid="prepaid-member-confirm"
        type="primary"
        :disabled="!canConfirm"
        @click="confirmSelection"
      >确认扣除</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PrepaidMemberPickerResult } from '@/types/labSheet'
import type { PrepaidLabMemberLookupRow, PrepaidLabMemberOption } from '@/types/sharedPrepaid'
import { useAuthStore } from '@/stores/auth'
import {
  isSharedPrepaidReadCancelled,
  sharedPrepaidAuthSessionSignature,
  useSharedPrepaidStore
} from '@/stores/sharedPrepaid'
import { prepaidNormalizePhone, prepaidNormalizePhoneSearch } from '@/utils/sharedPrepaidPresentation'

const props = withDefaults(defineProps<{
  visible: boolean
  initialPhone?: string
  initialAmount?: number | null
}>(), {
  initialPhone: '',
  initialAmount: null
})

const emit = defineEmits<{
  close: []
  confirm: [result: PrepaidMemberPickerResult]
}>()

const authStore = useAuthStore()
const store = useSharedPrepaidStore()
const phone = ref('')
const page = ref(1)
const pageSize = 20
const members = ref<PrepaidLabMemberOption[]>([])
const totalMembers = ref(0)
const listLoading = ref(false)
const listError = ref('')
const amount = ref<number | null>(null)
const selectedMember = ref<PrepaidLabMemberLookupRow | null>(null)
const searching = ref(false)
const errorMessage = ref('')
let lookupGeneration = 0
const authSessionSignature = computed(() => (
  sharedPrepaidAuthSessionSignature(authStore.token, authStore.user)
))
const searchPhone = computed(() => {
  try {
    return prepaidNormalizePhoneSearch(phone.value)
  } catch {
    return null
  }
})

const amountInCents = computed(() => {
  if (typeof amount.value !== 'number' || !Number.isFinite(amount.value) || amount.value <= 0) return null
  const cents = Math.round(amount.value * 100)
  return cents > 0 ? cents : null
})
const balanceInCents = computed(() => Math.round((selectedMember.value?.currentBalance ?? 0) * 100))
const availableBalanceInCents = computed(() => Math.round(
  (selectedMember.value?.availableBalance ?? Math.max(0, selectedMember.value?.currentBalance ?? 0)) * 100
))
const balanceAfterDeduction = computed(() => (
  (balanceInCents.value - (amountInCents.value ?? 0)) / 100
))
const additionalDebtInCents = computed(() => Math.max(0, (amountInCents.value ?? 0) - availableBalanceInCents.value))
const isInsufficient = computed(() => additionalDebtInCents.value > 0 && !selectedMember.value?.canOverdraw)
const canConfirm = computed(() => (
  Boolean(selectedMember.value && amountInCents.value !== null && !isInsufficient.value && !searching.value)
))

watch(
  () => props.visible,
  (visible) => {
    lookupGeneration += 1
    if (!visible) {
      resetDraft()
      return
    }
    resetDraft()
    phone.value = props.initialPhone
    amount.value = normalizeInitialAmount(props.initialAmount)
    const initialPhone = normalizePhone(props.initialPhone)
    if (initialPhone) void lookupExactPhone(initialPhone)
  },
  { immediate: true }
)

watch(phone, () => {
  page.value = 1
  lookupGeneration += 1
  searching.value = false
  errorMessage.value = ''
  if (selectedMember.value && normalizePhone(phone.value) !== selectedMember.value.phone) {
    selectedMember.value = null
  }
}, { flush: 'sync' })

watch(authSessionSignature, () => {
  lookupGeneration += 1
  resetDraft()
}, { flush: 'sync' })

watch(
  [() => props.visible, authSessionSignature, searchPhone, page],
  ([visible, session, query, currentPage], [wasVisible, previousSession, previousQuery], onCleanup) => {
    members.value = []
    listError.value = ''
    listLoading.value = false
    if (!visible || session !== previousSession || query !== previousQuery) totalMembers.value = 0
    if (!visible) return
    if (query === null) {
      listError.value = '请输入最多11位手机号数字'
      return
    }

    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    onCleanup(() => {
      active = false
      clearTimeout(timer)
    })
    listLoading.value = true
    const load = async () => {
      try {
        const result = await store.listLabMembers({ phone: query, page: currentPage, pageSize })
        if (!active) return
        members.value = result.items
        totalMembers.value = result.total
      } catch (error) {
        if (!active || isSharedPrepaidReadCancelled(error)) return
        listError.value = readErrorMessage(error)
      } finally {
        if (active) listLoading.value = false
      }
    }
    if (wasVisible && session === previousSession && query !== previousQuery) timer = setTimeout(load, 200)
    else void load()
  },
  { immediate: true }
)

async function lookupExactPhone(normalized: string) {
  if (selectedMember.value?.phone !== normalized) {
    selectedMember.value = null
  }

  const generation = ++lookupGeneration
  searching.value = true
  errorMessage.value = ''
  try {
    const member = await store.lookupLabMember(normalized)
    if (generation !== lookupGeneration || !props.visible) return
    selectedMember.value = member
    if (!member) errorMessage.value = '未找到该预存款会员'
  } catch (error) {
    if (isSharedPrepaidReadCancelled(error) || generation !== lookupGeneration || !props.visible) return
    selectedMember.value = null
    errorMessage.value = readErrorMessage(error)
  } finally {
    if (generation === lookupGeneration) searching.value = false
  }
}

function confirmSelection() {
  if (!canConfirm.value || !selectedMember.value || amountInCents.value === null) return
  emit('confirm', {
    memberId: selectedMember.value.id,
    phone: selectedMember.value.phone,
    amount: amountInCents.value / 100,
    currentBalance: balanceInCents.value / 100
  })
}

function resetDraft() {
  phone.value = ''
  page.value = 1
  amount.value = null
  selectedMember.value = null
  searching.value = false
  errorMessage.value = ''
}

function normalizePhone(value: unknown) {
  try {
    return prepaidNormalizePhone(value)
  } catch {
    return ''
  }
}

function normalizeInitialAmount(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : null
}

function formatMoney(value: number) {
  return `¥${value.toFixed(2)}`
}

function readErrorMessage(error: unknown) {
  const responseMessage = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  if (typeof responseMessage === 'string' && responseMessage.trim()) return responseMessage
  return error instanceof Error && error.message ? error.message : '会员查询失败，请重试'
}
</script>

<style scoped lang="scss">
.member-list {
  max-height: min(220px, 28vh);
  overflow: auto;
  list-style: none;
  margin: -6px 0 0;
  padding: 4px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

.member-option {
  display: flex;
  justify-content: space-between;
  width: 100%;
  padding: 9px 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-text);
  cursor: pointer;
  font: inherit;
  font-variant-numeric: tabular-nums;
}

.member-option:hover,
.member-option:focus-visible,
.member-option[aria-pressed='true'] {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.member-list-status {
  margin: 4px 0;
  color: var(--ui-text-muted);
}

.member-pagination {
  margin: 8px 0;
  justify-content: center;
}

.member-summary,
.balance-preview {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 12px 14px;
  margin: 14px 0;
  border: 1px solid #dbe5ef;
  border-radius: 8px;
  background: var(--ui-surface-subtle);
}

.member-summary > div {
  display: grid;
  gap: 4px;
}

.member-summary {
  flex-wrap: wrap;
}

.member-summary span,
.balance-preview span,
.advisory {
  color: var(--ui-text-muted);
}

.member-summary strong,
.balance-preview strong {
  color: var(--ui-text);
  font-variant-numeric: tabular-nums;
}

.member-summary .el-button {
  margin-left: auto;
}

.balance-preview--insufficient {
  border-color: var(--ui-danger-line);
  background: #fff7f7;
}

.balance-preview__warning {
  margin-left: auto;
  color: var(--ui-danger) !important;
  font-weight: 600;
}

.advisory {
  margin: -4px 0 0;
  font-size: 13px;
}

:deep(.el-input-number) {
  width: 100%;
}
</style>
