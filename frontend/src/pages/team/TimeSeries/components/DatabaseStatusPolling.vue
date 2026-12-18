<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { onUnmounted, watch } from 'vue'

import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'
import { createPollTimer } from '@/utils/timers'

defineOptions({ name: 'DatabaseStatusPolling' })

const timeseriesStore = useDataFarmTimeseriesStore()
const { database } = storeToRefs(timeseriesStore)

async function poll () {
    pollTimer.pause()
    await timeseriesStore.loadDatabase().catch(() => {})
    pollTimer.resume()
}

const pollTimer = createPollTimer(poll, 10000, false)

watch(() => database.value?.state, (state) => {
    if (state === 'provisioning' || state === 'deleting') {
        pollTimer.start()
    } else {
        pollTimer.stop()
    }
}, { immediate: true })

onUnmounted(() => pollTimer.stop())
</script>

<!-- eslint-disable-next-line vue/valid-template-root -->
<template />
