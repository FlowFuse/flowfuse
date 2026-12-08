<template>
    <ff-page v-if="settingsStore.featuresCheck.isTimeseriesFeatureEnabled">
        <template #header>
            <ff-page-header title="Time-Series">
                <template #context>
                    Store and query timestamped data, like sensor readings and metrics, from your instances and devices.
                </template>
            </ff-page-header>
        </template>

        <div id="team-timeseries" class="h-full">
            <FeatureUnavailableState
                v-if="!featureAvailable"
                :enabled-for-platform="settingsStore.featuresCheck.isTimeseriesFeatureEnabledForPlatform"
                :enabled-for-team="settingsStore.featuresCheck.isTimeseriesFeatureEnabledForTeam"
                title="Time-Series is not available!"
                :image="unavailableImage"
            />
            <template v-else>
                <ff-loading v-if="loading || accountStore.pendingTeamChange" message="Loading Time-Series..." />

                <EmptyState v-else-if="!timeseriesStore.database" data-el="no-database">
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

                <ff-loading v-else-if="timeseriesStore.database.state === 'provisioning'" message="Setting up your database..." />
            </template>

            <CreateDatabaseDialog v-if="canCreate" ref="createDialog" />
        </div>
    </ff-page>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import CreateDatabaseDialog from './dialogs/CreateDatabaseDialog.vue'

import EmptyState from '@/components/EmptyState.vue'
import FeatureUnavailableState from '@/components/FeatureUnavailableState.vue'
import usePermissions from '@/composables/Permissions.js'
import unavailableImage from '@/images/empty-states/team-tables-unavailable.png'
import emptyImage from '@/images/empty-states/team-tables.png'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useAccountStore } from '@/stores/account.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

defineOptions({ name: 'TeamTimeSeries' })

const { hasPermission } = usePermissions()
const settingsStore = useAccountSettingsStore()
const accountStore = useAccountStore()
const timeseriesStore = useDataFarmTimeseriesStore()

const loading = ref(true)
const createDialog = ref<InstanceType<typeof CreateDatabaseDialog> | null>(null)

const featureAvailable = computed(() => settingsStore.featuresCheck.isTimeseriesFeatureEnabledForPlatform && settingsStore.featuresCheck.isTimeseriesFeatureEnabledForTeam)
const canCreate = computed(() => hasPermission('team:timeseries:create'))

onMounted(() => {
    if (accountStore.pendingTeamChange || !featureAvailable.value) return
    timeseriesStore.loadDatabase()
        .catch(() => {})
        .finally(() => {
            loading.value = false
        })
})
</script>
