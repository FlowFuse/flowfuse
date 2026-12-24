<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Groups">
                <template #context>
                    Groups provide a way of managing multiple remote instances together, for example deploying to multiple remote Instances via a Pipeline.
                </template>
                <template #pictogram>
                    <img alt="info" src="../../../images/pictograms/device_group_red.png">
                </template>
                <template #helptext>
                    <p>Groups permit the grouping of Application assigned remote Instances.</p>
                    <p>Groups can then be set as the target in a DevOps Pipeline to update multiple instances in a single operation</p>
                </template>
            </ff-page-header>
        </template>
        <EmptyState
            v-if="!featuresCheck.isDeviceGroupsFeatureEnabled"
            :feature-unavailable-to-team="!featuresCheck.isDeviceGroupsFeatureEnabled"
        >
            <template #img>
                <img src="../../../images/empty-states/application-device-groups.png" alt="logo">
            </template>
            <template #header>
                <span>Groups Not Available</span>
            </template>
            <template #message>
                <p>Groups permit the grouping of Application assigned remote Instances.</p>
                <p>Groups can then be set as the target in a DevOps Pipeline to update multiple devices in a single operation</p>
            </template>
        </EmptyState>

        <template v-else>
            <div id="team-device-groups" class="space-y-6 overflow-auto flex flex-col flex-1" data-page="team-device-groups">
                <template v-if="!firstLoad">
                    <section v-if="deviceGroups.length > 0" class="pipelines overflow-auto flex flex-col flex-1">
                        <ff-data-table
                            v-model:search="tableSearch"
                            :columns="tableColumns"
                            :rows="deviceGroups"
                            :show-search="true"
                            search-placeholder="Filter..."
                            data-el="device-groups-table"
                            :rows-selectable="true"
                            @row-selected="goToGroup"
                        >
                            <template #actions>
                                <ff-button data-action="create-device-group" @click="showCreateDeviceGroupDialog">
                                    <template #icon-left><PlusSmallIcon /></template>
                                    Add Device Group
                                </ff-button>
                            </template>
                        </ff-data-table>
                    </section>

                    <EmptyState v-else>
                        <template #img>
                            <img src="../../../images/empty-states/application-device-groups.png" alt="logo">
                        </template>
                        <template #header>Start building your Groups</template>
                        <template #message>
                            <p>Groups permit the grouping of Application assigned remote Instances.</p>
                            <p>Groups can then be set as the target in a DevOps Pipeline to update multiple devices in a single operation</p>
                        </template>
                        <template #actions>
                            <ff-button class="center" data-action="create-device-group" @click="showCreateDeviceGroupDialog">
                                Create Group
                            </ff-button>
                        </template>
                    </EmptyState>
                </template>
            </div>
        </template>
    </ff-page>
    <ff-dialog ref="create-dialog" class="ff-dialog-box--info" header="Create Group" data-dialog="create-group">
        <template #default>
            <slot name="helptext">
                <p>Enter the name and description of the Device Group to create.</p>
            </slot>
            <div class="flex gap-4">
                <div class="grow">
                    <div class="form-row max-w-sm mb-2">
                        <label class="block text-sm font-medium mb-1">Application</label>
                        <ff-listbox
                            v-model="input.application"
                            :options="applicationOptions"
                            data-el="applications-list"
                            class="grow w-full"
                        />
                    </div>
                    <FormRow v-model="input.name" class="mb-2" :error="!input.name ? 'required' : ''" data-form="name">Name</FormRow>
                    <FormRow v-model="input.description" data-form="description">Description</FormRow>
                </div>
            </div>
        </template>
        <template #actions>
            <ff-button
                kind="secondary"
                data-action="dialog-cancel"
                @click="$refs['create-dialog'].close()"
            >
                Cancel
            </ff-button>
            <ff-button
                kind="primary"
                data-action="dialog-confirm"
                @click="createDeviceGroup"
            >
                Create
            </ff-button>
        </template>
    </ff-dialog>
</template>

<script>
import { PlusSmallIcon } from '@heroicons/vue/24/outline'
import { mapActions, mapState } from 'pinia'
import { markRaw } from 'vue'

import ApplicationAPI from '../../../api/application.js'

import teamApi from '../../../api/team.js'

import EmptyState from '../../../components/EmptyState.vue'
import FormRow from '../../../components/FormRow.vue'
import usePermissions from '../../../composables/Permissions.js'
import Alerts from '../../../services/alerts.js'
import FfButton from '../../../ui-components/components/Button.vue'
import FfListbox from '../../../ui-components/components/form/ListBox.vue'
import TargetSnapshotCell from '../../application/components/cells/TargetSnapshot.vue'

import firstLoadMixin from '@/mixins/FirstLoad.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'DeviceGroups',
    components: {
        PlusSmallIcon,
        FfListbox,
        FormRow,
        FfButton,
        EmptyState
    },
    mixins: [firstLoadMixin],
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            // starts as loading: the first render would otherwise show the empty state for a moment,
            // before mounted() gets to start the fetch
            loading: true,
            tableSearch: '',
            deviceGroups: [],
            applications: [],
            input: {
                name: '',
                description: '',
                application: ''
            },
            tableColumns: [
                {
                    label: 'Name',
                    key: 'name',
                    sortable: true,
                    class: 'w-1/4 whitespace-nowrap'
                },
                {
                    label: 'Application',
                    key: 'application.name',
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
            ]
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        applicationOptions () {
            return this.applications
                .filter(application => this.hasPermission('device:create', { application }))
                .map(app => ({ label: app.name, value: app.id }))
        }
    },
    watch: {
        // hands this page's loading state to the page layout, which shows the loader (layouts/Page.vue)
        firstLoad: {
            handler (loading) {
                this.setPageLoader(loading, 'Loading Groups')
            },
            immediate: true
        }
    },
    mounted () {
        if (this.hasPermission('team:device-group:list')) {
            this.loadTeamDeviceGroups()
        } else {
            this.$router.replace({ name: 'home' })
        }
    },
    beforeUnmount () {
        // the flag is shared by every page, so a page leaving mid-load must not leave it on
        this.setPageLoader(false)
    },
    methods: {
        ...mapActions(useUxLoadingStore, ['setPageLoader']),
        async showCreateDeviceGroupDialog () {
            this.getApplications()
                .then(() => this.$refs['create-dialog'].show())
                .catch(e => e)
        },
        getApplications () {
            return teamApi.getTeamApplications(this.team.id, { includeApplicationSummary: false })
                .then((res) => {
                    this.applications = res.applications
                })
                .catch(e => e)
        },
        async loadTeamDeviceGroups () {
            this.loading = true
            return teamApi.getTeamDeviceGroups(this.team.id)
                .then(res => {
                    this.deviceGroups = res.groups
                })
                .catch(e => e)
                .finally(() => {
                    this.loading = false
                })
        },
        async createDeviceGroup () {
            if (!this.input.name) {
                Alerts.emit('Device Group name is required', 'warning')
                return
            }
            if (!this.input.application) {
                Alerts.emit('An application is required', 'warning')
                return
            }

            ApplicationAPI.createDeviceGroup(this.input.application, this.input.name, this.input.description)
                .then((result) => {
                    this.$refs['create-dialog'].close()
                    this.loadTeamDeviceGroups()
                })
                .catch((err) => {
                    console.error(err)
                    Alerts.emit('Failed to create Device Group. Check the console for more details', 'error', 7500)
                })
        },
        goToGroup (row) {
            return this.$router.push({
                name: 'application-device-group',
                params: {
                    deviceGroupId: row.id,
                    applicationId: row.application.id
                }
            })
        }
    }
}
</script>
