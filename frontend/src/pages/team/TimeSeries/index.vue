<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Time-Series">
                <template #context>
                    Manage your team's time-series database for sensor readings, metrics and other timestamped data.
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

                <ff-loading v-else-if="database.state === 'provisioning'" message="Setting up your database..." />
            </template>

            <CreateDatabaseDialog v-if="canCreate" ref="createDialog" />
        </div>
    </ff-page>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import CreateDatabaseDialog from './dialogs/CreateDatabaseDialog.vue'

import EmptyState from '@/components/EmptyState.vue'
import FeatureUnavailableState from '@/components/FeatureUnavailableState.vue'
import usePermissions from '@/composables/Permissions.js'
import unavailableImage from '@/images/empty-states/team-timeseries-unavailable.png'
import emptyImage from '@/images/empty-states/team-timeseries.png'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

defineOptions({ name: 'TeamTimeSeries' })

const timeseriesStore = useDataFarmTimeseriesStore()
const { featuresCheck } = storeToRefs(useAccountSettingsStore())
const { team } = storeToRefs(useContextStore())
const { database, hydrated } = storeToRefs(timeseriesStore)
const { hasPermission } = usePermissions()
const uxLoading = useUxLoadingStore()

const loadFailed = ref(false)
const createDialog = ref<InstanceType<typeof CreateDatabaseDialog> | null>(null)

const featureAvailable = computed(() => featuresCheck.value.isTimeseriesFeatureEnabled && featuresCheck.value.isTimeseriesFeatureEnabledForPlatform && featuresCheck.value.isTimeseriesFeatureEnabledForTeam)
const canCreate = computed(() => hasPermission('team:timeseries:create'))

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
