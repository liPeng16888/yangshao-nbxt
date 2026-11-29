import { computed, onScopeDispose, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useLabSheetStore } from '@/stores/labSheet'
import type { LabParameter } from '@/types/labSheet'

export function useCoefficientApplication(
  getChanges: () => Partial<LabParameter> | null,
  invalidMessage = '请填写有效的空白和系数'
) {
  const labStore = useLabSheetStore()
  const dialogVisible = ref(false)
  const dialogKey = ref(0)
  const opening = ref(false)
  const applying = ref(false)
  const applicationPending = computed(() => applying.value || labStore.applyingParameters)
  const applicationLoading = computed(() => opening.value || labStore.loading || applicationPending.value)
  const sampleIndices = computed(() => labStore.sampleBlocks.map((block) => block.index).sort((a, b) => a - b))
  let active = true
  let requestedSheet = false

  onScopeDispose(() => {
    active = false
    if (requestedSheet) labStore.disconnectRealtime()
  })

  async function openApplicationDialog() {
    if (dialogVisible.value || applicationLoading.value) return
    if (!getChanges()) {
      ElMessage.warning(invalidMessage)
      return
    }
    requestedSheet = true
    opening.value = true
    try {
      const loaded = await labStore.loadCurrentSheet()
      if (!active || !loaded) return
      if (!sampleIndices.value.length) {
        ElMessage.warning('当天暂无可应用的样品')
        return
      }
      dialogVisible.value = true
    } catch {
      if (active) ElMessage.error('当天样品加载失败，请稍后重试')
    } finally {
      opening.value = false
    }
  }

  async function handleApplyParameters(startIndex: number) {
    if (!active || !dialogVisible.value || applicationPending.value) return
    const changes = getChanges()
    if (!changes) {
      ElMessage.warning(invalidMessage)
      return
    }
    const current = labStore.currentParameters
    if (!current) return
    applying.value = true
    try {
      const applied = await labStore.applyParametersFromIndex({ ...current, ...changes }, startIndex)
      if (!active) return
      if (!applied) {
        ElMessage.error('应用系数前的数据保存失败，请处理后重试')
        return
      }
      dialogVisible.value = false
      ElMessage.success(`已从样品 ${String(startIndex).padStart(3, '0')} 开始应用新参数`)
    } catch (error) {
      if (!active) return
      if (isMissingStartBoundaryError(error)) await refreshMissingBoundary()
      else ElMessage.error('应用系数失败，请稍后重试')
    } finally {
      applying.value = false
    }
  }

  async function refreshMissingBoundary() {
    const loaded = await labStore.loadCurrentSheet().catch(() => false)
    if (!active) return
    dialogKey.value += 1
    if (!loaded) {
      ElMessage.error('起始样品已不存在，但当天数据刷新失败，请稍后重试')
    } else if (!sampleIndices.value.length) {
      dialogVisible.value = false
      ElMessage.warning('当天暂无可应用的样品')
    } else {
      ElMessage.error('起始样品已不存在，已刷新当天数据，请重新选择')
    }
  }

  function closeApplicationDialog() {
    if (!applicationPending.value) dialogVisible.value = false
  }

  return {
    dialogVisible,
    dialogKey,
    sampleIndices,
    applicationLoading,
    applicationPending,
    openApplicationDialog,
    handleApplyParameters,
    closeApplicationDialog
  }
}

function isMissingStartBoundaryError(error: unknown) {
  const raw = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message
  const message = raw && typeof raw === 'object' && 'message' in raw ? raw.message : raw
  return typeof message === 'string' && message.includes('起始样品不存在')
}
