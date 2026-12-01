import dayjs from 'dayjs'
import type { AuthResponse, AuthUser, LoginPayload, RegisterPayload, UpdatePasswordPayload } from '@/types/auth'
import type { BlacklistCheckResult, BlacklistPayload, BlacklistRecord } from '@/types/blacklist'
import type { Customer, CustomerPayload, CustomerSuggestions } from '@/types/customer'
import type { FinanceEntry, FinancePayload } from '@/types/finance'
import type { CustomerSampleStats, CustomerSampleStatsReport } from '@/types/financeBills'
import type {
  CreateMedicineInboundPayload,
  CreateMedicineOutboundPayload,
  MedicineCommonName,
  MedicineInventoryItem,
  MedicineInventoryMovement,
  MedicineInventoryMutationResponse,
  MedicineMovementKind,
  MedicineMovementQuery,
  MedicineUnit
} from '@/types/medicineInventory'
import type { DateRange, FinanceReport, SampleDetectionReport } from '@/types/report'
import type {
  CreateLabSampleChangeRequestPayload,
  LabSampleChangePatch,
  LabSampleChangeRequestDetail,
  LabSampleChangeRequestFilters,
  LabSampleChangeRequestSummary
} from '@/types/labSampleChangeRequest'
import type {
  CreateSampleRetestsPayload,
  DeleteSampleRetestPayload,
  LabParameter,
  LabParameterKey,
  LabSheet,
  LabSampleInput,
  SampleBlock,
  SampleBlockSavePayload,
  SampleRetest,
  SampleRetestInput,
  SampleRetestResult,
  SaveSampleRetestPayload,
  VoidSampleRetestPayload
} from '@/types/labSheet'
import { sampleRetestInputFields } from '@/types/labSheet'
import { defaultLabParameters, DEFAULT_SAMPLE_BLOCK_COUNT } from '@/constants/labSheetTemplate'
import { LAB_SAMPLE_CHANGE_RAW_FIELDS, labSampleChangeFieldLabels } from '@/constants/labSampleChangeRequest'
import { financeCategoryRules } from '@/constants/reportCategories'
import { calculateSampleResults } from '@/utils/formulaEngine'
import { emptyCustomerSampleStats, incomePaymentStatuses, summarizeIncomeRows, summarizeIncomeSheet } from '@/utils/financeBills'
import { businessDateInBeijing, getReportRange, todayInBeijing } from '@/utils/date'
import { medicineUnitOptions, validateMedicineQuantity } from '@/utils/medicineInventory'
import { hasLabDetectionInput } from '@/utils/sampleReport'
import { hasRetestInput } from '@/utils/sampleRetest'
import type { SampleCustomerRole } from '@/utils/sampleCustomers'
import { getPayerCustomerName } from '@/utils/sampleCustomers'
import { prepaidNormalizePhone } from '@/utils/sharedPrepaidPresentation'
import { mockLookupLabPrepaidMember } from './sharedPrepaid'
import { getMockSharedPrepaidOwnerId, listMockSharedPrepaidIncomeRecharges } from './sharedPrepaidLedger'
import type {
  CreateFrontendSubAccountPayload,
  FrontendSubAccountDto,
  ResetFrontendSubAccountPasswordPayload,
  UpdateFrontendSubAccountPayload
} from '@/types/frontendSubAccount'

const MEDICINE_COMMON_NAME_STORAGE_KEY = 'ys_medicine_common_names'

const mainFrontendUser: AuthUser = {
  id: 'u-admin',
  username: '管理员',
  account: 'admin',
  role: 'FRONTEND_USER' as const,
  dataOwnerId: 'u-admin',
  permissionVersion: 1,
  permissions: [],
  requiresAccessGuardPassword: true,
  isFrontendMainAccount: true,
  isFrontendSubAccount: false
}

let currentUser: AuthUser = clone(mainFrontendUser)

let frontendSubAccounts: FrontendSubAccountDto[] = []
const frontendSubAccountPasswordHashes = new Map<string, string>()

let labParameters: LabParameter = {
  ...defaultLabParameters,
  savedAt: dayjs().toISOString()
}

type StoredCustomer = Customer & { frontendUserId: string }

let customers: StoredCustomer[] = [
  { id: 'c-1', frontendUserId: 'u-admin', name: '洛阳矿业样品 001', phone: '13800000001', wechat: 'luoyang001', wechatNickname: '洛阳矿业' },
  { id: 'c-2', frontendUserId: 'u-admin', name: '三门峡选矿厂', phone: '13800000002', wechat: 'smx-ore', wechatNickname: '三门峡客户' },
  { id: 'c-3', frontendUserId: 'u-admin', name: '渑池送样客户', phone: '13800000003', wechat: 'mianchi-lab', wechatNickname: '渑池样品' }
]

type MockBlacklistRecord = BlacklistRecord & { uploadedById: string }

let blacklist: MockBlacklistRecord[] = [
  {
    id: 'b-1',
    uploadedAt: dayjs().subtract(2, 'day').toISOString(),
    uploadedBy: '管理员',
    uploadedById: 'u-admin',
    phone: '13800000002',
    wechat: 'smx-ore',
    wechatNickname: '三门峡客户',
    amount: 1280,
    images: [],
    other: '历史欠款客户',
    note: '录入样品前需确认付款'
  },
  {
    id: 'b-2',
    uploadedAt: dayjs().subtract(8, 'day').toISOString(),
    uploadedBy: '管理员',
    uploadedById: 'u-admin',
    phone: '13999999999',
    wechat: 'risk-client',
    wechatNickname: '风险客户',
    amount: 860,
    images: [],
    other: '多次催收未回款',
    note: ''
  }
]

let financeEntries: FinanceEntry[] = [
  {
    id: 'f-1',
    paymentDate: dayjs().format('YYYY-MM-DD'),
    item: '试剂耗材采购',
    amount: 368,
    paymentMethod: 'online',
    screenshotUrl: '',
    screenshotUrls: [],
    remark: '铁硅铝日常检测耗材'
  },
  {
    id: 'f-2',
    paymentDate: dayjs().subtract(1, 'day').format('YYYY-MM-DD'),
    item: '打印纸和标签纸',
    amount: 126,
    paymentMethod: 'cash',
    screenshotUrl: '',
    screenshotUrls: [],
    remark: ''
  },
  {
    id: 'f-3',
    paymentDate: dayjs().subtract(3, 'day').format('YYYY-MM-DD'),
    item: '设备校准服务',
    amount: 780,
    paymentMethod: 'online',
    screenshotUrl: '',
    screenshotUrls: [],
    remark: '光谱仪校准'
  }
]

let medicineInventoryItems: MedicineInventoryItem[] = []
let medicineInventoryMovements: MedicineInventoryMovement[] = []
let medicineCommonNames: MedicineCommonName[] = []

const labSheets = new Map<string, LabSheet>()
let labSampleChangeRequests: LabSampleChangeRequestDetail[] = []
const mockLabSheetOwnerById = new Map<string, string>()
const mockNextRetestSequenceByBlockId = new Map<string, number>()
const mockRetestWriteRequests = new Map<string, {
  operation: 'CREATE' | 'SAVE' | 'DELETE' | 'VOID'
  fingerprint: string
  response: unknown
}>()
let mockRetestIdCounter = 0

export interface MockSampleRetestAccess {
  protected: boolean
  allowed: boolean
}

const UNPROTECTED_SAMPLE_RETEST_ACCESS: MockSampleRetestAccess = {
  protected: false,
  allowed: true
}

function clone<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value)) as T
}

async function mockPasswordHash(password: string) {
  const bytes = new TextEncoder().encode(password)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function delay<T>(value: T, ms = 120) {
  return new Promise<T>((resolve) => {
    window.setTimeout(() => resolve(clone(value)), ms)
  })
}

function createEmptyBlock(index: number, parameters: LabParameter, date: string): SampleBlock {
  const inputs: LabSampleInput = {
    sequence: String(index).padStart(3, '0'),
    sampleNumber: '',
    customerIds: [],
    customers: [],
    customerText: '',
    recipientCustomerIds: [],
    recipientCustomers: [],
    recipientCustomerText: '',
    price: null,
    paymentStatus: ''
  }

  return {
    id: `${date}-${index}`,
    index,
    readonly: false,
    updatedAt: dayjs().toISOString(),
    inputs,
    results: calculateSampleResults(inputs, parameters),
    parameterSnapshot: clone(parameters),
    retests: []
  }
}

function getInitialParametersForSheet(date: string) {
  const previousSheet = Array.from(labSheets.values())
    .filter((sheet) => sheet.date < date)
    .sort((left, right) => right.date.localeCompare(left.date))[0]
  return clone(previousSheet?.parameters || labParameters)
}

function ensureSheet(date = businessDateInBeijing()) {
  if (!labSheets.has(date)) {
    const initialParameters = getInitialParametersForSheet(date)
    const sampleBlocks = Array.from({ length: DEFAULT_SAMPLE_BLOCK_COUNT }, (_, idx) => ({
      ...createEmptyBlock(idx + 1, initialParameters, date),
      readonly: false
    }))
    labSheets.set(date, {
      id: `sheet-${date}`,
      date,
      readonly: date !== businessDateInBeijing(),
      parameters: clone(initialParameters),
      sampleBlocks
    })
    mockLabSheetOwnerById.set(`sheet-${date}`, currentUser.dataOwnerId || currentUser.id)
  }
  const sheet = labSheets.get(date)!
  const readonly = date !== businessDateInBeijing()
  sheet.readonly = readonly
  sheet.sampleBlocks.forEach((block) => {
    block.readonly = readonly
    block.retests.forEach((retest) => {
      retest.readonly = readonly || retest.status === 'VOID'
    })
  })
  return sheet
}

export async function mockLogin(payload: LoginPayload): Promise<AuthResponse> {
  if (payload.account === 'admin' && payload.password === 'admin123') {
    currentUser = clone(mainFrontendUser)
    return delay({ token: 'mock-token-admin', user: currentUser })
  }
  const subAccount = frontendSubAccounts.find((item) => item.account === payload.account)
  const passwordHash = subAccount ? frontendSubAccountPasswordHashes.get(subAccount.id) : undefined
  if (!subAccount || subAccount.disabled || !passwordHash || passwordHash !== await mockPasswordHash(payload.password)) {
    throw new Error(subAccount?.disabled ? '子账号已停用，请联系主账号' : '账号或密码错误')
  }
  subAccount.lastLoginAt = dayjs().toISOString()
  currentUser = {
    id: subAccount.id,
    username: subAccount.username,
    account: subAccount.account,
    role: 'FRONTEND_SUB_USER',
    dataOwnerId: mainFrontendUser.id,
    permissionVersion: subAccount.permissionVersion,
    permissions: subAccount.permissions,
    requiresAccessGuardPassword: subAccount.requiresAccessGuardPassword,
    isFrontendMainAccount: false,
    isFrontendSubAccount: true
  }
  return delay({ token: `mock-token-${subAccount.id}-${subAccount.permissionVersion}`, user: currentUser })
}

export async function mockRegister(payload: RegisterPayload): Promise<AuthResponse> {
  if (payload.inviteCode !== 'YANGSHAO-2026') {
    throw new Error('一次性注册码无效、已使用或已过期')
  }
  currentUser = {
    id: `u-${Date.now()}`,
    username: payload.username,
    account: payload.account,
    role: 'staff'
  }
  return delay({ token: `mock-token-${Date.now()}`, user: currentUser })
}

export async function mockMe(): Promise<AuthResponse['user']> {
  return delay(currentUser)
}

export async function mockUpdatePassword(payload: UpdatePasswordPayload) {
  if (!payload.currentPassword || !payload.newPassword || !payload.confirmPassword) throw new Error('请完整填写当前密码、新密码和确认密码')
  if (payload.newPassword.length < 6) throw new Error('新密码至少 6 位')
  if (payload.newPassword !== payload.confirmPassword) throw new Error('两次新密码不一致')
  return delay({ ok: true })
}

export async function mockFrontendSubAccounts() {
  return delay(frontendSubAccounts)
}

export async function mockCreateFrontendSubAccount(payload: CreateFrontendSubAccountPayload) {
  if (payload.password.length < 6 || payload.password !== payload.confirmPassword) throw new Error('请正确设置子账号密码')
  if (!payload.permissions.length) throw new Error('请至少选择一个菜单权限')
  if (payload.account.trim() === mainFrontendUser.account || frontendSubAccounts.some((item) => item.account === payload.account.trim())) throw new Error('登录账号已存在')
  const now = dayjs().toISOString()
  const created: FrontendSubAccountDto = {
    id: `sub-${Date.now()}`,
    account: payload.account.trim(),
    username: payload.username.trim(),
    disabled: false,
    requiresAccessGuardPassword: payload.requiresAccessGuardPassword,
    permissionVersion: 1,
    permissions: Array.from(new Set(payload.permissions)),
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now
  }
  frontendSubAccounts.push(created)
  frontendSubAccountPasswordHashes.set(created.id, await mockPasswordHash(payload.password))
  return delay(created)
}

export async function mockUpdateFrontendSubAccount(id: string, payload: UpdateFrontendSubAccountPayload) {
  const row = frontendSubAccounts.find((item) => item.id === id)
  if (!row) throw new Error('子账号不存在')
  row.username = payload.username.trim()
  row.permissions = Array.from(new Set(payload.permissions))
  row.requiresAccessGuardPassword = payload.requiresAccessGuardPassword
  row.permissionVersion += 1
  row.updatedAt = dayjs().toISOString()
  return delay(row)
}

export async function mockSetFrontendSubAccountStatus(id: string, disabled: boolean, disabledReason?: string) {
  const row = frontendSubAccounts.find((item) => item.id === id)
  if (!row) throw new Error('子账号不存在')
  row.disabled = disabled
  row.disabledReason = disabled ? disabledReason || '已由主账号停用' : null
  row.permissionVersion += 1
  row.updatedAt = dayjs().toISOString()
  return delay({ ok: true })
}

export async function mockResetFrontendSubAccountPassword(id: string, payload: ResetFrontendSubAccountPasswordPayload) {
  const row = frontendSubAccounts.find((item) => item.id === id)
  if (!row) throw new Error('子账号不存在')
  if (payload.currentPassword !== 'admin123') throw new Error('主账号当前密码错误')
  if (payload.newPassword.length < 6 || payload.newPassword !== payload.confirmPassword) throw new Error('请正确设置新密码')
  frontendSubAccountPasswordHashes.set(id, await mockPasswordHash(payload.newPassword))
  row.permissionVersion += 1
  row.updatedAt = dayjs().toISOString()
  return delay({ ok: true })
}

export async function mockDeleteFrontendSubAccount(id: string) {
  const index = frontendSubAccounts.findIndex((item) => item.id === id)
  if (index < 0) throw new Error('子账号不存在')
  frontendSubAccountPasswordHashes.delete(id)
  frontendSubAccounts.splice(index, 1)
  return delay({ ok: true })
}

export async function mockCurrentLabSheet(access = UNPROTECTED_SAMPLE_RETEST_ACCESS) {
  return delay(publicMockLabSheet(ensureSheet(), canViewCompletedSampleData(access)))
}

export async function mockLabSheetByDate(date: string, access = UNPROTECTED_SAMPLE_RETEST_ACCESS) {
  return delay(publicMockLabSheet(ensureSheet(date), canViewCompletedSampleData(access)))
}

export async function mockCurrentParameters() {
  return delay(labParameters)
}

export function setMockSampleRetestParameterSnapshotForTest(retestId: string, parameterSnapshot: unknown) {
  for (const sheet of labSheets.values()) {
    for (const block of sheet.sampleBlocks) {
      const retest = block.retests.find((item) => item.id === retestId)
      if (!retest) continue
      retest.parameterSnapshot = parameterSnapshot as never
      return
    }
  }
  throw new Error('未找到复样')
}

export async function mockUpdateParameters(parameters: LabParameter) {
  const sheet = ensureSheet()
  if (sheet.readonly) throw new Error('历史日期表格仅支持查看，不能修改')
  labParameters = { ...parameters, savedAt: dayjs().toISOString() }
  sheet.parameters = clone(labParameters)
  return delay(labParameters)
}

export async function mockApplyParametersFromIndex(parameters: LabParameter, startIndex: number) {
  if (typeof startIndex !== 'number' || !Number.isInteger(startIndex) || startIndex <= 0) {
    throw new Error('起始样品编号必须是正整数')
  }
  const validatedParameters = requireCompleteLabParameters(parameters)
  const sheet = ensureSheet()
  if (sheet.readonly) throw new Error('历史日期表格仅支持查看，不能修改')
  if (!sheet.sampleBlocks.some((block) => block.index === startIndex)) {
    throw new Error('起始样品不存在，请刷新后重新选择')
  }
  labParameters = { ...validatedParameters, savedAt: dayjs().toISOString() }
  sheet.parameters = clone(labParameters)
  sheet.sampleBlocks = sheet.sampleBlocks.map((block) => {
    if (block.index < startIndex) {
      if (hasLabDetectionInput(block.inputs)) return block
      return {
        ...block,
        parameterSnapshot: { ...clone(block.parameterSnapshot), segmentedApplication: true as const }
      }
    }
    const parameterSnapshot = { ...clone(labParameters), segmentedApplication: true as const }
    return {
      ...block,
      parameterSnapshot,
      results: calculateSampleResults(block.inputs, parameterSnapshot)
    }
  })
  return delay(sheet)
}

export async function mockAddSampleBlocks(sheetId: string, count: number) {
  const sheet = Array.from(labSheets.values()).find((item) => item.id === sheetId) || ensureSheet()
  if (sheet.readonly) throw new Error('历史日期表格仅支持查看，不能修改')
  const start = sheet.sampleBlocks.length + 1
  for (let i = 0; i < count; i += 1) {
    sheet.sampleBlocks.push(createEmptyBlock(start + i, sheet.parameters, sheet.date))
  }
  return delay(sheet)
}

export async function mockSaveSampleBlock(sheetId: string, block: SampleBlockSavePayload) {
  const sheet = Array.from(labSheets.values()).find((item) => item.id === sheetId) || ensureSheet()
  if (sheet.readonly) throw new Error('历史日期表格仅支持查看，不能修改')
  const index = sheet.sampleBlocks.findIndex((item) => item.id === block.id)
  const currentBlock = index >= 0 ? sheet.sampleBlocks[index] : createEmptyBlock(sheet.sampleBlocks.length + 1, sheet.parameters, sheet.date)
  const inputs = {
    ...currentBlock.inputs,
    ...(block.changedFields || block.inputs || {})
  }
  const firstDetectionInput = !hasLabDetectionInput(currentBlock.inputs) && hasLabDetectionInput(inputs)
  const parameterSnapshot = firstDetectionInput && !currentBlock.parameterSnapshot.segmentedApplication
    ? clone(sheet.parameters)
    : currentBlock.parameterSnapshot
  const nextBlock = {
    ...currentBlock,
    inputs,
    updatedAt: dayjs().toISOString(),
    parameterSnapshot,
    results: calculateSampleResults(inputs, parameterSnapshot)
  }
  if (index >= 0) sheet.sampleBlocks[index] = nextBlock
  else sheet.sampleBlocks.push(nextBlock)
  return delay(nextBlock)
}

function currentDataOwnerId() {
  return currentUser.dataOwnerId || currentUser.id
}

function canViewCompletedSampleData(access: MockSampleRetestAccess) {
  return !access.protected || access.allowed
}

function findWritableMockSheet(sheetId: string) {
  const sheet = Array.from(labSheets.values()).find((item) => item.id === sheetId)
  if (!sheet || mockLabSheetOwnerById.get(sheet.id) !== currentDataOwnerId()) {
    throw mockRetestHttpError(404, { code: 'SAMPLE_RETEST_NOT_FOUND', message: '未找到表格' })
  }
  if (sheet.date !== businessDateInBeijing()) {
    throw new Error('历史日期表格仅支持查看，不能修改')
  }
  return sheet
}

function assertMockRetestWritePermission() {
  if (currentUser.role !== 'FRONTEND_SUB_USER') return
  if (currentUser.permissions?.includes('DATA_MAIN')) return
  throw mockRetestHttpError(403, {
    message: '子账号没有该菜单的访问权限',
    error: 'Forbidden',
    statusCode: 403
  }, '当前子账号没有数据计算权限')
}

function normalizeMockRetestInputs(value: unknown): SampleRetestInput {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  return Object.fromEntries(sampleRetestInputFields
    .filter((field) => Object.prototype.hasOwnProperty.call(row, field))
    .map((field) => {
      const item = row[field]
      return [field, typeof item === 'number' && Number.isFinite(item) ? item : null]
    })) as SampleRetestInput
}

function createEmptyMockRetestInputs(): SampleRetestInput {
  return Object.fromEntries(sampleRetestInputFields.map((field) => [field, null])) as SampleRetestInput
}

function normalizeMockRetestParameters(parameters: LabParameter) {
  return Object.keys(defaultLabParameters).reduce<LabParameter>((next, key) => {
    const value = parameters[key as LabParameterKey]
    next[key as LabParameterKey] = typeof value === 'number' && Number.isFinite(value)
      ? value
      : defaultLabParameters[key as LabParameterKey]
    return next
  }, { ...defaultLabParameters })
}

function nextMockRetestTimestamp(previous?: string) {
  const previousTime = previous ? Date.parse(previous) : Number.NaN
  const now = Date.now()
  return new Date(Number.isFinite(previousTime) && previousTime >= now ? previousTime + 1 : now).toISOString()
}

function stableMockJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number') return JSON.stringify(Number.isFinite(value) ? value : null)
  if (Array.isArray(value)) return `[${value.map((item) => stableMockJson(item === undefined ? null : item)).join(',')}]`
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>
    return `{${Object.keys(row).sort().filter((key) => row[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableMockJson(row[key])}`).join(',')}}`
  }
  return JSON.stringify(String(value))
}

function retestFingerprint(
  operation: 'CREATE' | 'SAVE' | 'DELETE' | 'VOID',
  sheetId: string,
  payload: unknown,
  retestId?: string
) {
  return stableMockJson({
    operation,
    actorUserId: currentUser.id,
    dataOwnerId: currentDataOwnerId(),
    sheetId,
    ...(retestId ? { sampleRetestId: retestId } : {}),
    payload
  })
}

function requireMockIdempotencyKey(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('缺少幂等请求编号')
  const key = value.trim()
  if (key.length > 200) throw new Error('幂等请求编号过长')
  return key
}

function requireMockBaseUpdatedAt(value: unknown) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  const timestamp = Date.parse(normalized)
  if (!normalized || !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== normalized) {
    throw new Error('缺少或无效的复样版本时间')
  }
  return normalized
}

function resolveMockRetestWrite<T>(
  idempotencyKey: string,
  operation: 'CREATE' | 'SAVE' | 'DELETE' | 'VOID',
  fingerprint: string
): T | null {
  const request = mockRetestWriteRequests.get(idempotencyKey)
  if (!request) return null
  if (request.operation !== operation || request.fingerprint !== fingerprint) {
    throw new Error('幂等请求编号已用于不同的复样操作')
  }
  return clone(request.response) as T
}

function assertNoMismatchedMockRetestWrite(
  idempotencyKey: string,
  operation: 'CREATE' | 'SAVE' | 'DELETE' | 'VOID',
  fingerprint: string
) {
  const request = mockRetestWriteRequests.get(idempotencyKey)
  if (request && (request.operation !== operation || request.fingerprint !== fingerprint)) {
    throw new Error('幂等请求编号已用于不同的复样操作')
  }
}

function recordMockRetestWrite(
  idempotencyKey: string,
  operation: 'CREATE' | 'SAVE' | 'DELETE' | 'VOID',
  fingerprint: string,
  response: unknown
) {
  mockRetestWriteRequests.set(idempotencyKey, { operation, fingerprint, response: clone(response) })
}

function findMockRetest(sheet: LabSheet, retestId: string, canViewCompletedSensitiveData: boolean) {
  for (const block of sheet.sampleBlocks) {
    const retest = block.retests.find((item) => item.id === retestId)
    if (!retest) continue
    if (block.inputs.completed && !canViewCompletedSensitiveData) {
      throw new Error('已完成样品需要验证后才能修改复样')
    }
    return { block, retest }
  }
  throw mockRetestHttpError(404, { code: 'SAMPLE_RETEST_NOT_FOUND', message: '未找到复样' })
}

function assertMockRetestActive(retest: SampleRetest) {
  if (retest.status !== 'ACTIVE') throw new Error('已作废的复样不能再修改')
}

function assertMockExactRetestVersion(retest: SampleRetest, baseUpdatedAt: string) {
  if (Date.parse(retest.updatedAt) !== Date.parse(baseUpdatedAt)) {
    throw new Error('该复样已被修改，请刷新后重试')
  }
}

function mockRetestConflict(
  code: 'SAMPLE_RETEST_INPUT_CONFLICT' | 'SAMPLE_RETEST_VERSION_CONFLICT',
  message: string,
  fields: string[],
  retest: SampleRetest
) {
  return {
    response: { status: 409, data: { code, message, fields, retest } },
    message
  }
}

function mockRetestHttpError(
  status: 403 | 404 | 422,
  data: {
    code: 'SAMPLE_RETEST_NOT_FOUND' | 'SAMPLE_RETEST_PARAMETER_SNAPSHOT_INVALID'
    message: string
  } | {
    message: string
    error: 'Forbidden'
    statusCode: 403
  },
  errorMessage = data.message
) {
  const error = new Error(errorMessage) as Error & {
    response: { status: number; data: typeof data }
  }
  error.response = { status, data }
  return error
}

function publicMockRetest(
  retest: SampleRetest,
  block: SampleBlock,
  sheet: LabSheet,
  canViewCompletedSensitiveData: boolean
): SampleRetest {
  const hidden = Boolean(block.inputs.completed && !canViewCompletedSensitiveData)
  const inputs: SampleRetestInput = { ...retest.inputs }
  const parameters = requireStoredMockRetestParameters(retest.parameterSnapshot, true)
  if (hidden) {
    for (const field of sampleRetestInputFields) {
      if (Object.prototype.hasOwnProperty.call(inputs, field)) inputs[field] = null
    }
  }
  const results: SampleRetestResult = calculateSampleResults(inputs, parameters)
  if (hidden) {
    for (const field of Object.keys(results) as Array<keyof SampleRetestResult>) results[field] = null
  }
  const response: SampleRetest = {
    ...retest,
    readonly: sheet.readonly || retest.status === 'VOID',
    sensitiveFieldsHidden: hidden,
    inputs,
    results,
    parameterSnapshot: hidden ? null : clone(retest.parameterSnapshot)
  }
  return clone(response)
}

function publicMockLabSheet(sheet: LabSheet, canViewCompletedSensitiveData: boolean): LabSheet {
  return clone({
    ...sheet,
    sampleBlocks: sheet.sampleBlocks.map((block) => ({
      ...block,
      retests: block.retests.map((retest) => publicMockRetest(
        retest,
        block,
        sheet,
        canViewCompletedSensitiveData
      ))
    }))
  })
}

export async function mockCreateSampleRetests(
  sheetId: string,
  payload: CreateSampleRetestsPayload,
  access = UNPROTECTED_SAMPLE_RETEST_ACCESS
) {
  const idempotencyKey = requireMockIdempotencyKey(payload.idempotencyKey)
  if (!Array.isArray(payload.sampleBlockIds) || payload.sampleBlockIds.length < 1 || payload.sampleBlockIds.length > 100) {
    throw new Error('请选择 1 至 100 个样品')
  }
  const sampleBlockIds = payload.sampleBlockIds.map((id) => {
    if (typeof id !== 'string' || !id.trim()) throw new Error('样品编号不能为空')
    return id.trim()
  })
  if (new Set(sampleBlockIds).size !== sampleBlockIds.length) throw new Error('样品选择不能重复')

  const sheet = findWritableMockSheet(sheetId)
  assertMockRetestWritePermission()
  const blocks = sampleBlockIds.map((id) => sheet.sampleBlocks.find((block) => block.id === id))
  if (blocks.some((block) => !block)) {
    throw mockRetestHttpError(404, { code: 'SAMPLE_RETEST_NOT_FOUND', message: '未找到样品' })
  }
  const canViewCompletedSensitiveData = canViewCompletedSampleData(access)
  if (!canViewCompletedSensitiveData && blocks.some((block) => block!.inputs.completed)) {
    throw new Error('已完成样品需要验证后才能创建复样')
  }

  const fingerprint = retestFingerprint('CREATE', sheetId, { sampleBlockIds, idempotencyKey })
  const duplicate = resolveMockRetestWrite<SampleRetest[]>(idempotencyKey, 'CREATE', fingerprint)
  if (duplicate) return delay(duplicate)

  const parameterSnapshot = normalizeMockRetestParameters(sheet.parameters)
  const created = blocks.map((block) => {
    const parent = block!
    const sequence = mockNextRetestSequenceByBlockId.get(parent.id)
      ?? (parent.retests.reduce((highest, retest) => Math.max(highest, retest.sequence), 0) + 1)
    mockNextRetestSequenceByBlockId.set(parent.id, sequence + 1)
    const inputs = createEmptyMockRetestInputs()
    const timestamp = nextMockRetestTimestamp()
    const retest: SampleRetest = {
      id: `mock-retest-${++mockRetestIdCounter}`,
      sampleBlockId: parent.id,
      sequence,
      status: 'ACTIVE',
      everFilled: false,
      readonly: false,
      sensitiveFieldsHidden: false,
      inputs,
      results: calculateSampleResults(inputs, parameterSnapshot),
      parameterSnapshot: clone(parameterSnapshot),
      voidReason: null,
      createdById: currentUser.id,
      updatedById: currentUser.id,
      voidedById: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      voidedAt: null
    }
    parent.retests.push(retest)
    return publicMockRetest(retest, parent, sheet, canViewCompletedSensitiveData)
  })
  recordMockRetestWrite(idempotencyKey, 'CREATE', fingerprint, created)
  return delay(created)
}

export async function mockSaveSampleRetest(
  sheetId: string,
  retestId: string,
  payload: SaveSampleRetestPayload,
  access = UNPROTECTED_SAMPLE_RETEST_ACCESS
) {
  const idempotencyKey = requireMockIdempotencyKey(payload.idempotencyKey)
  const changedFields = normalizeMockRetestInputs(payload.changedFields)
  const baseInputs = normalizeMockRetestInputs(payload.baseInputs)
  const baseUpdatedAt = requireMockBaseUpdatedAt(payload.baseUpdatedAt)
  const fingerprintPayload = {
    idempotencyKey,
    baseUpdatedAt,
    ...(payload.baseInputs === undefined ? {} : { baseInputs }),
    changedFields
  }
  const sheet = findWritableMockSheet(sheetId)
  assertMockRetestWritePermission()
  const canViewCompletedSensitiveData = canViewCompletedSampleData(access)
  const context = findMockRetest(sheet, retestId, canViewCompletedSensitiveData)
  const fingerprint = retestFingerprint('SAVE', sheetId, fingerprintPayload, retestId)
  const duplicate = resolveMockRetestWrite<SampleRetest>(idempotencyKey, 'SAVE', fingerprint)
  if (duplicate) return delay(duplicate)

  assertMockRetestActive(context.retest)
  const baseTime = Date.parse(baseUpdatedAt)
  const currentTime = Date.parse(context.retest.updatedAt)
  if (currentTime < baseTime) {
    const message = '复样版本时间与服务器不一致，请刷新后重试'
    throw mockRetestConflict(
      'SAMPLE_RETEST_VERSION_CONFLICT',
      message,
      Object.keys(changedFields),
      publicMockRetest(context.retest, context.block, sheet, canViewCompletedSensitiveData)
    )
  }
  if (currentTime > baseTime) {
    const conflicts = Object.keys(changedFields).filter((field) => (
      !Object.prototype.hasOwnProperty.call(baseInputs, field) ||
      (context.retest.inputs[field as keyof SampleRetestInput] ?? null) !==
        (baseInputs[field as keyof SampleRetestInput] ?? null)
    ))
    if (conflicts.length) {
      const message = '该复样已被另一台设备修改，请确认后再保存'
      throw mockRetestConflict(
        'SAMPLE_RETEST_INPUT_CONFLICT',
        message,
        conflicts,
        publicMockRetest(context.retest, context.block, sheet, canViewCompletedSensitiveData)
      )
    }
  }

  const nextInputs = { ...context.retest.inputs, ...changedFields }
  const parameters = requireStoredMockRetestParameters(context.retest.parameterSnapshot)
  context.retest.inputs = nextInputs
  context.retest.results = calculateSampleResults(nextInputs, parameters)
  context.retest.everFilled = context.retest.everFilled || hasRetestInput(nextInputs)
  context.retest.updatedById = currentUser.id
  context.retest.updatedAt = nextMockRetestTimestamp(context.retest.updatedAt)
  const response = publicMockRetest(context.retest, context.block, sheet, canViewCompletedSensitiveData)
  recordMockRetestWrite(idempotencyKey, 'SAVE', fingerprint, response)
  return delay(response)
}

export async function mockDeleteSampleRetest(
  sheetId: string,
  retestId: string,
  payload: DeleteSampleRetestPayload,
  access = UNPROTECTED_SAMPLE_RETEST_ACCESS
) {
  const idempotencyKey = requireMockIdempotencyKey(payload.idempotencyKey)
  const baseUpdatedAt = requireMockBaseUpdatedAt(payload.baseUpdatedAt)
  const fingerprint = retestFingerprint('DELETE', sheetId, { idempotencyKey, baseUpdatedAt }, retestId)
  const sheet = findWritableMockSheet(sheetId)
  assertMockRetestWritePermission()
  const duplicate = resolveMockRetestWrite<{ id: string; sampleBlockId: string; deleted: true }>(
    idempotencyKey, 'DELETE', fingerprint
  )
  if (duplicate) return delay(duplicate)

  const canViewCompletedSensitiveData = canViewCompletedSampleData(access)
  const context = findMockRetest(sheet, retestId, canViewCompletedSensitiveData)
  assertMockRetestActive(context.retest)
  assertMockExactRetestVersion(context.retest, baseUpdatedAt)
  if (context.retest.everFilled || hasRetestInput(context.retest.inputs)) {
    throw new Error('已录入数据的复样只能作废')
  }
  context.block.retests = context.block.retests.filter((item) => item.id !== retestId)
  const response = { id: retestId, sampleBlockId: context.block.id, deleted: true as const }
  recordMockRetestWrite(idempotencyKey, 'DELETE', fingerprint, response)
  return delay(response)
}

export async function mockVoidSampleRetest(
  sheetId: string,
  retestId: string,
  payload: VoidSampleRetestPayload,
  access = UNPROTECTED_SAMPLE_RETEST_ACCESS
) {
  const idempotencyKey = requireMockIdempotencyKey(payload.idempotencyKey)
  const baseUpdatedAt = requireMockBaseUpdatedAt(payload.baseUpdatedAt)
  if (payload.reason !== undefined && payload.reason !== null && typeof payload.reason !== 'string') {
    throw new Error('作废原因格式错误')
  }
  const reason = typeof payload.reason === 'string' ? payload.reason.trim() || null : null
  const fingerprint = retestFingerprint('VOID', sheetId, { idempotencyKey, baseUpdatedAt, reason }, retestId)
  const sheet = findWritableMockSheet(sheetId)
  assertMockRetestWritePermission()
  assertNoMismatchedMockRetestWrite(idempotencyKey, 'VOID', fingerprint)
  const canViewCompletedSensitiveData = canViewCompletedSampleData(access)
  const context = findMockRetest(sheet, retestId, canViewCompletedSensitiveData)
  const duplicate = resolveMockRetestWrite<SampleRetest>(idempotencyKey, 'VOID', fingerprint)
  if (duplicate) return delay(duplicate)

  assertMockRetestActive(context.retest)
  assertMockExactRetestVersion(context.retest, baseUpdatedAt)
  if (!context.retest.everFilled) throw new Error('未录入数据的复样可以直接删除')
  const timestamp = nextMockRetestTimestamp(context.retest.updatedAt)
  context.retest.status = 'VOID'
  context.retest.readonly = true
  context.retest.voidReason = reason
  context.retest.voidedAt = timestamp
  context.retest.voidedById = currentUser.id
  context.retest.updatedById = currentUser.id
  context.retest.updatedAt = timestamp
  const response = publicMockRetest(context.retest, context.block, sheet, canViewCompletedSensitiveData)
  recordMockRetestWrite(idempotencyKey, 'VOID', fingerprint, response)
  return delay(response)
}

function requireCompleteLabParameters(parameters: unknown): LabParameter {
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
    throw new Error('参数必须是有限数值')
  }
  return Object.keys(defaultLabParameters).reduce<LabParameter>((next, key) => {
    const value = (parameters as Record<string, unknown>)[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('参数必须是有限数值')
    }
    next[key as LabParameterKey] = value
    return next
  }, { ...defaultLabParameters })
}

function requireStoredMockRetestParameters(parameters: unknown, read = false): LabParameter {
  try {
    return requireCompleteLabParameters(parameters)
  } catch {
    const responseMessage = read ? '复样参数快照无效，无法读取' : '复样参数快照无效，无法保存'
    throw mockRetestHttpError(422, {
      code: 'SAMPLE_RETEST_PARAMETER_SNAPSHOT_INVALID',
      message: responseMessage
    }, '复样参数快照无效')
  }
}

export async function mockLabHistory() {
  return delay(Array.from(labSheets.values()).map((sheet) => ({ id: sheet.id, date: sheet.date, readonly: sheet.readonly })))
}

export async function mockCustomerSampleStats(startDate: string, endDate: string): Promise<CustomerSampleStatsReport> {
  const owner = currentDataOwnerId()
  const customerOptions = new Set(customers.filter((customer) => customer.frontendUserId === owner)
    .map((customer) => customer.name.trim()).filter(Boolean))
  const rows = new Map<string, CustomerSampleStats>()
  const sheets = [...labSheets.values()]
    .filter((sheet) => mockLabSheetOwnerById.get(sheet.id) === owner && sheet.date >= startDate && sheet.date <= endDate)
    .sort((a, b) => b.date.localeCompare(a.date))
  for (const sheet of sheets) {
    for (const { id, index, inputs } of [...sheet.sampleBlocks].sort((a, b) => a.index - b.index)) {
      const customer = getPayerCustomerName(inputs).trim()
      if (!customer || customer === '无信息') continue
      customerOptions.add(customer)
      if (!hasLabDetectionInput(inputs)) continue
      const row = rows.get(customer) ?? emptyCustomerSampleStats(customer)
      const status = incomePaymentStatuses.find((value) => value === inputs.paymentStatus) ?? '未选择'
      row.total += 1
      row.counts[status] += 1
      row.samples.push({
        id,
        date: sheet.date,
        sequence: inputs.sequence?.trim() || String(index).padStart(3, '0'),
        elements: inputs.elementNote?.trim() || '',
        amount: typeof inputs.price === 'number' && Number.isFinite(inputs.price) ? Number(inputs.price.toFixed(2)) : null,
        status
      })
      rows.set(customer, row)
    }
  }
  const sortNames = (left: string, right: string) => left.localeCompare(right, 'zh-CN')
  return {
    customerOptions: [...customerOptions].sort(sortNames),
    rows: [...rows.values()].sort((left, right) => sortNames(left.customer, right.customer))
  }
}

export async function mockSearchLabCustomerHistory(role: SampleCustomerRole, keyword: string, canViewHistory: boolean): Promise<CustomerSuggestions> {
  const query = keyword.trim().toLowerCase()
  const phoneQuery = /^[\d\s()+-]+$/.test(query)
  const queryPhone = phoneQuery ? query.replace(/\D/g, '') : ''
  if (query.length > 120 || (phoneQuery ? queryPhone.length < 4 : query.length < 2)) return { items: [], hasMore: false }
  const matches = new Map<string, { customer: Customer; rank: number; sameRole: boolean; date: string }>()
  const namesWithPhone = new Set<string>()
  const ownerId = currentDataOwnerId()
  const today = businessDateInBeijing()

  function collect(customer: Customer, sameRole = false, date = '') {
    const name = customer.name?.trim().toLowerCase()
    if (!name) return
    const phone = (customer.phone || '').replace(/\D/g, '')
    const phoneMatch = Boolean(queryPhone && phone.includes(queryPhone))
    if (!phoneMatch && ![name, customer.wechat, customer.wechatNickname].some((value) => value?.toLowerCase().includes(query))) return
    const rank = name === query || (phoneMatch && phone === queryPhone) ? 0 : name.startsWith(query) || phoneMatch ? 1 : 2
    const key = JSON.stringify([name, phone])
    const previous = matches.get(key)
    const usePrevious = previous && (previous.customer.id || (!customer.id && (
      Number(previous.sameRole) > Number(sameRole) || (previous.sameRole === sameRole && previous.date >= date)
    )))
    matches.set(key, {
      customer: usePrevious ? previous.customer : customer,
      rank: Math.min(rank, previous?.rank ?? rank),
      sameRole: sameRole || Boolean(previous?.sameRole),
      date: date > (previous?.date || '') ? date : previous?.date || ''
    })
    if (phone) namesWithPhone.add(name)
  }

  for (const customer of customers) {
    if (customer.frontendUserId === ownerId) collect(publicCustomer(customer))
  }
  for (const sheet of labSheets.values()) {
    if (mockLabSheetOwnerById.get(sheet.id) !== ownerId || (!canViewHistory && sheet.date !== today)) continue
    for (const { inputs } of sheet.sampleBlocks) {
      for (const [sourceRole, names, snapshots] of [
        ['payer', inputs.customerText, inputs.customers],
        ['recipient', inputs.recipientCustomerText, inputs.recipientCustomers]
      ] as const) {
        for (const customer of snapshots || []) collect({ ...customer, id: '', updatedAt: undefined }, role === sourceRole, sheet.date)
        for (const name of (names || '').split(/[、,\n]/)) collect({ id: '', name: name.trim() }, role === sourceRole, sheet.date)
      }
    }
  }
  const results = [...matches.values()]
    .filter(({ customer }) => /\d/.test(customer.phone || '') || !namesWithPhone.has(customer.name.trim().toLowerCase()))
    .sort((a, b) => a.rank - b.rank || Number(b.sameRole) - Number(a.sameRole) || b.date.localeCompare(a.date) ||
      (b.customer.updatedAt || '').localeCompare(a.customer.updatedAt || '') || a.customer.name.localeCompare(b.customer.name, 'zh-CN') ||
      (a.customer.phone || '').localeCompare(b.customer.phone || ''))
  return { items: results.slice(0, 8).map(({ customer }) => customer), hasMore: results.length > 8 }
}

export async function mockListLabSampleChangeRequests(filters: LabSampleChangeRequestFilters = {}): Promise<LabSampleChangeRequestSummary[]> {
  const rows = labSampleChangeRequests
    .filter((row) => (!filters.date || row.date === filters.date) && (!filters.status || row.status === filters.status))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map(mockLabSampleChangeSummary)
  return delay(rows)
}

export async function mockGetLabSampleChangeRequest(id: string): Promise<LabSampleChangeRequestDetail> {
  const request = labSampleChangeRequests.find((row) => row.id === id)
  if (!request) throw new Error('未找到修改申请')
  return delay(request)
}

export async function mockCreateLabSampleChangeRequest(payload: CreateLabSampleChangeRequestPayload): Promise<LabSampleChangeRequestSummary> {
  const located = findMockSampleBlock(payload.blockId)
  if (!located) throw new Error('未找到样品')
  const { sheet, block } = located
  if (sheet.date >= businessDateInBeijing()) throw new Error('仅支持申请修改历史日期样品')
  if (block.sensitiveFieldsHidden) throw new Error('当前样品数据不可见')
  if (!hasVisibleMockSampleInput(block.inputs)) throw new Error('样品无可修改数据')
  if (!payload.reason?.trim()) throw new Error('请填写申请原因')
  if (!block.updatedAt || payload.baseUpdatedAt !== block.updatedAt) throw new Error('样品已更新，请刷新后重新申请')
  if (labSampleChangeRequests.some((row) => row.blockId === block.id && row.status === 'PENDING')) {
    throw new Error('样品已有待处理修改申请')
  }

  const changes = validateMockChanges(payload.changes)
  const payerCustomers = changes.payerCustomer ? canonicalMockPayerCustomers(changes.payerCustomer.customerIds) : []
  if (changes.payerCustomer) {
    changes.payerCustomer.customerText = payerCustomers.map((customer) => customer.name).join('、')
  }
  const nextInputs = applyMockChanges(block.inputs, changes, payerCustomers)
  if (nextInputs.paymentStatus === '预存款' && (
    nextInputs.paymentStatus !== block.inputs.paymentStatus || nextInputs.price !== block.inputs.price || changes.prepaidMember
  )) {
    if (!nextInputs.prepaidMemberId || !nextInputs.prepaidMemberPhone || !(Number(nextInputs.price) > 0)) {
      throw new Error('请选择预存款会员并填写有效扣款金额')
    }
    const member = await mockLookupLabPrepaidMember(nextInputs.prepaidMemberPhone)
    if (member?.id !== nextInputs.prepaidMemberId) throw new Error('预存款会员与手机号不匹配，请重新选择')
  }
  if (!Object.keys(changes).length || !mockInputsDiffer(block.inputs, nextInputs, changes)) {
    throw new Error('请至少修改一项内容')
  }

  const now = new Date().toISOString()
  const detail: LabSampleChangeRequestDetail = {
    id: mockId('lab-sample-change-request'),
    date: sheet.date,
    blockId: block.id,
    blockIndex: block.index,
    sampleName: String(block.inputs.sampleNumber || ''),
    changedFieldLabels: Object.keys(changes).map((field) => labSampleChangeFieldLabels[field] || field),
    reason: payload.reason.trim(),
    status: 'PENDING',
    review: null,
    withdrawnAt: null,
    createdAt: now,
    updatedAt: now,
    sourceSnapshot: clone({
      inputs: block.inputs,
      results: block.results,
      parameterSnapshot: block.parameterSnapshot,
      updatedAt: block.updatedAt
    }),
    requestedChanges: clone(changes),
    previewResults: calculateSampleResults(nextInputs, block.parameterSnapshot),
    settlementEffects: []
  }
  labSampleChangeRequests = [detail, ...labSampleChangeRequests]
  return delay(mockLabSampleChangeSummary(detail))
}

export async function mockWithdrawLabSampleChangeRequest(id: string): Promise<LabSampleChangeRequestSummary> {
  const index = labSampleChangeRequests.findIndex((row) => row.id === id)
  if (index < 0 || labSampleChangeRequests[index].status !== 'PENDING') throw new Error('未找到待撤回的修改申请')
  const updatedAt = new Date().toISOString()
  const withdrawn = { ...labSampleChangeRequests[index], status: 'WITHDRAWN' as const, withdrawnAt: updatedAt, updatedAt }
  labSampleChangeRequests[index] = withdrawn
  return delay(mockLabSampleChangeSummary(withdrawn))
}

function findMockSampleBlock(blockId: string) {
  for (const sheet of labSheets.values()) {
    const block = sheet.sampleBlocks.find((item) => item.id === blockId)
    if (block) return { sheet, block }
  }
  return undefined
}

function mockLabSampleChangeSummary(row: LabSampleChangeRequestDetail): LabSampleChangeRequestSummary {
  const {
    sourceSnapshot: _sourceSnapshot,
    requestedChanges: _requestedChanges,
    previewResults: _previewResults,
    settlementEffects: _settlementEffects,
    actualResults: _actualResults,
    ...summary
  } = row
  return clone(summary)
}

function validateMockChanges(changes: LabSampleChangePatch): LabSampleChangePatch {
  const allowed = new Set(['sampleNumber', 'payerCustomer', 'price', 'paymentStatus', 'prepaidMember', 'elementNote', ...LAB_SAMPLE_CHANGE_RAW_FIELDS])
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || Object.keys(changes).some((field) => !allowed.has(field))) {
    throw new Error('修改内容无效')
  }
  const normalized: LabSampleChangePatch = {}
  for (const [field, value] of Object.entries(changes)) {
    if (field === 'sampleNumber' || field === 'elementNote') {
      if (typeof value !== 'string') throw new Error(`${field} 必须是文本`)
      normalized[field] = value.trim()
    } else if (field === 'paymentStatus') {
      const paymentStatus = typeof value === 'string' ? value.trim() : value
      if (typeof paymentStatus !== 'string' || !['已结款', '未结款', '月结款', '预存款', ''].includes(paymentStatus)) {
        throw new Error('付款状态无效')
      }
      normalized.paymentStatus = paymentStatus as NonNullable<LabSampleChangePatch['paymentStatus']>
    } else if (field === 'payerCustomer') {
      normalized.payerCustomer = normalizeMockPayer(value)
    } else if (field === 'prepaidMember') {
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some((key) => key !== 'memberId' && key !== 'phone') ||
        !('memberId' in value) || !('phone' in value) ||
        typeof value.memberId !== 'string' || !value.memberId.trim() || typeof value.phone !== 'string') {
        throw new Error('请选择有效的预存款会员')
      }
      normalized.prepaidMember = { memberId: value.memberId.trim(), phone: prepaidNormalizePhone(value.phone) }
    } else {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value))) {
        throw new Error(`${field} 必须是有限数字或空值`)
      }
      normalized[field as 'price'] = value
    }
  }
  return normalized
}

function normalizeMockPayer(value: unknown): NonNullable<LabSampleChangePatch['payerCustomer']> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('付款客户无效')
  const payer = value as Record<string, unknown>
  if (Object.keys(payer).some((field) => field !== 'customerIds' && field !== 'customerText') || !Array.isArray(payer.customerIds) || typeof payer.customerText !== 'string') {
    throw new Error('付款客户无效')
  }
  const customerIds = Array.from(new Set(payer.customerIds.map((id) => {
    if (typeof id !== 'string') throw new Error('付款客户无效')
    return id.trim()
  }).filter(Boolean)))
  return { customerIds, customerText: payer.customerText.trim() }
}

function canonicalMockPayerCustomers(customerIds: string[]) {
  const customerById = new Map(customers
    .filter((customer) => customer.frontendUserId === currentUser.id)
    .map((customer) => [customer.id, customer]))
  const canonical = customerIds.map((id) => customerById.get(id))
  if (canonical.some((customer) => !customer)) throw new Error('付款客户无效')
  return (canonical as StoredCustomer[]).map(publicCustomer) as NonNullable<LabSampleInput['customers']>
}

function applyMockChanges(inputs: LabSampleInput, changes: LabSampleChangePatch, payerCustomers: NonNullable<LabSampleInput['customers']>): LabSampleInput {
  const { payerCustomer, prepaidMember, ...scalarChanges } = changes
  const next = { ...clone(inputs), ...scalarChanges }
  if (prepaidMember) {
    if (next.paymentStatus !== '预存款') throw new Error('仅预存款费用状态可关联预存款会员')
    next.prepaidMemberId = prepaidMember.memberId
    next.prepaidMemberPhone = prepaidMember.phone
  } else if (changes.paymentStatus !== undefined && (inputs.paymentStatus !== '预存款' || next.paymentStatus !== '预存款')) {
    delete next.prepaidMemberId
    delete next.prepaidMemberPhone
  }
  if (payerCustomer) {
    next.customerId = payerCustomer.customerIds[0] || undefined
    next.customerIds = [...payerCustomer.customerIds]
    next.customers = clone(payerCustomers)
    next.customerText = payerCustomer.customerText
  }
  return next
}

function mockInputsDiffer(inputs: LabSampleInput, nextInputs: LabSampleInput, changes: LabSampleChangePatch) {
  if (changes.payerCustomer && JSON.stringify(mockPayerValue(inputs)) !== JSON.stringify(changes.payerCustomer)) return true
  if (changes.prepaidMember && (
    inputs.prepaidMemberId !== nextInputs.prepaidMemberId || inputs.prepaidMemberPhone !== nextInputs.prepaidMemberPhone
  )) return true
  return Object.keys(changes)
    .filter((field) => field !== 'payerCustomer' && field !== 'prepaidMember')
    .some((field) => mockNormalizedValue(field, inputs[field as keyof LabSampleInput]) !== mockNormalizedValue(field, nextInputs[field as keyof LabSampleInput]))
}

function mockPayerValue(inputs: LabSampleInput) {
  return {
    customerIds: Array.from(new Set((inputs.customerIds || []).map((id) => id.trim()).filter(Boolean))),
    customerText: typeof inputs.customerText === 'string' ? inputs.customerText.trim() : ''
  }
}

function mockNormalizedValue(field: string, value: unknown) {
  if (field === 'sampleNumber' || field === 'elementNote' || field === 'paymentStatus') return typeof value === 'string' ? value.trim() : ''
  return value === undefined ? null : value
}

function hasVisibleMockSampleInput(inputs: LabSampleInput) {
  return Object.entries(inputs)
    .filter(([field]) => field !== 'sequence' && field !== 'completed')
    .some(([, value]) => typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' ? value.trim() !== '' : Array.isArray(value) ? value.length > 0 : Boolean(value))
}

export async function mockSearchCustomers(keyword: string) {
  const query = keyword.trim().toLowerCase()
  const scopedCustomers = customers.filter((item) => item.frontendUserId === currentDataOwnerId())
  const data = query
    ? scopedCustomers.filter((item) => `${item.name}${item.phone || ''}${item.wechat || ''}${item.wechatNickname || ''}`.toLowerCase().includes(query))
    : scopedCustomers
  return delay(data.map(publicCustomer))
}

export async function mockCreateCustomer(payload: CustomerPayload) {
  const customerName = payload.name?.trim() || payload.phone?.trim() || payload.wechat?.trim() || payload.wechatNickname?.trim()
  if (!customerName) throw new Error('请至少填写一项客户信息')
  const customer: StoredCustomer = {
    id: `c-${Date.now()}`,
    frontendUserId: currentDataOwnerId(),
    name: customerName,
    phone: payload.phone?.trim() || undefined,
    wechat: payload.wechat?.trim() || undefined,
    wechatNickname: payload.wechatNickname?.trim() || undefined,
    note: payload.note?.trim() || undefined
  }
  customers.unshift(customer)
  return delay(publicCustomer(customer))
}

export async function mockDeleteCustomer(id: string) {
  const customer = customers.find((item) => item.id === id && item.frontendUserId === currentDataOwnerId())
  if (!customer) throw new Error('客户信息不存在')
  customers = customers.filter((item) => item !== customer)
  return delay({ id })
}

function publicCustomer({ frontendUserId: _frontendUserId, ...customer }: StoredCustomer): Customer {
  return customer
}

function mockBlacklistDto(record: MockBlacklistRecord): BlacklistRecord {
  const { uploadedById, ...publicRecord } = record
  return { ...publicRecord, canManage: uploadedById === currentUser.id }
}

export async function mockSearchBlacklist(keyword = '') {
  const query = keyword.trim().toLowerCase()
  const data = query
    ? blacklist.filter((item) => `${item.phone || ''}${item.wechat || ''}${item.wechatNickname || ''}${item.other || ''}${item.note || ''}`.toLowerCase().includes(query))
    : blacklist
  return delay(data.map(mockBlacklistDto))
}

export async function mockCheckBlacklist(keyword: string): Promise<BlacklistCheckResult> {
  const normalized = keyword.trim().toLowerCase()
  if (!normalized) return delay({ hit: false, records: [] })
  const tokens = normalized
    .split(/[\s,，、\n:：]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
  const records = blacklist.filter((item) => {
    const haystack = `${item.phone || ''} ${item.wechat || ''} ${item.wechatNickname || ''} ${item.other || ''} ${item.note || ''}`.toLowerCase()
    return tokens.some((token) => haystack.includes(token))
  })
  return delay({ hit: records.length > 0, records: records.map(mockBlacklistDto) })
}

export async function mockCreateBlacklist(payload: BlacklistPayload) {
  const record: MockBlacklistRecord = {
    id: `b-${Date.now()}`,
    uploadedAt: dayjs().toISOString(),
    uploadedBy: currentUser.username,
    uploadedById: currentUser.id,
    phone: payload.phone,
    wechat: payload.wechat,
    wechatNickname: payload.wechatNickname,
    amount: payload.amount ?? undefined,
    images: payload.images,
    other: payload.other,
    note: payload.note
  }
  blacklist = [record, ...blacklist]
  return delay(mockBlacklistDto(record))
}

export async function mockDeleteBlacklist(id: string) {
  const record = blacklist.find((item) => item.id === id)
  if (!record) throw new Error('黑名单记录不存在')
  if (record.uploadedById !== currentUser.id) {
    throw new Error('只能删除自己上传的黑名单')
  }
  blacklist = blacklist.filter((item) => item.id !== id)
  return delay(mockBlacklistDto(record))
}

export async function mockUpdateBlacklist(id: string, payload: BlacklistPayload) {
  const index = blacklist.findIndex((item) => item.id === id)
  if (index < 0) throw new Error('黑名单记录不存在')
  if (blacklist[index].uploadedById !== currentUser.id) {
    throw new Error('只能补充自己上传的黑名单')
  }
  const record: MockBlacklistRecord = {
    ...blacklist[index],
    phone: payload.phone?.trim() || undefined,
    wechat: payload.wechat?.trim() || undefined,
    wechatNickname: payload.wechatNickname?.trim() || undefined,
    amount: payload.amount ?? undefined,
    images: payload.images || [],
    other: payload.other?.trim() || undefined,
    note: payload.note?.trim() || undefined
  }
  blacklist[index] = record
  return delay(mockBlacklistDto(record))
}

export async function mockFinanceByMonth(month: string) {
  return delay(financeEntries.filter((item) => item.paymentDate.startsWith(month)))
}

export async function mockCreateFinance(payload: FinancePayload) {
  const screenshotUrls = payload.screenshotUrls?.length ? payload.screenshotUrls : payload.screenshotUrl ? [payload.screenshotUrl] : []
  const entry: FinanceEntry = {
    id: `f-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    ...payload,
    screenshotUrl: screenshotUrls[0] || '',
    screenshotUrls
  }
  financeEntries = [entry, ...financeEntries]
  return delay(entry)
}

export async function mockFinanceMonths() {
  const months = Array.from(new Set(financeEntries.map((item) => item.paymentDate.slice(0, 7))))
  return delay(months.sort().reverse())
}

export async function mockMedicineItems(itemIds?: string[]): Promise<MedicineInventoryItem[]> {
  const selectedIds = new Set(itemIds || [])
  return delay(medicineInventoryItems.filter((item) =>
    item.frontendUserId === currentUser.id && (!selectedIds.size || selectedIds.has(item.id))
  ))
}

export async function mockMedicineCommonNames(): Promise<MedicineCommonName[]> {
  return delay(readMedicineCommonNames().filter((item) => item.frontendUserId === currentUser.id).sort((left, right) => left.name.localeCompare(right.name, 'zh-CN')))
}

export async function mockCreateMedicineCommonName(nameInput: string): Promise<MedicineCommonName> {
  const name = nameInput.trim()
  if (!name) throw new Error('请填写常用药品名称')

  const names = readMedicineCommonNames()
  const normalizedName = name.toLocaleLowerCase()
  const existing = names.find((item) => item.frontendUserId === currentUser.id && item.name.toLocaleLowerCase() === normalizedName)
  if (existing) return delay(existing)

  const timestamp = new Date().toISOString()
  const entry: MedicineCommonName = {
    id: mockId('medicine-common'),
    frontendUserId: currentUser.id,
    name,
    createdAt: timestamp,
    updatedAt: timestamp
  }
  saveMedicineCommonNames([...names, entry])
  return delay(entry)
}

export async function mockDeleteMedicineCommonName(id: string): Promise<void> {
  const names = readMedicineCommonNames()
  const entry = names.find((item) => item.id === id && item.frontendUserId === currentUser.id)
  if (!entry) throw new Error('未找到当前账号的常用药品名称')
  saveMedicineCommonNames(names.filter((item) => item.id !== id))
  await delay(undefined)
}

export async function mockMedicineMovements(kind: MedicineMovementKind, query: MedicineMovementQuery = {}): Promise<MedicineInventoryMovement[]> {
  const expectedTypes = kind === 'inbound' ? ['INBOUND', 'CORRECTION_OUT'] : ['OUTBOUND', 'CORRECTION_IN']
  const selectedItemIds = new Set(query.medicineItemIds || [])
  return delay(medicineInventoryMovements.filter((movement) =>
    movement.frontendUserId === currentUser.id &&
    expectedTypes.includes(movement.type) &&
    (!selectedItemIds.size || selectedItemIds.has(movement.medicineItemId)) &&
    (!query.startDate || movement.occurredOn >= query.startDate) &&
    (!query.endDate || movement.occurredOn <= query.endDate)
  ).sort((left, right) => right.createdAt.localeCompare(left.createdAt)))
}

export async function mockCreateMedicineInbound(payload: CreateMedicineInboundPayload): Promise<MedicineInventoryMutationResponse> {
  const name = payload.name.trim()
  if (!name) throw new Error('请填写药品名称')
  const unit = payload.unit
  const quantity = validatedMedicineQuantity(unit, payload.quantity)
  const now = new Date().toISOString()
  const currentIndex = medicineInventoryItems.findIndex((item) =>
    item.frontendUserId === currentUser.id && item.unit === unit && item.name.toLocaleLowerCase() === name.toLocaleLowerCase()
  )
  const item: MedicineInventoryItem = currentIndex >= 0
    ? { ...medicineInventoryItems[currentIndex], currentQuantity: medicineInventoryItems[currentIndex].currentQuantity + quantity, updatedAt: now }
    : {
        id: mockId('medicine-item'),
        frontendUserId: currentUser.id,
        name,
        unit,
        unitLabel: medicineUnitLabel(unit),
        currentQuantity: quantity,
        createdAt: now,
        updatedAt: now
      }
  if (currentIndex >= 0) medicineInventoryItems[currentIndex] = item
  else medicineInventoryItems = [...medicineInventoryItems, item]

  const movement = createMedicineMovement(item, 'INBOUND', payload.occurredOn, quantity, payload.remark)
  medicineInventoryMovements = [movement, ...medicineInventoryMovements]
  return delay({ item, movement })
}

export async function mockCreateMedicineOutbound(payload: CreateMedicineOutboundPayload): Promise<MedicineInventoryMutationResponse> {
  const itemIndex = medicineInventoryItems.findIndex((item) => item.id === payload.medicineItemId && item.frontendUserId === currentUser.id)
  if (itemIndex < 0) throw new Error('未找到当前账号的药品库存')
  const item = medicineInventoryItems[itemIndex]
  const quantity = validatedMedicineQuantity(item.unit, payload.quantity)
  if (item.currentQuantity < quantity) throw new Error('库存不足')
  const updatedItem = { ...item, currentQuantity: item.currentQuantity - quantity, updatedAt: new Date().toISOString() }
  medicineInventoryItems[itemIndex] = updatedItem
  const movement = createMedicineMovement(updatedItem, 'OUTBOUND', payload.occurredOn, quantity, payload.remark)
  medicineInventoryMovements = [movement, ...medicineInventoryMovements]
  return delay({ item: updatedItem, movement })
}

function createMedicineMovement(
  item: MedicineInventoryItem,
  type: MedicineInventoryMovement['type'],
  occurredOn: string,
  quantity: number,
  remark?: string
): MedicineInventoryMovement {
  return {
    id: mockId('medicine-movement'),
    frontendUserId: currentUser.id,
    medicineItemId: item.id,
    type,
    occurredOn,
    quantity,
    nameSnapshot: item.name,
    unitSnapshot: item.unit,
    unitLabel: item.unitLabel,
    remark: remark?.trim() || null,
    correctionOfId: null,
    createdAt: new Date().toISOString()
  }
}

function validatedMedicineQuantity(unit: MedicineUnit, input: CreateMedicineInboundPayload['quantity']) {
  const validation = validateMedicineQuantity(unit, input)
  if (!validation.ok) throw new Error(validation.message)
  return Number(validation.value)
}

function medicineUnitLabel(unit: MedicineUnit) {
  return medicineUnitOptions.find((option) => option.value === unit)?.label || unit
}

function readMedicineCommonNames(): MedicineCommonName[] {
  const storage = medicineCommonNameStorage()
  if (!storage) return medicineCommonNames
  try {
    const raw = storage.getItem(MEDICINE_COMMON_NAME_STORAGE_KEY)
    if (!raw) return medicineCommonNames
    const parsed: unknown = JSON.parse(raw)
    const names = Array.isArray(parsed)
      ? parsed.filter((item): item is MedicineCommonName => Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.frontendUserId === 'string' && typeof item.name === 'string'))
      : []
    medicineCommonNames = names
    return names
  } catch {
    return medicineCommonNames
  }
}

function saveMedicineCommonNames(names: MedicineCommonName[]) {
  medicineCommonNames = names
  try {
    medicineCommonNameStorage()?.setItem(MEDICINE_COMMON_NAME_STORAGE_KEY, JSON.stringify(names))
  } catch {
    // The in-memory copy keeps local demo mode usable when browser storage is unavailable.
  }
}

function medicineCommonNameStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function mockId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function datesBetween(startDate: string, endDate: string) {
  const dates: string[] = []
  let cursor = dayjs(startDate)
  const end = dayjs(endDate)
  while (cursor.isBefore(end) || cursor.isSame(end, 'day')) {
    dates.push(cursor.format('YYYY-MM-DD'))
    cursor = cursor.add(1, 'day')
  }
  return dates
}

export async function mockSampleDetectionReport(range: DateRange): Promise<SampleDetectionReport> {
  const { startDate, endDate } = getReportRange(range.mode, range.date || todayInBeijing(), range.startDate, range.endDate)
  const dates = datesBetween(startDate, endDate)
  const incomeReport = summarizeIncomeRows(
    startDate.slice(0, 7),
    dates.map((date) => summarizeIncomeSheet(ensureSheet(date))),
    listMockSharedPrepaidIncomeRecharges(getMockSharedPrepaidOwnerId(currentUser), startDate, endDate),
    new Set(dates)
  )
  const rows = incomeReport.rows
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => ({
      date: row.date,
      sampleCount: row.sampleCount,
      totalPrice: row.totalAmount,
      statusSummaries: row.statusSummaries
    }))
  const totalSamples = incomeReport.totalSamples
  const totalPrice = incomeReport.totalAmount
  return delay({
    summary: {
      totalSamples,
      totalPrice,
      averageSamples: rows.length ? Number((totalSamples / rows.length).toFixed(2)) : 0,
      averagePrice: rows.length ? Number((totalPrice / rows.length).toFixed(2)) : 0,
      statusSummaries: incomeReport.statusSummaries
    },
    rows
  })
}

function classifyFinanceItem(item: string) {
  return financeCategoryRules.find((rule) => rule.name !== '其他' && rule.keywords.some((keyword) => item.includes(keyword))) || financeCategoryRules.at(-1)!
}

export async function mockFinanceReport(range: DateRange): Promise<FinanceReport> {
  const { startDate, endDate } = getReportRange(range.mode, range.date || todayInBeijing(), range.startDate, range.endDate)
  const dates = datesBetween(startDate, endDate)
  const entries = financeEntries.filter((item) => item.paymentDate >= startDate && item.paymentDate <= endDate)
  const rows = dates.map((date) => {
    const dayEntries = entries.filter((item) => item.paymentDate === date)
    const amount = dayEntries.reduce((sum, item) => sum + item.amount, 0)
    const mainCategory = dayEntries.length ? classifyFinanceItem(dayEntries[0].item).name : '无'
    return { date, amount, count: dayEntries.length, mainCategory }
  })
  const categoryMap = new Map<string, { amount: number; count: number; color: string }>()
  for (const entry of entries) {
    const category = classifyFinanceItem(entry.item)
    const current = categoryMap.get(category.name) || { amount: 0, count: 0, color: category.color }
    current.amount += entry.amount
    current.count += 1
    categoryMap.set(category.name, current)
  }
  const categories = Array.from(categoryMap.entries()).map(([category, value]) => ({ category, ...value }))
  const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0)
  const totalCount = rows.reduce((sum, row) => sum + row.count, 0)
  const highest = rows.reduce((max, row) => (row.amount > max.amount ? row : max), { date: '无', amount: 0, count: 0, mainCategory: '无' })
  return delay({
    summary: {
      totalAmount,
      totalCount,
      averageAmount: rows.length ? Number((totalAmount / rows.length).toFixed(2)) : 0,
      highestExpenseDay: highest.date
    },
    rows,
    categories
  })
}

export async function mockFinanceCategories() {
  return delay(financeCategoryRules)
}

export async function mockUploadImages(files: File[]) {
  const urls = await Promise.all(files.map((file) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })))
  return delay(urls)
}
