<template>
    <div id="device-performance" class="flex-1 flex flex-col overflow-auto">
        <div class="banner-wrapper">
            <FeatureUnavailable v-if="!featuresCheck.isInstanceResourcesFeatureEnabledForPlatform" />
            <FeatureUnavailableToTeam v-else-if="!featuresCheck.isInstanceResourcesFeatureEnabledForTeam" />
            <FeatureUnavailable
                v-else-if="!agentSatisfiesVersion"
                message="Update your device agent to the latest version to enable this feature"
                :only-custom-message="true"
            />
        </div>
        <template v-if="!featureAvailable">
            <empty-state>
                <template #header>
                    Performance Insights
                </template>
                <template #img>
                    <img src="../../../images/empty-states/instance-performance.png" alt="pipelines-logo">
                </template>
                <template #message>
                    <p>Monitor your Remote Instance's CPU usage over time, enabling you to optimize for performance and discover potential problems before they occur.</p>
                </template>
            </empty-state>
        </template>
        <!-- the loader, its timing and the hiding of the content come from the loading area (components/loader/LoadingArea.vue) -->
        <ff-loading-area v-else :loading="loading" message="Loading Performance">
            <section v-if="!loading" class="mt-4 flex flex-col gap-4 flex-1">
                <section class="ff-chart-section flex-1">
                    <information-well>
                        <SectionTopMenu>
                            <template #hero>
                                <div class="flex items-center gap-2">
                                    <CpuChipIcon class="ff-icon ff-icon-md text-gray-800" />
                                    <div class="text-gray-800 text-xl font-medium whitespace-nowrap">CPU Utilisation</div>
                                </div>
                            </template>
                        </SectionTopMenu>
                        <CpuChart :resources="resources" :device="device" :loading="resources.length === 0" />
                    </information-well>
                </section>

                <section class="ff-chart-section flex-1">
                    <information-well>
                        <SectionTopMenu>
                            <template #hero>
                                <div class="flex items-center gap-2">
                                    <CpuChipIcon class="ff-icon ff-icon-md text-gray-800" />
                                    <div class="text-gray-800 text-xl font-medium whitespace-nowrap">Memory Utilisation</div>
                                </div>
                            </template>
                        </SectionTopMenu>
                        <MemoryChart :resources="resources" :device="device" :loading="resources.length === 0" />
                    </information-well>
                </section>
            </section>
        </ff-loading-area>
    </div>
</template>

<script>
import { CpuChipIcon } from '@heroicons/vue/24/outline'
import { mapState } from 'pinia'
import SemVer from 'semver'

import deviceApi from '../../../api/devices.js'
import EmptyState from '../../../components/EmptyState.vue'
import SectionTopMenu from '../../../components/SectionTopMenu.vue'
import FeatureUnavailable from '../../../components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '../../../components/banners/FeatureUnavailableToTeam.vue'

import CpuChart from '../../../components/charts/performance/CpuChart.vue'
import MemoryChart from '../../../components/charts/performance/MemoryChart.vue'
import InformationWell from '../../../components/wells/InformationWell.vue'
import usePermissions from '../../../composables/Permissions.js'

import getAppOrchestrator from '@/services/app.orchestrator'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'

const HEARTBEAT_INTERVAL = 10000

export default {
    name: 'DevicePerformanceView',
    components: {
        InformationWell,
        CpuChart,
        MemoryChart,
        EmptyState,
        SectionTopMenu,
        CpuChipIcon,
        FeatureUnavailable,
        FeatureUnavailableToTeam
    },
    inheritAttrs: false,
    props: {
        device: {
            type: Object,
            required: true
        }
    },
    setup () {
        const { hasPermission } = usePermissions()

        return {
            hasPermission
        }
    },
    data () {
        return {
            loading: true,
            resources: [],
            keepAliveInterval: null
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        ...mapState(useContextStore, ['team']),
        deviceOnline () {
            const offline = ['stopped', 'offline', 'error']
            return !offline.includes(this.device.status)
        },
        agentSatisfiesVersion () {
            return this.device && this.device.agentVersion && (
                // Lite Agent >= 4.1.0
                (this.device.agentType === 'lite' && SemVer.satisfies(this.device.agentVersion, '>=4.1.0', { includePrerelease: true })) ||
                // Device Agent >= 3.5.1
                (this.device.agentType !== 'lite' && SemVer.satisfies(this.device.agentVersion, '>=3.5.1', { includePrerelease: true }))
            )
        },
        isLiteAgent () {
            return this.device?.agentType === 'lite'
        },
        featureAvailable () {
            return this.featuresCheck.isInstanceResourcesFeatureEnabledForPlatform &&
                this.featuresCheck.isInstanceResourcesFeatureEnabledForTeam &&
                this.agentSatisfiesVersion && this.deviceOnline
        },
        mqttConnectionKey () {
            return `device-resources-${this.device.id}`
        },
        resourcesTopic () {
            return `ff/v1/${this.device.team.id}/d/${this.device.id}/resources`
        }
    },
    watch: {
        device: {
            immediate: true,
            handler (device) {
                if (this.featureAvailable && device && device.id) {
                    this.connectMQTT()
                }
            }
        }
    },
    unmounted () {
        this.disconnectMQTT()
    },
    methods: {
        getMqttService () {
            return getAppOrchestrator().$services.mqtt
        },
        async connectMQTT () {
            const mqttService = this.getMqttService()

            await mqttService.createClient(this.mqttConnectionKey, {
                getCredentials: () => deviceApi.getDeviceResourcesCreds(this.device.id),
                onConnect: async () => {
                    await mqttService.subscribe(this.mqttConnectionKey, this.resourcesTopic)
                    this.loading = false

                    await mqttService.publishMessage(this.mqttConnectionKey, {
                        topic: `${this.resourcesTopic}/heartbeat`,
                        payload: 'alive',
                        qos: 0,
                        serialize: 'raw'
                    })

                    clearInterval(this.keepAliveInterval)
                    this.keepAliveInterval = setInterval(() => {
                        mqttService.publishMessage(this.mqttConnectionKey, {
                            topic: `${this.resourcesTopic}/heartbeat`,
                            payload: 'alive',
                            qos: 0,
                            serialize: 'raw'
                        }).catch(() => {})
                    }, HEARTBEAT_INTERVAL)
                },
                onMessage: (topic, message) => {
                    const resourceData = JSON.parse(message.toString())
                    if (Array.isArray(resourceData)) {
                        this.resources = resourceData
                    } else {
                        this.resources.push(resourceData)
                    }
                }
            })
        },
        async disconnectMQTT () {
            clearInterval(this.keepAliveInterval)
            const mqttService = this.getMqttService()
            if (mqttService.hasClient(this.mqttConnectionKey)) {
                await mqttService.destroyClient(this.mqttConnectionKey)
            }
        }
    }
}
</script>
