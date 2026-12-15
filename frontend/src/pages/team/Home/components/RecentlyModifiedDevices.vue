<template>
    <div class="recently-modified" :class="{ 'recently-modified--compact': isCompact }">
        <p v-if="!isCompact" class="text-gray-400 text-sm" data-el="recently-modified-label">Recently Modified</p>
        <ul v-if="devices.length" class="flex flex-col gap-1">
            <li v-for="device in devices" :key="device.id" class="device-wrapper flex">
                <DeviceTile
                    :device="device"
                    :minimal-view="true"
                    :application="null"
                    @device-action="onDeviceAction"
                />
            </li>
            <li v-if="hasMore" class="device-wrapper flex" data-el="has-more">
                <team-link :to="{name: 'team-remote-instances'}" class="device-tile has-more hover:text-indigo-700">
                    <span>{{ instancesLeft }} More</span>
                    <span>
                        <ChevronRightIcon class="ff-icon ff-icon-sm" />
                    </span>
                </team-link>
            </li>
        </ul>

        <div v-else class="no-devices flex flex-col flex-1 justify-center text-gray-500 italic">
            <p class="text-center self-center">
                No remote Node-RED Instances found.
                <template v-if="!teamDeviceLimitReached">
                    <span class="text-indigo-500 cursor-pointer" @click.stop.prevent="openCreateDialog">Add a Remote Instance</span>
                    to get started.
                </template>
            </p>
        </div>

        <DeviceCredentialsDialog ref="deviceCredentialsDialog" />

        <TeamDeviceCreateDialog
            v-if="team && deviceEditModalOpened"
            ref="teamDeviceCreateDialog"
            :team="team"
            :teamDeviceCount="teamDeviceCount"
            @device-created="deviceCreated"
            @device-updated="deviceUpdated"
            @closed="deviceEditModalOpened = false"
        >
            <template #description>
                <p class="my-4">
                    Further info on Remote Instances can be found
                    <a href="https://flowfuse.com/docs/device-agent/" target="_blank">here</a>.
                </p>
            </template>
        </TeamDeviceCreateDialog>
    </div>
</template>

<script>
import { ChevronRightIcon } from '@heroicons/vue/24/outline'
import { mapState } from 'pinia'

import teamAPI from '../../../../api/team.js'

import TeamLink from '../../../../components/router-links/TeamLink.vue'
import { getTeamProperty } from '../../../../composables/TeamProperties.js'

import DeviceActions from '../../../../mixins/DeviceActions.js'
import DeviceTile from '../../Applications/components/compact/DeviceTile.vue'
import DeviceCredentialsDialog from '../../Devices/dialogs/DeviceCredentialsDialog.vue'
import TeamDeviceCreateDialog from '../../Devices/dialogs/TeamDeviceCreateDialog.vue'

import { useContextStore } from '@/stores/context.js'

export default {
    name: 'RecentlyModified',
    components: {
        ChevronRightIcon,
        TeamLink,
        TeamDeviceCreateDialog,
        DeviceCredentialsDialog,
        DeviceTile
    },
    mixins: [DeviceActions],
    props: {
        totalDevices: {
            type: Number,
            required: true
        },
        variant: {
            type: String,
            default: 'boxed',
            validator: value => ['boxed', 'compact'].includes(value)
        }
    },
    emits: ['loaded'],
    data () {
        return {
            devices: [],
            deviceEditModalOpened: false,
            hasMore: false
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        isCompact () {
            return this.variant === 'compact'
        },
        instancesLeft () {
            return this.totalDevices - this.devices.length
        },
        teamDeviceLimitReached () {
            const teamTypeDeviceLimit = getTeamProperty(this.team, 'devices.limit')
            if (teamTypeDeviceLimit > -1 && this.team.deviceCount >= teamTypeDeviceLimit) {
                // Device specific limit has been reached
                return true
            }
            return false
        }
    },
    watch: {
        totalDevices () {
            this.getTeamDevices()
                .catch(e => e)
        }
    },
    mounted () {
        this.getTeamDevices()
            .catch(e => e)
            // tells the page the first fetch is over (success or not), so it can hold its loader until then
            .finally(() => this.$emit('loaded'))
    },
    methods: {
        onDeviceAction ({ action, id }) {
            this.deviceEditModalOpened = true
            this.$nextTick(() => this.deviceAction(action, id))
        },
        getTeamDevices () {
            let limit

            if (this.totalDevices <= 4) {
                limit = 3
                this.hasMore = this.totalDevices === 4
            } else {
                limit = 3
                this.hasMore = true
            }
            return teamAPI.getTeamDevices(this.team.id, null, limit, null, { sort: 'state-priority' })
                .then((res) => {
                    this.devices = res.devices
                })
        },
        openCreateDialog () {
            this.deviceEditModalOpened = true
            this.$nextTick(() => this.$refs.teamDeviceCreateDialog.show(null, this.instance, this.application))
        }
    }
}
</script>

<style lang="scss">
.recently-modified {
    & > p {
        border-bottom: 1px solid var(--ff-color-border-subtle);
        margin-bottom: 10px;
        line-height: 2rem;
    }

    .device-wrapper {
        .device-tile {
            border: 1px solid var(--ff-color-border-subtle);
            padding: 2px 10px;
            border-radius: 5px;
            display: flex;
            width: 100%;
            height: fit-content;
            min-height: 55px;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
            will-change: border-color, background-color;
            transition: ease-in-out .3s;
            cursor: pointer;

            &.has-more {
                padding: 10px;
            }

            &:hover {
                border-color: var(--ff-color-border-strong);
                background-color: var(--ff-color-accent-surface);
            }

            .details {
                flex: 1;

                .detail-wrapper {
                    &:last-of-type {
                        font-size: $ff-funit-sm;
                        color: var(--ff-color-text-subtle);
                    }
                }
            }

            .actions {
                display: flex;
                justify-content: space-between;
                align-items: center;
            }
        }
    }

    .no-devices {
        min-height: 130px;
    }
}

.recently-modified--compact {
    border: 1px solid var(--ff-color-border);
    border-radius: 0.625rem;
    background: var(--ff-color-bg-surface);
    padding: 4px;

    .device-wrapper .device-tile {
        border: none;
        padding: 2px 4px;
        min-height: 50px;
    }
}
</style>
