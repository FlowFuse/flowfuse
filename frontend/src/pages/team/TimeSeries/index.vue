<template>
    <ff-page v-if="featuresCheck.isTimeseriesFeatureEnabled">
        <template #header>
            <ff-page-header title="Time-Series">
                <template #context>
                    Store and query timestamped data, like sensor readings and metrics, from your instances and devices.
                </template>
            </ff-page-header>
        </template>

        <div id="team-timeseries" class="h-full">
            <FeatureUnavailableState
                v-if="!featuresCheck.isTimeseriesFeatureEnabledForPlatform || !featuresCheck.isTimeseriesFeatureEnabledForTeam"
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
import unavailableImage from '@/images/empty-states/team-tables-unavailable.png'
import { useAccountSettingsStore } from '@/stores/account-settings.js'

defineOptions({ name: 'TeamTimeSeries' })

const { featuresCheck } = storeToRefs(useAccountSettingsStore())
</script>
