<template>
    <ff-page no-padding :loading="!application?.id" loading-message="Loading Device Group">
        <div v-if="application?.id" class="ff-with-status-header device-group flex-1 flex flex-col overflow-auto">
            <Teleport v-if="mounted" to="#platform-banner">
                <div v-if="isVisitingAdmin" class="ff-banner" data-el="banner-project-as-admin">
                    You are viewing this device group as an Administrator
                </div>
                <SubscriptionExpiredBanner :team="team" />
                <TeamTrialBanner v-if="team.billing?.trial" :team="team" />
            </Teleport>
            <ff-page-header :title="deviceGroup?.name" :tabs="navigation">
                <template #breadcrumbs>
                    <ff-nav-breadcrumb class="whitespace-nowrap" :to="{name: 'team-applications', params: {team_slug: team.slug}}">
                        Applications
                    </ff-nav-breadcrumb>
                    <ff-nav-breadcrumb class="whitespace-nowrap" :to="{name: 'application', params: {team_slug: team.slug, id: application.id}}">
                        {{ application.name }}
                    </ff-nav-breadcrumb>
                    <ff-nav-breadcrumb class="whitespace-nowrap" :to="{name: 'application-device-groups', params: {id: application?.id}}">
                        Device Groups
                    </ff-nav-breadcrumb>
                </template>
                <template #tools>
                    <div class="ff-target-snapshot-info">
                        <p class="ff-title">Target Snapshot: </p>
                        <div class="flex gap-2 pr-2" data-el="device-group-target-snapshot">
                            <span class="flex items-center space-x-2 pt-1 text-gray-500 italic">
                                <ExclamationTriangleIcon v-if="!targetSnapshot?.name" class="text-yellow-600 w-4" />
                                <CheckCircleIcon v-else class="text-green-700 w-4" />
                            </span>
                            <div class="flex flex-col">
                                <span v-if="targetSnapshot?.name" data-el="snapshot-name">{{ targetSnapshot.name }}</span>
                                <span v-else data-el="snapshot-name">No Target Snapshot Set</span>
                                <span v-if="targetSnapshot?.id" class="text-xs text-gray-500" data-el="snapshot-id">{{ targetSnapshot.id }}</span>
                            </div>
                        </div>
                    </div>
                </template>
                <template #context>
                    <div>
                        Application:
                        <router-link :to="{name: 'application', params: {id: application?.id}}" class="text-blue-600 cursor-pointer hover:text-blue-700 hover:underline">{{ application?.name }}</router-link>
                    </div>
                </template>
            </ff-page-header>
            <div class="px-3 py-3 md:px-6 md:py-6">
                <router-view
                    :application="application"
                    :deviceGroup="deviceGroup"
                    :applicationDevices="devicesArray"
                    :is-visiting-admin="isVisitingAdmin"
                    @device-group-updated="load"
                    @device-group-members-updated="load"
                />
            </div>
        </div>
    </ff-page>
</template>

<script>
import { CheckCircleIcon, Cog8ToothIcon, ExclamationTriangleIcon } from '@heroicons/vue/24/outline'

import { mapActions, mapState } from 'pinia'

import ApplicationApi from '../../../api/application.js'

import SubscriptionExpiredBanner from '../../../components/banners/SubscriptionExpired.vue'
import TeamTrialBanner from '../../../components/banners/TeamTrial.vue'
import DeviceSolidIcon from '../../../components/icons/DeviceSolid.js'
import usePermissions from '../../../composables/Permissions.js'

import { useAccountStore } from '@/stores/account.js'
import { useContextStore } from '@/stores/context.js'

export default {
    name: 'DeviceGroup',
    components: {
        CheckCircleIcon,
        ExclamationTriangleIcon,
        SubscriptionExpiredBanner,
        TeamTrialBanner
    },
    setup () {
        const { isVisitingAdmin } = usePermissions()

        return { isVisitingAdmin }
    },
    data: function () {
        return {
            mounted: false,
            application: {},
            deviceGroup: {},
            applicationDevices: []
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        navigation () {
            const routes = [
                {
                    label: 'Devices',
                    to: {
                        name: 'application-device-group-devices',
                        params: {
                            applicationId: this.application?.id,
                            deviceGroupId: this.deviceGroup?.id
                        }
                    },
                    tag: 'application-device-group-devices',
                    icon: DeviceSolidIcon
                },
                {
                    label: 'Settings',
                    to: {
                        name: 'application-device-group-settings',
                        params: {
                            applicationId: this.application?.id,
                            deviceGroupId: this.deviceGroup?.id
                        }
                    },
                    tag: 'application-device-group-settings',
                    icon: Cog8ToothIcon
                }
            ]
            return routes
        },
        instancesArray () {
            return Array.from(this.applicationInstances.values())
        },
        devicesArray () {
            return this.applicationDevices
        },
        targetSnapshot () {
            return this.deviceGroup?.targetSnapshot || null
        }
    },
    async created () {
        await this.load()

        this.$watch(
            () => this.$route.params.id,
            async () => {
                await this.load()
            }
        )
    },
    mounted () {
        this.mounted = true
    },
    beforeUnmount () {
        this.setContextualApplication(null)
    },
    methods: {
        ...mapActions(useContextStore, { setContextualApplication: 'setApplication' }),
        async load () {
            const applicationId = this.$route.params.applicationId
            // See https://github.com/FlowFuse/flowfuse/issues/2929
            if (!applicationId) {
                return
            }

            try {
                this.applicationInstances = []
                this.deviceGroup = await ApplicationApi.getDeviceGroup(applicationId, this.$route.params.deviceGroupId)
                this.application = await ApplicationApi.getApplication(applicationId)
                this.setContextualApplication(this.application)

                // Need to load all devices in the application - which could be more than a single page
                const devices = []
                let cursor
                do {
                    const deviceData = await ApplicationApi.getApplicationDevices(applicationId, cursor)
                    cursor = deviceData?.meta?.next_cursor
                    if (deviceData?.devices) {
                        devices.push(deviceData?.devices)
                    }
                } while (cursor)
                this.applicationDevices = devices.flat()

                useAccountStore().setTeam(this.application.team.slug)
            } catch (err) {
                this.$router.push({
                    name: 'page-not-found',
                    params: { pathMatch: this.$router.currentRoute.value.path.substring(1).split('/') },
                    // preserve existing query and hash if any
                    query: this.$router.currentRoute.value.query,
                    hash: this.$router.currentRoute.value.hash
                })
            }
        }
    }
}
</script>

<style lang="scss">
.device-group {
    .ff-target-snapshot-info{
        border: 1px solid var(--ff-color-border-strong);
        padding: 10px 15px;
        display: flex;
        gap: 20px;

        .ff-title {
            font-weight: 500;
        }
    }

}
</style>
