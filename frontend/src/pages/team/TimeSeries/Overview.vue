<template>
    <div v-if="database" class="space-y-6" data-el="timeseries-overview">
        <h2 class="text-xl">{{ database.name }}</h2>
        <ff-loading v-if="progress" :message="progress" />
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'

import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

defineOptions({ name: 'TimeSeriesOverview' })

const { database } = storeToRefs(useDataFarmTimeseriesStore())

const progress = computed(() => {
    if (database.value?.state === 'provisioning') {
        return database.value.stateDetail === 'Resuming' ? 'Resuming your database...' : 'Setting up your database...'
    }
    if (database.value?.state === 'deleting') return 'Deleting your database...'
    return null
})
</script>
