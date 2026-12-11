<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Time-Series" :tabs="database ? tabs : undefined">
                <template #context>
                    Manage your team's time-series database for sensor readings, metrics and other timestamped data.
                </template>
                <template v-if="badge" #status>
                    <StatusBadge :status="badge.status" :text="badge.text" data-el="timeseries-status" />
                </template>
            </ff-page-header>
        </template>

        <div id="team-timeseries" class="h-full">
            <FeatureUnavailableState
                v-if="!featureAvailable"
                :enabled-for-platform="featuresCheck.isTimeseriesFeatureEnabledForPlatform"
                :enabled-for-team="featuresCheck.isTimeseriesFeatureEnabledForTeam"
                title="Time-Series is not available!"
                :image="unavailableImage"
            />
            <div v-else-if="loadFailed" class="ff-page-banner justify-between! gap-4" data-el="timeseries-load-failed">
                <p>The time-series database could not be loaded.</p>
                <ff-button kind="secondary" size="small" data-action="retry-load-timeseries" @click="load">Try again</ff-button>
            </div>
            <template v-else-if="hydrated">
                <EmptyState v-if="!database" data-el="no-database">
                    <template #img>
                        <img alt="No database" :src="emptyImage">
                    </template>
                    <template #header>No database yet</template>
                    <template #message>
                        <p v-if="canCreate">This team doesn't have a time-series database yet. Create one to start storing timestamped data from your instances and devices.</p>
                        <p v-else>This team doesn't have a time-series database yet. Once a team owner sets one up, it will show up here.</p>
                    </template>
                    <template v-if="canCreate" #actions>
                        <ff-button kind="primary" data-action="create-database" @click="createDialog?.show()">
                            Create database
                        </ff-button>
                    </template>
                </EmptyState>

                <router-view v-else />
            </template>

            <CreateDatabaseDialog v-if="canCreate" ref="createDialog" />
            <DatabaseStatusPolling v-if="!live && database" />
        </div>
    </ff-page>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import DatabaseStatusPolling from './components/DatabaseStatusPolling.vue'
import CreateDatabaseDialog from './dialogs/CreateDatabaseDialog.vue'

import EmptyState from '@/components/EmptyState.vue'
import FeatureUnavailableState from '@/components/FeatureUnavailableState.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import usePermissions from '@/composables/Permissions.js'
import unavailableImage from '@/images/empty-states/team-timeseries-unavailable.png'
import emptyImage from '@/images/empty-states/team-timeseries.png'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'
import { useLiveStatusStore } from '@/stores/live-status'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

defineOptions({ name: 'TeamTimeSeries' })

const timeseriesStore = useDataFarmTimeseriesStore()
const { featuresCheck } = storeToRefs(useAccountSettingsStore())
const { team } = storeToRefs(useContextStore())
const { database, hydrated } = storeToRefs(timeseriesStore)
const { live } = storeToRefs(useLiveStatusStore())
const { hasPermission } = usePermissions()
const uxLoading = useUxLoadingStore()

const loadFailed = ref(false)
const createDialog = ref<InstanceType<typeof CreateDatabaseDialog> | null>(null)

const featureAvailable = computed(() => featuresCheck.value.isTimeseriesFeatureEnabled && featuresCheck.value.isTimeseriesFeatureEnabledForPlatform && featuresCheck.value.isTimeseriesFeatureEnabledForTeam)
const canCreate = computed(() => hasPermission('team:timeseries:create'))

const tabs = [
    { label: 'Overview', to: { name: 'team-timeseries-overview' }, tag: 'team-timeseries-overview' },
    { label: 'Connection', to: { name: 'team-timeseries-connection' }, tag: 'team-timeseries-connection' },
    { label: 'Settings', to: { name: 'team-timeseries-settings' }, tag: 'team-timeseries-settings' }
]

const badges = {
    provisioning: { status: 'info', text: 'Provisioning' },
    ready: { status: 'success', text: 'Ready' },
    suspended: { status: 'suspended', text: 'Suspended' },
    error: { status: 'error', text: 'Error' },
    deleting: { status: 'stopping', text: 'Deleting' }
}

// What the server is doing while the database is ready, from the container driver
const serverBadges = {
    starting: { status: 'starting', text: 'Starting' },
    stopped: { status: 'stopped', text: 'Stopped' },
    error: { status: 'error', text: 'Not running' }
}

const badge = computed(() => {
    if (!database.value) return null
    if (database.value.state === 'ready' && serverBadges[database.value.status]) return serverBadges[database.value.status]
    if (database.value.state === 'provisioning' && database.value.stateDetail === 'Resuming') return { status: 'info', text: 'Resuming' }
    if (database.value.state === 'provisioning' && database.value.stateDetail === 'Recreating after restart') return { status: 'info', text: 'Restarting' }
    if (database.value.state === 'provisioning' && database.value.stateDetail === 'Rotating credentials') return { status: 'info', text: 'Rotating' }
    return badges[database.value.state]
})

async function load () {
    loadFailed.value = false
    try {
        await timeseriesStore.loadDatabase()
    } catch {
        loadFailed.value = true
    }
}

watch([() => team.value?.id, featureAvailable, hydrated], ([teamId, available, loaded]) => {
    if (!teamId || !available || loaded) return
    load()
}, { immediate: true })
watch([featureAvailable, hydrated, loadFailed], ([available, loaded, failed]) => uxLoading.setPageLoader(available && !loaded && !failed, 'Loading Time-Series...'), { immediate: true })

onBeforeUnmount(() => uxLoading.setPageLoader(false))
</script>
