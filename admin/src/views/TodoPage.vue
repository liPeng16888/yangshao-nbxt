<template>
  <div class="page">
    <section class="panel todo-tabs">
      <div class="panel__header"><strong>待办事项</strong></div>
      <el-tabs v-model="activeTodoType">
        <el-tab-pane label="样品修改申请" name="sampleChanges">
          <LabSampleChangeRequestsPanel v-if="activeTodoType === 'sampleChanges'" :request-id="requestId" />
        </el-tab-pane>
        <el-tab-pane label="删除申请" name="deletions">
          <FinanceDeletionRequestsPanel v-if="activeTodoType === 'deletions'" />
        </el-tab-pane>
      </el-tabs>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import FinanceDeletionRequestsPanel from '../components/todos/FinanceDeletionRequestsPanel.vue'
import LabSampleChangeRequestsPanel from '../components/todos/LabSampleChangeRequestsPanel.vue'

const route = useRoute()
const requestId = computed(() => {
  const id = route?.query.requestId
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : undefined
})
const activeTodoType = ref<'sampleChanges' | 'deletions'>('sampleChanges')
watch(requestId, id => { if (id) activeTodoType.value = 'sampleChanges' })
</script>

<style scoped>
.todo-tabs { overflow: visible; }
.todo-tabs :deep(.el-tabs__header) { padding: 0 18px; }
.todo-tabs :deep(.el-tabs__content) { overflow: visible; }
.todo-tabs :deep(.page) { padding: 0; }
.todo-tabs :deep(.panel) { box-shadow: none; }
</style>
