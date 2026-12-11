<template>
    <div v-if="database" class="space-y-6" data-el="timeseries-overview">
        <h2 class="text-xl">{{ database.name }}</h2>
        <ff-loading v-if="progress" :message="progress" />

        <div v-else-if="database.state === 'suspended'" class="ff-page-banner justify-between! gap-4" data-el="timeseries-suspended">
            <p>
                {{ suspendedMessage }}
                <template v-if="database.stateDetail === 'trial_ended' && !canEdit">A team owner can resume it.</template>
            </p>
            <ff-button v-if="canResume" kind="secondary" size="small" data-action="resume-database" :disabled="resuming" @click="resume">Resume</ff-button>
        </div>

        <div v-else-if="database.state === 'error'" class="ff-page-banner" data-el="timeseries-error">
            <p>The database has an error: {{ database.stateDetail }}</p>
        </div>

        <div v-else-if="serverMessage" class="ff-page-banner" data-el="timeseries-server-down">
            <p>{{ serverMessage }}</p>
        </div>
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'

import usePermissions from '@/composables/Permissions.js'
import Alerts from '@/services/alerts.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

defineOptions({ name: 'TimeSeriesOverview' })

const timeseriesStore = useDataFarmTimeseriesStore()
const { database } = storeToRefs(timeseriesStore)
const { hasPermission } = usePermissions()

const resuming = ref(false)

const suspendedMessages = {
    team_suspended: 'This team is suspended, so the database is stopped. It will start again when the team is reactivated.',
    trial_ended: 'Your trial has ended, so the database is stopped.'
}

const canEdit = computed(() => hasPermission('team:timeseries:edit'))
const canResume = computed(() => canEdit.value && database.value?.stateDetail === 'trial_ended')
const suspendedMessage = computed(() => suspendedMessages[database.value?.stateDetail])

const serverMessages = {
    starting: 'The database server is starting. Instances and devices can write and query once it is running.',
    stopped: 'The database server is not running, so instances and devices cannot write or query. Contact your administrator if it does not come back.',
    error: 'The database server is not running, so instances and devices cannot write or query. Contact your administrator if it does not come back.'
}

const serverMessage = computed(() => database.value?.state === 'ready' ? serverMessages[database.value.status] : null)

const progress = computed(() => {
    if (database.value?.state === 'provisioning') {
        if (database.value.stateDetail === 'Resuming') return 'Resuming your database...'
        if (database.value.stateDetail === 'Recreating after restart') return 'Restarting your database...'
        if (database.value.stateDetail === 'Rotating credentials') return 'Rotating credentials...'
        return 'Setting up your database...'
    }
    if (database.value?.state === 'deleting') return 'Deleting your database...'
    return null
})

async function resume () {
    resuming.value = true
    try {
        await timeseriesStore.resumeDatabase()
    } catch (err) {
        Alerts.emit(err.response?.data?.error || 'Failed to resume the database.', 'warning')
    } finally {
        resuming.value = false
    }
}
</script>
