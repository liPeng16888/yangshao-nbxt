<template>
  <div class="coefficient-calculation-shell">
    <CoefficientCalculationDesktopView v-if="!isMobileLayout" :calculation="calculation" :disabled="!editorReady" :application-loading="applicationLoading" @open-application="openApplicationDialog" />
    <MobileCoefficientCalculation v-else :calculation="calculation" :disabled="!editorReady" :application-loading="applicationLoading" @open-application="openApplicationDialog" />
    <section class="panel coefficient-draft-panel">
      <CalculationDraftStatus :status="draft.status.value" :updated-at="draft.updatedAt.value" :conflict="draft.conflict.value" @retry="draft.retry" @use-server="draft.useServerVersion" @overwrite="confirmOverwrite" />
    </section>
    <CoefficientApplicationDialog :key="dialogKey" :visible="dialogVisible" :sample-indices="sampleIndices" :loading="applicationPending" :mobile="isMobileLayout" @cancel="closeApplicationDialog" @confirm="handleApplyParameters" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch, type WatchStopHandle } from 'vue'
import { ElMessageBox } from 'element-plus'
import CalculationDraftStatus from '@/components/calculation/CalculationDraftStatus.vue'
import CoefficientApplicationDialog from '@/components/lab-sheet/CoefficientApplicationDialog.vue'
import CoefficientCalculationDesktopView from './CoefficientCalculationDesktopView.vue'
import MobileCoefficientCalculation from './MobileCoefficientCalculation.vue'
import { useCalculationDraft, type CalculationDraftAdapter } from '@/composables/useCalculationDraft'
import { migrateLegacyCoefficientDraft, normalizeCoefficientDraft, useCoefficientCalculation } from '@/composables/useCoefficientCalculation'
import { useMobileLayout } from '@/composables/useMobileLayout'
import { useCoefficientApplication } from '@/composables/useCoefficientApplication'
import type { CoefficientDraftPayload } from '@/types/calculationDraft'

const props = defineProps<{ accountId: string }>()
const { isMobileLayout } = useMobileLayout()
const calculation = useCoefficientCalculation()
const editorReady = ref(false)
const {
  dialogKey, dialogVisible, sampleIndices, applicationLoading, applicationPending,
  openApplicationDialog, closeApplicationDialog, handleApplyParameters
} = useCoefficientApplication(() => calculation.parameters)
let ignoredAppliedSnapshot: CoefficientDraftPayload | null = null
let stopDraftWatcher: WatchStopHandle | null = null
let unmounted = false

const adapter: CalculationDraftAdapter<CoefficientDraftPayload> = {
  kind: 'coefficient',
  legacyStorageKey: `ys_coefficient_calculation_inputs:${props.accountId}`,
  cacheStorageKey: `ys_calculation_draft_cache:coefficient:${props.accountId}`,
  defaults: calculation.snapshot,
  normalize: normalizeCoefficientDraft,
  migrateLegacy: migrateLegacyCoefficientDraft,
  snapshot: calculation.snapshot,
  apply(payload) {
    const normalized = normalizeCoefficientDraft(payload)
    calculation.apply(normalized)
    ignoredAppliedSnapshot = normalized
  }
}
const draft = useCalculationDraft<CoefficientDraftPayload>(adapter)
if (draft.status.value !== 'loading') {
  editorReady.value = true
  installDraftWatcher()
}

onMounted(async () => {
  try { await draft.load() } finally {
    if (unmounted) return
    ignoredAppliedSnapshot = null
    editorReady.value = true
    installDraftWatcher()
  }
})

onUnmounted(() => {
  unmounted = true
  stopDraftWatcher?.()
})

async function confirmOverwrite() {
  try {
    await ElMessageBox.confirm('覆盖后将用当前输入替换服务器上的更新，是否继续？', '确认覆盖服务器版本', { type: 'warning', confirmButtonText: '确认覆盖', cancelButtonText: '保留当前冲突' })
    await draft.overwriteServerVersion()
  } catch { /* cancellation intentionally keeps the conflict */ }
}

function installDraftWatcher() {
  if (stopDraftWatcher) return
  stopDraftWatcher = watch(
    [calculation.parameters, calculation.standardRows, calculation.calculationRows, calculation.standardAddCount, calculation.calculationAddCount],
    () => {
      let current: CoefficientDraftPayload
      try {
        current = calculation.snapshot()
      } catch {
        ignoredAppliedSnapshot = null
        draft.scheduleSave()
        return
      }
      if (ignoredAppliedSnapshot && equalDraft(current, ignoredAppliedSnapshot)) {
        ignoredAppliedSnapshot = null
        return
      }
      ignoredAppliedSnapshot = null
      draft.scheduleSave()
    },
    { deep: true }
  )
}
function equalDraft(left: CoefficientDraftPayload, right: CoefficientDraftPayload) { return JSON.stringify(left) === JSON.stringify(right) }
</script>

<style scoped lang="scss">
.coefficient-calculation-shell { display: grid; min-width: 0; gap: 10px; }
.coefficient-draft-panel { min-width: 0; padding-block: 10px; }
</style>
