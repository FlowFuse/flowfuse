<template>
    <DatabaseChooser :options="options" />
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'

import DatabaseChooser, { type DatabaseOption } from '@/components/DatabaseChooser.vue'
import usePermissions from '@/composables/Permissions.js'

const router = useRouter()
const { hasPermission } = usePermissions()

const options: DatabaseOption[] = [{
    title: 'Managed Time-Series',
    content: ['Time-series database for sensor readings and metrics, run by FlowFuse'],
    to: { name: 'team-timeseries-create' }
}]

onMounted(() => {
    if (!hasPermission('team:timeseries:create')) router.replace({ name: 'team-timeseries' })
})
</script>
