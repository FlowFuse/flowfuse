<template>
    <DatabaseForm :error="error" :submitting="submitting" @submit="onSubmit" />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import DatabaseForm from '@/components/DatabaseForm.vue'
import usePermissions from '@/composables/Permissions.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

const router = useRouter()
const { hasPermission } = usePermissions()
const timeseriesStore = useDataFarmTimeseriesStore()

const error = ref('')
const submitting = ref(false)

async function onSubmit ({ name }: { name: string }) {
    submitting.value = true
    error.value = ''
    try {
        await timeseriesStore.createDatabase(name || undefined)
        router.push({ name: 'team-timeseries' })
    } catch (err) {
        error.value = (err as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Failed to create the database'
    } finally {
        submitting.value = false
    }
}

onMounted(() => {
    if (!hasPermission('team:timeseries:create')) router.replace({ name: 'team-timeseries' })
})
</script>
