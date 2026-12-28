<template>
    <SectionTopMenu
        hero="Application Device Groups"
        help-header="FlowFuse - Application Device Groups"
        info="Device Groups provide a way of managing multiple Remote instances together, for example deploying to multiple Remote Instances via a Pipeline."
    >
        <template #pictogram>
            <img src="../../images/pictograms/device_group_red.png">
        </template>
        <template #helptext>
            <p>Application Device Groups permit the grouping of Application assigned Remote Instances.</p>
            <p>The Groups can then be set as the target in a DevOps Pipeline to update multiple devices in a single operation</p>
        </template>
    </SectionTopMenu>
    <ff-loading-area :loading="firstLoad" :reloading="reloading" message="Loading Device Groups">
        <template v-if="firstLoad" />
        <div v-else-if="deviceGroups?.length > 0" class="pt-4 space-y-6" data-el="device-group-list">
            <ff-data-table v-model:search="tableSearch" :columns="tableColumns" :rows="deviceGroups" :show-search="true" search-placeholder="Filter..." data-el="device-groups-table" :rows-selectable="true" @row-selected="editDeviceGroup">
                <template #actions>
                    <ff-button
                        data-action="create-device-group"
                        :disabled="!featureEnabled || !hasPermission('application:device-group:create', {application: application})"
                        @click="showCreateDeviceGroupDialog"
                    >
                        <template #icon-left><PlusSmallIcon /></template>
                        Add Device Group
                    </ff-button>
                </template>
            </ff-data-table>
        </div>
        <EmptyState v-else :featureUnavailable="!featureEnabledForPlatform" :featureUnavailableToTeam="!featureEnabledForTeam" :featureUnavailableMessage="'Device Groups are an enterprise feature'">
            <template #header>Add your Application's First Device Group</template>
            <template #img>
                <img src="../../images/empty-states/application-device-groups.png">
            </template>
            <template #message>
                <p>Application Device Groups permit the grouping of Remote Instances, managed by this Application.</p>
                <p>The device groups can then be set as the target in a Pipeline to update multiple Remote Instances in a single operation</p>
            </template>
            <template #actions>
                <ff-button
                    v-if="hasPermission('application:device-group:create', {application: application})"
                    data-action="create-device-group" :disabled="!featureEnabled"
                    @click="showCreateDeviceGroupDialog"
                >
                    <template #icon-left><PlusSmallIcon /></template>
                    Add Device Group
                </ff-button>
            </template>
        </EmptyState>
    </ff-loading-area>

    <ff-dialog ref="create-dialog" class="ff-dialog-box--info" header="Create Application Device Group">
        <template #default>
            <slot name="helptext">
                <p>Enter the name and description of the Device Group to create.</p>
            </slot>
            <div class="flex gap-4 mt-4">
                <div class="grow">
                    <FormRow v-model="input.name" :error="!input.name ? 'required' : ''" data-form="name">Name</FormRow>
                    <FormRow v-model="input.description" data-form="name">Description</FormRow>
                </div>
            </div>
        </template>
        <template #actions>
            <ff-button kind="secondary" @click="$refs['create-dialog'].close()">Cancel</ff-button>
            <ff-button kind="primary" @click="createDeviceGroup">Create</ff-button>
        </template>
    </ff-dialog>
</template>

<script>
import { PlusSmallIcon } from '@heroicons/vue/24/outline'
import { mapState } from 'pinia'
import { markRaw } from 'vue'

import ApplicationAPI from '../../api/application.js'

import EmptyState from '../../components/EmptyState.vue'
import FormRow from '../../components/FormRow.vue'
import SectionTopMenu from '../../components/SectionTopMenu.vue'
import usePermissions from '../../composables/Permissions.js'

import Alerts from '../../services/alerts.js'

import TargetSnapshotCell from './components/cells/TargetSnapshot.vue'

import firstLoadMixin from '@/mixins/FirstLoad.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'

export default {
    name: 'application-device-groups',
    components: {
        EmptyState,
        FormRow,
        PlusSmallIcon,
        SectionTopMenu
    },
    mixins: [firstLoadMixin],
    beforeRouteLeave () {
        clearInterval(this.polling)
    },
    inheritAttrs: false,
    props: {
        instances: {
            type: Array,
            required: true
        },
        application: {
            type: Object,
            required: true
        }
    },
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            loading: false,
            deviceGroups: [],
            input: {
                name: '',
                description: ''
            },
            tableColumns: [
                {
                    label: 'Name',
                    key: 'name',
                    sortable: true,
                    class: 'w-1/4 whitespace-nowrap'
                },
                {
                    label: 'Description',
                    key: 'description',
                    sortable: true,
                    class: 'w-1/3'
                },
                {
                    label: 'Target Snapshot',
                    key: 'description',
                    sortable: true,
                    class: 'w-full',
                    component: { is: markRaw(TargetSnapshotCell) }
                },
                {
                    label: 'Device count',
                    key: 'deviceCount',
                    sortable: true,
                    class: 'w-1/4 whitespace-nowrap'
                }
            ],
            tableSearch: ''
        }
    },
    computed: {
        ...mapState(useContextStore, ['team', 'teamMembership']),
        ...mapState(useAccountSettingsStore, ['features']),
        featureEnabledForTeam () {
            return !!this.team?.type?.properties?.features?.deviceGroups
        },
        featureEnabledForPlatform () {
            return this.features?.deviceGroups
        },
        featureEnabled () {
            return this.featureEnabledForTeam && this.featureEnabledForPlatform
        }
    },
    watch: {
        featureEnabled: function (v) {
            this.loadDeviceGroups()
        },
        teamMembership: {
            handler: function () {
                if (!this.hasPermission('application:device-group:list', { application: this.application })) {
                    return this.$router.push({ name: 'application', params: this.$route.params })
                }
            },
            immediate: true
        }
    },
    mounted () {
        if (this.featureEnabled) {
            this.loadDeviceGroups()
        }
    },
    methods: {
        async showCreateDeviceGroupDialog () {
            this.$refs['create-dialog'].show()
        },
        async createDeviceGroup () {
            if (!this.input.name) {
                Alerts.emit('Device Group name is required')
                return
            }
            ApplicationAPI.createDeviceGroup(this.application.id, this.input.name, this.input.description)
                .then((result) => {
                    this.$refs['create-dialog'].close()
                    this.loadDeviceGroups()
                })
                .catch((err) => {
                    console.error(err)
                    Alerts.emit('Failed to create Device Group. Check the console for more details', 'error', 7500)
                })
        },
        async editDeviceGroup (deviceGroup, index) {
            // navigate to the device group details page for the selected device group @ ./DeviceGroups/edit.vue
            const route = {
                name: 'application-device-group',
                params: {
                    // url params
                    applicationId: this.application.id,
                    deviceGroupId: deviceGroup.id
                }
            }
            this.$router.push(route)
        },
        async loadDeviceGroups () {
            if (this.hasPermission('application:device-group:list', { application: this.application })) {
                this.loading = true
                ApplicationAPI.getDeviceGroups(this.application.id)
                    .then((groups) => {
                        this.deviceGroups = groups.groups
                        if (this.deviceGroups?.length > 0) {
                        // if there is no target snapshot set, set it to an empty object so that the `markRaw` function renders _something_ in the table cell
                            this.deviceGroups.forEach((group) => {
                                group.targetSnapshot = group.targetSnapshot || {}
                            })
                        }
                    })
                    .catch((err) => {
                        console.error(err)
                    }).finally(() => {
                        this.loading = false
                    })
            }
        }
    }
}
</script>

<style lang="scss">
@use "../../stylesheets/components/pipelines.scss" as *;
</style>
