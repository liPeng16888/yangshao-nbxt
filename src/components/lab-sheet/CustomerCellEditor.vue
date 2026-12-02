<template>
  <div class="customer-editor" @input="handleSearchInput" @keydown.enter.capture="commitTypedText">
    <el-select
      ref="customerSelectRef"
      :model-value="selectedValues"
      value-key="key"
      multiple
      filterable
      remote
      :allow-create="!suggestions.length"
      default-first-option
      collapse-tags
      collapse-tags-tooltip
      :max-collapse-tags="1"
      :disabled="disabled"
      :loading="searching"
      :placeholder="placeholder || customerRoleLabel"
      popper-class="customer-select-popper"
      :remote-method="querySearch"
      :debounce="300"
      size="small"
      @update:model-value="handleSelectionUpdate"
      @change="handleSelectionChange"
      @focus="isFocused = true"
      @blur="handleBlur"
    >
      <el-option
        v-for="option in suggestions"
        :key="option.key"
        :label="option.label"
        :value="option"
      >
        <div v-if="option.customer.id" class="customer-suggestion">
          <strong>{{ option.label }}</strong>
          <el-tooltip content="删除客户" placement="top">
            <el-button
              class="customer-suggestion__delete"
              :disabled="disabled || deletingCustomerId === option.customer.id"
              :icon="Delete"
              text
              size="small"
              aria-label="删除客户"
              @click.stop.prevent="deleteSavedCustomer(option.customer)"
            />
          </el-tooltip>
        </div>
        <div v-else class="customer-history-suggestion">
          <strong>{{ option.label }}</strong>
          <span>历史填写</span>
        </div>
      </el-option>
      <template v-if="searchText && suggestions.length" #footer>
        <div v-if="hasMore">还有匹配结果，请输入更完整的名称或号码。</div>
        <el-button link size="small" @mousedown.prevent @click="applyManualEntry">使用输入内容</el-button>
      </template>
    </el-select>

    <span v-if="showEmptyLabel" class="customer-empty-label">{{ customerRoleLabel }}</span>

    <div class="customer-actions">
      <el-tooltip content="新增客户" placement="top">
        <el-button :disabled="disabled" size="small" :icon="Plus" aria-label="新增客户" @click="showCreate = true" />
      </el-tooltip>
      <el-dropdown v-if="customerRole === 'recipient' && copyEntries.length > 1" trigger="click" :disabled="copying" @command="copyCustomerInfo">
        <el-button size="small" :icon="CopyDocument" :loading="copying" aria-label="选择要复制的客户" title="选择要复制的客户" />
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-for="(text, index) in copyEntries" :key="index" :command="text">
              <span class="customer-copy-entry">{{ text }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <el-tooltip v-else content="复制客户信息" placement="top">
        <el-button :disabled="!copyText || copying" :loading="copying" size="small" :icon="CopyDocument" aria-label="复制客户信息" @click="copyCustomerInfo(copyText)" />
      </el-tooltip>
    </div>

    <el-dialog v-model="showCreate" title="新增客户信息" width="460px" append-to-body class="customer-create-dialog" @closed="resetCreateForm">
      <el-form :model="createForm" label-position="top" class="customer-create-form">
        <el-form-item label="客户名称">
          <el-input v-model.trim="createForm.name" placeholder="请输入客户名称" clearable />
        </el-form-item>
        <el-form-item label="电话号">
          <el-input v-model.trim="createForm.phone" placeholder="请输入电话号" clearable />
        </el-form-item>
        <el-form-item label="微信号">
          <el-input v-model.trim="createForm.wechat" placeholder="请输入微信号" clearable />
        </el-form-item>
        <el-form-item label="微信昵称">
          <el-input v-model.trim="createForm.wechatNickname" placeholder="请输入微信昵称" clearable />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="creating" @click="showCreate = false">取消</el-button>
        <el-button type="primary" :loading="creating" :disabled="!canSaveCustomer" @click="createNewCustomer">保存客户</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { CopyDocument, Delete, Plus } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { checkBlacklist } from '@/api/blacklist'
import { createCustomer, deleteCustomer, searchCustomers } from '@/api/customer'
import { searchLabCustomerHistory } from '@/api/labSheet'
import type { BlacklistRecord } from '@/types/blacklist'
import type { Customer } from '@/types/customer'
import type { LabSampleInput } from '@/types/labSheet'
import { buildSampleCustomerPatch, type SampleCustomerRole } from '@/utils/sampleCustomers'
import { writeTextToClipboard } from '@/utils/clipboard'

const props = withDefaults(defineProps<{
  modelValue?: string
  selectedCustomers?: Customer[]
  disabled?: boolean
  placeholder?: string
  customerRole?: SampleCustomerRole
  selectionLimit?: number
}>(), {
  customerRole: 'payer',
  selectionLimit: 0
})

const emit = defineEmits<{
  update: [patch: Partial<LabSampleInput>]
  blacklistHit: [records: BlacklistRecord[]]
}>()

type CustomerOption = { key: string; label: string; customer: Customer }
type SelectedValue = string | CustomerOption

const selectedValues = ref<SelectedValue[]>(restoreSelection())
const suggestions = ref<CustomerOption[]>([])
const hasMore = ref(false)
const searchText = ref('')
let searchGeneration = 0
let requestedKeyword: string | undefined
const customerSelectRef = ref<{ blur: () => void } | null>(null)
const searching = ref(false)
const isFocused = ref(false)
const showCreate = ref(false)
const creating = ref(false)
const deletingCustomerId = ref('')
const copying = ref(false)
const createForm = reactive({
  name: '',
  phone: '',
  wechat: '',
  wechatNickname: ''
})

watch(() => [props.modelValue, props.selectedCustomers], () => {
  selectedValues.value = restoreSelection()
})

onBeforeUnmount(() => { searchGeneration += 1 })

const customerRoleLabel = computed(() => props.customerRole === 'payer' ? '付款客户' : '数据发送')
const showEmptyLabel = computed(() => !selectedValues.value.length && !isFocused.value)
const canSaveCustomer = computed(() =>
  Boolean(createForm.name.trim() || createForm.phone.trim() || createForm.wechat.trim() || createForm.wechatNickname.trim())
)

const copyEntries = computed(() => selectedValues.value
  .map((value) => typeof value === 'string' ? value : formatCustomerDisplay(value.customer)))
const copyText = computed(() => copyEntries.value.join('\n'))

function splitCustomerText(value?: string) {
  return (value || '')
    .split(/[、,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function restoreSelection(): SelectedValue[] {
  return splitCustomerText(props.modelValue).flatMap<SelectedValue>((name) => {
    const customers = props.selectedCustomers?.filter((customer) => customer.name === name) || []
    return customers.length ? customers.map((customer) => customerOption(customer)) : [name]
  })
}

function customerOption(customer: Customer, matches: Customer[] = []): CustomerOption {
  const phone = (customer.phone || '').replace(/\D/g, '')
  let tail = phone.slice(-4)
  const otherPhones = matches.filter((other) => other !== customer && other.name === customer.name)
    .map((other) => (other.phone || '').replace(/\D/g, ''))
  while (tail.length < phone.length && otherPhones.some((other) => other.endsWith(tail))) {
    tail = phone.slice(-(tail.length + 1))
  }
  return {
    key: customer.id || JSON.stringify([customer.name, phone]),
    label: phone ? `${customer.name} · 尾号 ${tail}` : customer.name,
    customer
  }
}

function formatCustomerDisplay(customer: Customer) {
  return [
    customer.name,
    customer.phone || '',
    customer.wechat || '',
    customer.wechatNickname || '',
    customer.note || ''
  ]
    .filter(Boolean)
    .join(' ')
}

function emitSelectedCustomers() {
  const names = selectedValues.value.map((value) => typeof value === 'string' ? value : value.customer.name)
  const customers = selectedValues.value.flatMap((value) => typeof value === 'string' || (!value.customer.id && !value.customer.phone &&
    !value.customer.wechat && !value.customer.wechatNickname && !value.customer.note) ? [] : [value.customer])
  emit('update', buildSampleCustomerPatch(props.customerRole, names, customers))
}

function handleSelectionUpdate(values: SelectedValue[]) {
  const unique = new Map<string, SelectedValue>()
  for (const value of values) {
    if (typeof value !== 'string') unique.set(value.key, value)
    else if (value.trim()) unique.set(value.trim(), value.trim())
  }
  const selected = [...unique.values()]
  selectedValues.value = props.selectionLimit > 0 ? selected.slice(-props.selectionLimit) : selected
  emitSelectedCustomers()
}

function handleSelectionChange() {
  if (!selectedValues.value.length) return
  closeCustomerDropdown()
}

function applyManualEntry() {
  selectManualText(searchText.value)
}

function commitTypedText(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || suggestions.value.length || !(event.target instanceof HTMLInputElement)) return
  const text = event.target.value.trim()
  if (!text) return
  event.preventDefault()
  event.stopPropagation()
  selectManualText(text)
}

function selectManualText(text: string) {
  handleSelectionUpdate([...selectedValues.value, text])
  handleSelectionChange()
}

function closeCustomerDropdown() {
  void nextTick(() => customerSelectRef.value?.blur())
}

async function deleteSavedCustomer(customer: Customer) {
  if (props.disabled || deletingCustomerId.value) return
  try {
    await ElMessageBox.confirm(`确认删除客户 ${formatCustomerDisplay(customer)} 吗？`, '删除客户', {
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
      type: 'warning',
      appendTo: document.body
    })
  } catch {
    return
  }
  deletingCustomerId.value = customer.id
  try {
    await deleteCustomer(customer.id, customer.updatedAt || '')
    suggestions.value = suggestions.value.filter((option) => option.customer.id !== customer.id)
    const selected = selectedValues.value.filter((value) => typeof value === 'string' || value.customer.id !== customer.id)
    if (selected.length !== selectedValues.value.length) handleSelectionUpdate(selected)
    ElMessage.success('客户信息已删除')
  } catch {
    ElMessage.error('客户信息删除失败，请稍后重试')
  } finally {
    deletingCustomerId.value = ''
  }
}

function resetSearch() {
  searchGeneration += 1
  requestedKeyword = undefined
  searchText.value = ''
  suggestions.value = []
  hasMore.value = false
  searching.value = false
}

function handleSearchInput(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  resetSearch()
  if (!event.target.value.trim()) void querySearch('')
}

async function querySearch(query: string) {
  const keyword = query.trim()
  if (requestedKeyword === keyword) return
  resetSearch()
  requestedKeyword = keyword
  const generation = searchGeneration
  searchText.value = keyword
  const phoneQuery = /^[\d\s()+-]+$/.test(keyword)
  if (keyword && (keyword.length > 120 || (phoneQuery ? keyword.replace(/\D/g, '').length < 4 : keyword.length < 2))) return
  searching.value = true
  try {
    const result = keyword
      ? await searchLabCustomerHistory(props.customerRole, keyword)
      : { items: await searchCustomers(''), hasMore: false }
    if (generation !== searchGeneration) return
    suggestions.value = result.items.map((customer) => customerOption(customer, result.items))
    hasMore.value = result.hasMore
  } catch {
    // The shared request handler reports failures. Manual entry remains available.
  } finally {
    if (generation === searchGeneration) searching.value = false
  }
}

async function handleBlur() {
  isFocused.value = false
  resetSearch()
  await checkBlacklistAfterCommit(copyText.value)
}

async function checkBlacklistAfterCommit(keyword: string) {
  if (!keyword.trim()) return
  const result = await checkBlacklist(keyword)
  if (result.hit) emit('blacklistHit', result.records)
}

async function copyCustomerInfo(text: string) {
  if (copying.value || !text) return
  copying.value = true
  try {
    await writeTextToClipboard(text)
    ElMessage.success('客户信息已复制')
  } catch {
    ElMessage.error('复制失败，请手动复制')
  } finally {
    copying.value = false
  }
}

async function createNewCustomer() {
  if (creating.value) return
  const trimmedForm = {
    name: createForm.name.trim(),
    phone: createForm.phone.trim(),
    wechat: createForm.wechat.trim(),
    wechatNickname: createForm.wechatNickname.trim()
  }
  const displayName = trimmedForm.name || trimmedForm.phone || trimmedForm.wechat || trimmedForm.wechatNickname
  if (!displayName) {
    ElMessage.warning('请至少填写一项客户信息')
    return
  }
  creating.value = true
  try {
    const customer = await createCustomer({
      name: displayName,
      phone: trimmedForm.phone || undefined,
      wechat: trimmedForm.wechat || undefined,
      wechatNickname: trimmedForm.wechatNickname || undefined
    })
    const option = customerOption(customer)
    if (props.customerRole === 'payer') handleSelectionUpdate([option])
    else handleSelectionUpdate([...selectedValues.value.filter((value) => value !== customer.name), option])
    ElMessage.success('客户信息已新增')
    showCreate.value = false
  } catch {
    ElMessage.error('客户信息保存失败，请检查后重试')
  } finally {
    creating.value = false
  }
}

function resetCreateForm() {
  if (creating.value) return
  Object.assign(createForm, { name: '', phone: '', wechat: '', wechatNickname: '' })
}
</script>

<style scoped lang="scss">
.customer-editor {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
}

.customer-empty-label {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: 56px;
  left: 7px;
  overflow: hidden;
  color: var(--ui-text-placeholder);
  font-size: 15px;
  line-height: 1;
  white-space: nowrap;
  text-overflow: ellipsis;
  pointer-events: none;
  transform: translateY(-50%);
}

.customer-actions {
  display: flex;
  gap: 2px;

  :deep(.el-button) {
    width: 24px;
    height: 24px;
    min-height: 24px;
    margin-left: 0;
    padding: 0;
  }
}

.customer-copy-entry {
  max-width: min(320px, calc(100vw - 40px));
  white-space: normal;
  overflow-wrap: anywhere;
}

.customer-suggestion {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 26px;
  align-items: start;
  gap: 6px;
  padding: 5px 0;
  line-height: 1.35;

  strong {
    color: var(--ui-text);
    font-size: 13px;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  &__delete {
    width: 24px;
    height: 24px;
    min-height: 24px;
    padding: 0;
    color: var(--ui-text-placeholder);

    &:hover {
      color: var(--ui-danger);
      background: var(--ui-danger-soft);
    }
  }
}

.customer-history-suggestion {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 5px 0;

  strong {
    color: var(--ui-text);
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  span {
    flex-shrink: 0;
    color: var(--ui-text-muted);
    font-size: 12px;
  }
}

:global(.customer-select-popper .el-select-dropdown__list) {
  padding: 6px;
}

:global(.customer-select-popper .el-select-dropdown__item) {
  display: block;
  height: auto;
  min-height: 34px;
  padding: 5px 10px;
  line-height: 1.35;
  white-space: normal;
}

:global(.customer-select-popper .el-select-dropdown__item.is-hovering),
:global(.customer-select-popper .el-select-dropdown__item:hover) {
  background: #eef5ff;
}

:deep(.el-select) {
  width: 100%;
}

:deep(.el-select__wrapper) {
  align-items: center;
  min-height: 28px;
  max-height: 28px;
  padding: 2px 5px;
  overflow: hidden;
  box-shadow: none;
}

:deep(.el-select__selection) {
  align-items: center;
  flex-wrap: nowrap;
  gap: 2px;
  min-width: 0;
  overflow: hidden;
}

:deep(.el-select__selected-item) {
  max-width: 100%;
}

:deep(.el-select__selected-item .el-tag) {
  align-items: center;
  height: 22px;
  min-height: 22px;
  width: auto;
  max-width: 100%;
  color: var(--ui-text);
  font-size: 15px;
  white-space: nowrap;
}

:deep(.el-select__selected-item .el-tag__content) {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

:deep(.el-select__tags-text) {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 1.2;
  cursor: text;
  user-select: text;
}

:deep(.el-select__input-wrapper) {
  flex: 1 1 36px;
  min-width: 36px;
}

:deep(.el-select__placeholder),
:deep(.el-select__input::placeholder) {
  color: var(--ui-text-placeholder);
  font-size: 15px;
  -webkit-text-fill-color: var(--ui-text-placeholder);
}

:deep(.el-select__input) {
  color: var(--ui-text);
  font-size: 15px;
  -webkit-text-fill-color: var(--ui-text);
}

:global(.customer-create-dialog .el-form-item) {
  margin-bottom: 18px;
}

:global(.customer-create-dialog .el-form-item__label) {
  margin-bottom: 6px;
  color: #344054;
  font-weight: 600;
  line-height: 1.4;
}

:global(.customer-create-dialog .el-input__wrapper) {
  min-height: 38px;
  padding: 1px 11px;
  background: #ffffff;
  border: 1px solid var(--ui-line);
  border-radius: 6px;
  box-shadow: none;
}

:global(.customer-create-dialog .el-input__wrapper.is-focus) {
  border-color: var(--ui-accent);
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.12);
}

:global(.customer-create-dialog .el-input__inner) {
  color: var(--ui-text);
  text-align: left;
  -webkit-text-fill-color: var(--ui-text);
}

:global(.customer-create-dialog .el-input__inner::placeholder) {
  color: var(--ui-text-placeholder);
  -webkit-text-fill-color: var(--ui-text-placeholder);
}
</style>
