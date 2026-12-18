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
                v-if="!featuresCheck.isTimeseriesFeatureEnabled || !featuresCheck.isTimeseriesFeatureEnabledForPlatform || !featuresCheck.isTimeseriesFeatureEnabledForTeam"
                :enabled-for-platform="featuresCheck.isTimeseriesFeatureEnabledForPlatform"
                :enabled-for-team="featuresCheck.isTimeseriesFeatureEnabledForTeam"
                title="Time-Series is not available!"
                :image="unavailableImage"
            />
        </div>
    </ff-page>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'

import FeatureUnavailableState from '@/components/FeatureUnavailableState.vue'
import unavailableImage from '@/images/empty-states/team-timeseries-unavailable.png'
import { useAccountSettingsStore } from '@/stores/account-settings.js'

defineOptions({ name: 'TeamTimeSeries' })

const { featuresCheck } = storeToRefs(useAccountSettingsStore())
</script>
