<template>
  <el-config-provider :locale="zhCn">
    <router-view />
    <AccessGuardDialog />
    <AccessGuardSettingsDialog />
    <PwaPrompts />
  </el-config-provider>
</template>

<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import AccessGuardDialog from '@/components/access/AccessGuardDialog.vue'
import AccessGuardSettingsDialog from '@/components/access/AccessGuardSettingsDialog.vue'
import PwaPrompts from '@/components/pwa/PwaPrompts.vue'
</script>
