<template>
    <!-- inside a page that is already showing the page loader (the team Remote Instances page) this
         area stays quiet; on its own (the Devices tab of an application or instance) it shows the loader itself -->
    <ff-loading-area class="overflow-auto" data-el="devices-section" :loading="loading" message="Loading Remote Instances">
        <div v-if="!loading && team" class="space-y-2 flex-1 flex flex-col">
            <FeatureUnavailable v-if="remoteInstancesDisabled" fullMessage="Remote Instances are not available for your platform." :class="{'mt-0': displayingTeam }" />
            <FeatureUnavailableToTeam v-if="teamDeviceLimitReached" fullMessage="You have reached the limit for Remote Instances in this team." :class="{'mt-0': displayingTeam }" />
            <FeatureUnavailableToTeam v-if="teamRuntimeLimitReached" fullMessage="You have reached the limit for Instances in this team." :class="{'mt-0': displayingTeam }" />
            <div class="devices-status-bars-container">
                <DevicesStatusBar v-if="allDeviceStatuses.size > 0" data-el="devicestatus-lastseen" label="Last Seen" :devices="Array.from(allDeviceStatuses.values())" property="lastseen" :filter="filter" @filter-selected="applyFilter" />
                <DevicesStatusBar v-if="allDeviceStatuses.size > 0" data-el="devicestatus-status" label="Last Known Status" :devices="Array.from(allDeviceStatuses.values())" property="status" :filter="filter" @filter-selected="applyFilter" />
            </div>
            <ff-data-table
                v-if="allDeviceStatuses.size > 0"
                ref="table"
                data-el="devices-browser"
                :columns="columns"
                :rows="devicesWithStatuses"
                :show-search="true"
                search-placeholder="Search Remote Instances"
                :pagination="paginationProps"
                :check-key="row => row.id"
                :show-row-checkboxes="hasPermission('team:device:bulk-edit', applicationContext)"
                @rows-checked="checkedDevices = $event"
                @update:search="updateSearch"
                @update:sort="updateSort"
                @update:page="onPageChange"
                @update:page-size="onPageSizeChange"
            >
                <template #actions>
                    <ff-popover
                        :button-text="activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters'"
                        button-kind="secondary"
                        data-el="device-filters"
                    >
                        <template #panel>
                            <section class="device-filters-panel">
                                <label class="device-filters-heading">Mode</label>
                                <popover-item
                                    title="Fleet Mode"
                                    @click="onFilterClick('fleetMode')"
                                >
                                    <template #icon>
                                        <ff-checkbox
                                            v-model="deviceModeFilters.fleetMode" style="top: -8px;"
                                            @click.stop.prevent="onFilterClick('fleetMode')"
                                        />
                                    </template>
                                </popover-item>
                                <popover-item
                                    title="Developer Mode"
                                    @click="onFilterClick('developerMode')"
                                >
                                    <template #icon>
                                        <ff-checkbox
                                            v-model="deviceModeFilters.developerMode" style="top: -8px;"
                                            @click.stop.prevent="onFilterClick('developerMode')"
                                        />
                                    </template>
                                </popover-item>
                                <label class="device-filters-heading">Status</label>
                                <popover-item
                                    v-for="statusFilter in statusFilters" :key="statusFilter.key"
                                    :title="statusFilter.label"
                                    :data-action="'filter-' + statusFilter.key"
                                    @click="toggleStatusGroup(statusFilter.key)"
                                >
                                    <template #icon>
                                        <ff-checkbox
                                            :model-value="selectedStatusGroups.includes(statusFilter.key)"
                                            style="top: -8px;"
                                            @click.stop.prevent="toggleStatusGroup(statusFilter.key)"
                                        />
                                    </template>
                                </popover-item>
                            </section>
                        </template>
                    </ff-popover>
                    <DropdownMenu v-if="hasPermission('team:device:bulk-delete', applicationContext) || hasPermission('team:device:bulk-edit', applicationContext)" :disabled="!checkedDevices?.length" data-el="bulk-actions-dropdown" buttonClass="ff-btn ff-btn--secondary ff-btn-icon" :options="bulkActionsDropdownOptions">
                        <Cog8ToothIcon class="ff-btn--icon ff-btn--icon-left" />
                        <span class="hidden sm:inline bulk-actions-text">Actions</span>
                    </DropdownMenu>
                    <ff-button
                        v-if="displayingInstance && hasPermission('project:snapshot:create', applicationContext)"
                        class="ff-btn-icon"
                        data-action="change-target-snapshot"
                        kind="secondary"
                        @click="showSelectTargetSnapshotDialog"
                    >
                        <template #icon-left>
                            <ClockIcon />
                        </template>
                        <span class="hidden sm:inline target-snapshot-text font-normal">
                            Target Snapshot: <b>{{ instance.targetSnapshot?.name || 'none' }}</b>
                        </span>
                    </ff-button>
                    <ExpertBuildButton v-if="hasPermission('device:create', applicationContext)" target="device" />
                    <ff-button
                        v-ff-tooltip:left="!hasPermission('device:create', applicationContext) && 'Your role does not allow creating remote instances. Contact a team admin to change your role.'"
                        v-ff-track="'ff-device-create-clicked'"
                        class="font-normal ff-btn-icon"
                        data-action="register-device"
                        kind="primary"
                        :disabled="remoteInstancesDisabled || teamDeviceLimitReached || teamRuntimeLimitReached || !hasPermission('device:create', applicationContext)"
                        @click="showCreateDeviceDialog"
                    >
                        <template #icon-left>
                            <PlusSmallIcon />
                        </template>
                        <span class="hidden sm:inline add-remote-instance-text">Add Remote Instance</span>
                    </ff-button>
                </template>
                <template #context-menu="{row}">
                    <ff-kebab-item
                        label="Edit Details"
                        @click="deviceAction('edit', row.id)"
                    />
                    <ff-kebab-item
                        v-if="!row.ownerType && displayingTeam"
                        label="Add to Application"
                        data-action="device-assign-to-application"
                        @click="deviceAction('assignToApplication', row.id)"
                    />
                    <ff-kebab-item
                        v-else-if="row.ownerType === 'application' && (displayingTeam || displayingApplication)"
                        label="Remove from Application"
                        data-action="device-remove-from-application"
                        @click="deviceAction('removeFromApplication', row.id)"
                    />
                    <ff-kebab-item
                        v-if="!row.ownerType && displayingTeam"
                        label="Add to Instance"
                        data-action="device-assign-to-instance"
                        @click="deviceAction('assignToProject', row.id)"
                    />
                    <ff-kebab-item
                        v-else-if="row.ownerType === 'instance' && (displayingTeam || displayingInstance)"
                        label="Remove from Instance"
                        data-action="device-remove-from-instance"
                        @click="deviceAction('removeFromProject', row.id)"
                    />
                    <ff-kebab-item
                        v-if="row.agentType !== 'lite'"
                        kind="danger"
                        label="Regenerate Configuration"
                        @click="deviceAction('updateCredentials', row.id)"
                    />
                    <ff-kebab-item
                        v-if="hasPermission('device:delete', applicationContext)"
                        kind="danger"
                        label="Delete Device"
                        @click="deviceAction('delete', row.id)"
                    />
                </template>
            </ff-data-table>
            <template v-else>
                <template v-if="displayingTeam">
                    <EmptyState data-el="team-no-devices">
                        <template #img>
                            <img src="../images/empty-states/team-devices.png">
                        </template>
                        <template #header>Connect your First Remote Instance</template>
                        <template #message>
                            <p>
                                FlowFuse allow you to manage Node-RED instances
                                running on remote hardware.
                            </p>
                            <p>
                                To manage your  <a
                                    class="ff-link" href="https://flowfuse.com/docs/device-agent"
                                    target="_blank"
                                >FlowFuse Device Agent</a>, and can be used to deploy and debug
                                instances anywhere, from here, in FlowFuse.
                            </p>
                        </template>
                        <template #actions>
                            <ExpertBuildButton v-if="hasPermission('device:create', applicationContext)" target="device" />
                            <ff-button
                                v-ff-tooltip:bottom="!hasPermission('device:create') && 'Your role does not allow creating remote instances. Contact a team admin to change your role.'"
                                v-ff-track="'ff-device-create-clicked'"
                                class="font-normal ff-btn-icon"
                                kind="primary"
                                :disabled="remoteInstancesDisabled || teamDeviceLimitReached || teamRuntimeLimitReached || !hasPermission('device:create', applicationContext)"
                                data-action="register-device"
                                @click="showCreateDeviceDialog"
                            >
                                <template #icon-left>
                                    <PlusSmallIcon />
                                </template>
                                <span class="hidden sm:inline add-remote-instance-text">Add Remote Instance</span>
                            </ff-button>
                        </template>
                    </EmptyState>
                </template>
                <template v-else-if="displayingInstance">
                    <EmptyState data-el="instance-no-devices" class="flex-1">
                        <template #img>
                            <img src="../images/empty-states/instance-devices.png">
                        </template>
                        <template #header>Connect your First Remote Instances</template>
                        <template #message>
                            <p>
                                Here, you will see a list of Remote Instances connected to this Hosted Instance.
                            </p>
                            <p>
                                You can deploy <router-link class="ff-link" :to="{name: 'instance-snapshots', params: {id: instance.id}}">Snapshots</router-link> of this Instance to your connected Devices.
                            </p>
                            <p>
                                A full list of your Team's Devices are available <ff-team-link
                                    class="ff-link"
                                    :to="{name: 'team-remote-instances', params: {team_slug: team.slug}}"
                                >
                                    here
                                </ff-team-link>.
                            </p>
                        </template>
                        <template #actions>
                            <ExpertBuildButton v-if="hasPermission('device:create', applicationContext)" target="device" />
                            <ff-button
                                v-ff-tooltip:bottom="!hasPermission('device:create') && 'Your role does not allow creating remote instances. Contact a team admin to change your role.'"
                                v-ff-track="'ff-device-create-clicked'"
                                class="font-normal ff-btn-icon"
                                kind="primary"
                                :disabled="remoteInstancesDisabled || teamDeviceLimitReached || teamRuntimeLimitReached || !hasPermission('device:create', applicationContext)"
                                data-action="register-device"
                                @click="showCreateDeviceDialog"
                            >
                                <template #icon-left>
                                    <PlusSmallIcon />
                                </template>
                                <span class="hidden sm:inline add-remote-instance-text">Add Remote Instance</span>
                            </ff-button>
                        </template>
                    </EmptyState>
                </template>
                <template v-else-if="displayingApplication">
                    <EmptyState data-el="application-no-devices">
                        <template #img>
                            <img src="../images/empty-states/instance-devices.png">
                        </template>
                        <template #header>Connect your First Remote Instance</template>
                        <template #message>
                            <p>
                                Here, you will see a list of Devices belonging to this Application.
                            </p>
                            <p>
                                You can deploy <router-link class="ff-link" :to="{name: 'application-snapshots'}">Snapshots</router-link> of this Application to your connected Devices.
                            </p>
                            <p>
                                A full list of your Team's Devices are available <ff-team-link
                                    class="ff-link"
                                    :to="{name: 'team-remote-instances', params: {team_slug: team.slug}}"
                                >
                                    here
                                </ff-team-link>.
                            </p>
                        </template>
                        <template #actions>
                            <ExpertBuildButton v-if="hasPermission('device:create', applicationContext)" target="device" />
                            <ff-button
                                v-ff-tooltip:bottom="!hasPermission('device:create') && 'Your role does not allow creating remote instances. Contact a team admin to change your role.'"
                                v-ff-track="'ff-device-create-clicked'"
                                class="font-normal ff-btn-icon"
                                kind="primary"
                                :disabled="remoteInstancesDisabled || teamDeviceLimitReached || teamRuntimeLimitReached || !hasPermission('device:create', applicationContext)"
                                data-action="register-device"
                                @click="showCreateDeviceDialog"
                            >
                                <template #icon-left>
                                    <PlusSmallIcon />
                                </template>
                                <span class="hidden sm:inline add-remote-instance-text">Add Remote Instance</span>
                            </ff-button>
                        </template>
                    </EmptyState>
                </template>
                <div v-else class="ff-no-data ff-no-data-large">
                    <span data-el="no-devices">
                        No Remote Instances found.
                    </span>
                </div>
            </template>
        </div>
    </ff-loading-area>

    <TeamDeviceCreateDialog
        v-if="team && deviceEditModalOpened"
        ref="teamDeviceCreateDialog"
        :team="team"
        :teamDeviceCount="teamDeviceCount"
        @device-created="deviceCreated"
        @device-updated="deviceUpdated"
        @close="deviceEditModalOpened = false"
    >
        <template #description>
            <p v-if="!featuresCheck?.isHostedInstancesEnabledForTeam && tours.firstDevice">
                Describe your new Remote Instance here, e.g. "Raspberry Pi", "Allen-Bradley PLC", etc.
            </p>
            <p v-else>
                Remote Instances are managed using the <a href="https://flowfuse.com/docs/device-agent/" target="_blank">FlowFuse Device Agent</a>. The agent will need to be setup on the hardware where you want your Remote Instance to run.
            </p>
        </template>
    </TeamDeviceCreateDialog>

    <DeviceCredentialsDialog ref="deviceCredentialsDialog" />

    <SnapshotAssignDialog
        v-if="displayingInstance"
        ref="snapshotAssignDialog"
        :instance="instance"
        @snapshot-assigned="$emit('instance-updated')"
    />

    <DeviceAssignInstanceDialog
        ref="deviceAssignInstanceDialog"
        @assign-device="assignDevice"
        @move-devices="moveDevicesToInstance"
    />

    <DeviceAssignApplicationDialog
        ref="deviceAssignApplicationDialog"
        @assign-device="assignDeviceToApplication"
        @move-devices="moveDevicesToApplication"
    />

    <ff-dialog
        ref="teamBulkDeviceDeleteDialog"
        header="Confirm Device Delete"
        class="ff-dialog-fixed-height"
        confirm-label="Confirm"
        data-el="team-bulk-device-delete-dialog"
        kind="danger"
        @confirm="confirmBulkDelete()"
    >
        <template #default>
            <p>The following device{{ checkedDevices.length > 1 ? 's' : '' }} will be deleted:</p>
            <div class="max-h-96 overflow-y-auto">
                <ul class="ff-devices-ul">
                    <li v-for="device in checkedDevices" :key="device.id">
                        <span class="font-bold">{{ device.name }}</span> <span class="text-gray-500 text-sm"> ({{ device.id }})</span>
                    </li>
                </ul>
            </div>
            <p>This action cannot be undone.</p>
        </template>
    </ff-dialog>

    <ff-dialog
        ref="devicesMoveNoOwnerDialog"
        :header="displayingTeam ? `Unassign Device${checkedDevices.length > 1 ? 's' : ''}` : `Remove Device${checkedDevices.length > 1 ? 's' : ''} from ${displayingInstance ? 'Instance' : displayingApplication ? 'Application' : 'Assignment'}`"
        class="ff-dialog-fixed-height"
        :confirm-label="displayingTeam ?'Unassign' : 'Remove'"
        data-el="team-bulk-device-unassign-dialog"
        kind="danger"
        @confirm="moveDevicesToUnassigned(checkedDevices)"
    >
        <template #default>
            <p v-if="displayingInstance">The following devices will be removed from this Instance:</p>
            <p v-else-if="displayingApplication">The following devices will be removed from this Application:</p>
            <p v-else>The following devices will be removed from their current assignment:</p>
            <div class="max-h-96 overflow-y-auto">
                <ul class="ff-devices-ul">
                    <li v-for="device in checkedDevices" :key="device.id">
                        <span class="font-bold">{{ device.name }}</span> <span class="text-gray-500 text-sm"> ({{ device.id }})</span>
                    </li>
                </ul>
            </div>
            <p>This will stop the flows running on the device{{ checkedDevices.length > 1 ? 's' : '' }}.</p>
        </template>
    </ff-dialog>
</template>

<script>
import { Cog8ToothIcon, PlusSmallIcon } from '@heroicons/vue/20/solid'
import { ClockIcon } from '@heroicons/vue/24/outline'

import { mapActions, mapState } from 'pinia'
import { markRaw } from 'vue'

import deviceApi from '../api/devices.js'
import teamApi from '../api/team.js'
import DropdownMenu from '../components/DropdownMenu.vue'
import { useInstanceStates } from '../composables/InstanceStates.js'
import usePermissions from '../composables/Permissions.js'
import { getTeamProperty } from '../composables/TeamProperties.js'
import deviceActionsMixin from '../mixins/DeviceActions.js'

import DeviceAssignedToLink from '../pages/application/components/cells/DeviceAssignedToLink.vue'
import DeviceLink from '../pages/application/components/cells/DeviceLink.vue'
import Snapshot from '../pages/application/components/cells/Snapshot.vue'

import DeviceCreatedAtCell from '../pages/device/DeviceCreatedAtCell.vue'
import DeviceModeBadge from '../pages/device/components/DeviceModeBadge.vue'
import DeviceOnlineStatusCell from '../pages/device/components/DeviceOnlineStatusCell.vue'
import SnapshotAssignDialog from '../pages/instance/VersionHistory/Snapshots/dialogs/SnapshotAssignDialog.vue'
import DeviceAssignApplicationDialog from '../pages/team/Devices/dialogs/DeviceAssignApplicationDialog.vue'
import DeviceAssignInstanceDialog from '../pages/team/Devices/dialogs/DeviceAssignInstanceDialog.vue'
import DeviceCredentialsDialog from '../pages/team/Devices/dialogs/DeviceCredentialsDialog.vue'
import TeamDeviceCreateDialog from '../pages/team/Devices/dialogs/TeamDeviceCreateDialog.vue'

import Alerts from '../services/alerts.js'
import Dialog from '../services/dialog.js'
import FfPopover from '../ui-components/components/Popover.vue'
import PopoverItem from '../ui-components/components/PopoverItem.vue'
import FfCheckbox from '../ui-components/components/form/Checkbox.vue'

import { applyLiveState } from '../utils/applyLiveState.js'
import { debounce } from '../utils/eventHandling.js'
import { createPollTimer } from '../utils/timers.js'

import EmptyState from './EmptyState.vue'

import FeatureUnavailable from './banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from './banners/FeatureUnavailableToTeam.vue'

import DevicesStatusBar from './charts/DeviceStatusBar.vue'
import AddDeviceToGroupDialog from './dialogs/device-group-management/AddDeviceToGroupDialog.vue'
import RemoveDeviceFromGroupDialog from './dialogs/device-group-management/RemoveDeviceFromGroupDialog.vue'

import ExpertBuildButton from '@/components/expert/ExpertBuildButton.vue'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useLiveStatusStore } from '@/stores/live-status'
import { useUxDialogStore } from '@/stores/ux-dialog.js'
import { useUxToursStore } from '@/stores/ux-tours.js'

const POLL_TIME = 10000

export default {
    name: 'DevicesBrowser',
    components: {
        ExpertBuildButton,
        FfCheckbox,
        PopoverItem,
        FfPopover,
        ClockIcon,
        Cog8ToothIcon,
        DeviceAssignApplicationDialog,
        DeviceAssignInstanceDialog,
        DeviceCredentialsDialog,
        DropdownMenu,
        FeatureUnavailable,
        FeatureUnavailableToTeam,
        PlusSmallIcon,
        SnapshotAssignDialog,
        TeamDeviceCreateDialog,
        EmptyState,
        DevicesStatusBar
    },
    mixins: [deviceActionsMixin],
    inheritAttrs: false,
    props: {
        // One of the two must be provided
        instance: {
            type: Object,
            required: false,
            default: null
        },
        application: {
            type: Object,
            required: false,
            default: null
        }
    },
    // `loading` tells the parent when the first load starts and ends, so a page that shows this
    // browser as its whole content can hand that to the page loader
    emits: ['instance-updated', 'loading'],
    setup () {
        const { hasPermission } = usePermissions()
        const { statesMap } = useInstanceStates()

        return { hasPermission, statesMap }
    },
    data () {
        return {
            // Page state
            loadingStatuses: true,
            loadingDevices: true,
            creatingDevice: false,
            deletingDevice: false,

            // Devices lists
            devices: new Map(), // devices currently available to be displayed

            checkedDevices: [], // devices currently selected in the table

            // Pagination
            page: 1,
            pageSize: 25,
            totalRows: 0,
            searchTerm: '',
            selectedStatusGroups: [],
            statusFilters: [
                { key: 'running', label: 'Running' },
                { key: 'error', label: 'Error' },
                { key: 'stopped', label: 'Not Running' }
            ],

            sort: {
                key: null,
                direction: 'desc'
            },
            /** @type { import('../utils/timers.js').PollTimer } */
            pollTimer: null,
            deviceEditModalOpened: false,
            deviceModeFilters: {
                fleetMode: false,
                developerMode: false
            }
        }
    },
    computed: {
        loading () {
            return this.loadingStatuses || this.loadingDevices
        },
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        ...mapState(useLiveStatusStore, { liveDeviceMetadata: 'deviceMetadata', statusChannelLive: 'live' }),
        ...mapState(useUxDialogStore, ['dialog']),
        ...mapState(useUxToursStore, ['tours']),
        columns () {
            const columns = [
                { label: 'Remote Instance', key: 'name', sortable: true, component: { is: markRaw(DeviceLink) } },
                { label: 'Status', key: 'lastSeenAt', class: ['w-40'], sortable: true, component: { is: markRaw(DeviceOnlineStatusCell) } },
                { label: 'Type', key: 'type', class: ['w-48'], sortable: true },
                { label: 'Created', key: 'createdAt', class: ['w-48'], sortable: true, component: { is: markRaw(DeviceCreatedAtCell) } },
                { label: 'Mode', key: 'mode', class: ['w-30'], sortable: true, component: { is: markRaw(DeviceModeBadge) } },
            ]

            if (this.displayingTeam) {
                // Show which application/instance the device is assigned to when looking at devices owned by a team
                columns.push({
                    label: 'Assigned To',
                    class: ['w-48'],
                    key: '_ownerSortKey',
                    component: {
                        is: markRaw(DeviceAssignedToLink)
                    }
                })
                if (this.featuresCheck.isDeviceGroupsFeatureEnabled) {
                    columns.push({
                        label: 'Group',
                        key: 'deviceGroup.name',
                        sortable: true
                    })
                }
            } else if (this.displayingInstance) {
                // Show snapshot info when looking at devices owned by an instance
                columns.push(
                    { label: 'Deployed Snapshot', class: ['w-48'], component: { is: markRaw(Snapshot) } }
                )
            } else if (this.displayingApplication && this.featuresCheck.isDeviceGroupsFeatureEnabled) {
                columns.push({
                    label: 'Group',
                    key: 'deviceGroup.name',
                    sortable: true
                })
            }

            return columns
        },
        devicesWithStatuses () {
            const output = Array.from(this.devices.values()).map(device => {
                const statusObject = this.allDeviceStatuses.get(device.id)
                const ownerKey = this.getOwnerSortKeyForDevice(device)
                const context = device.application?.id ? { applicationId: device.application?.id } : {}
                return {
                    hideContextMenu: !this.hasPermission('device:edit', context),
                    ...device,
                    ...statusObject,
                    ...(ownerKey ? { _ownerSortKey: ownerKey } : { _ownerSortKey: undefined }),
                    deviceGroup: device.deviceGroup || { name: 'Ungrouped' }
                }
            })

            return output
        },
        hasLoadedModel () {
            return (
                (this.displayingInstance && !!this.instance?.id) ||
                (this.displayingApplication && !!this.application?.id) ||
                (this.displayingTeam && !!this.team?.id)
            )
        },
        moreThanOnePage () {
            return this.totalRows > this.pageSize
        },
        paginationProps () {
            return {
                page: this.page,
                pageSize: this.pageSize,
                total: this.totalRows
            }
        },
        statusStateFilter () {
            if (this.selectedStatusGroups.length === 0) return null
            return this.selectedStatusGroups.flatMap(group => this.statesMap[group] || [])
        },
        activeFilterCount () {
            const modeCount = (this.deviceModeFilters.fleetMode ? 1 : 0) + (this.deviceModeFilters.developerMode ? 1 : 0)
            return modeCount + this.selectedStatusGroups.length
        },
        remoteInstancesDisabled () {
            return !this.featuresCheck?.isRemoteInstanceFeatureEnabledForPlatform
        },
        teamRuntimeLimitReached () {
            let teamTypeRuntimeLimit = getTeamProperty(this.team, 'runtimes.limit')
            // Uses this.teamDeviceCount as that tracks live updates made in the page
            // that may not have made it to this.team.deviceCount yet
            const currentRuntimeCount = this.teamDeviceCount + this.team.instanceCount
            if (this.team.billing?.trial && !this.team.billing?.active && getTeamProperty(this.team, 'trial.runtimesLimit')) {
                teamTypeRuntimeLimit = getTeamProperty(this.team, 'trial.runtimesLimit')
            }
            return (teamTypeRuntimeLimit > 0 && currentRuntimeCount >= teamTypeRuntimeLimit)
        },
        teamDeviceLimitReached () {
            const teamTypeDeviceLimit = getTeamProperty(this.team, 'devices.limit')
            if (teamTypeDeviceLimit > -1 && this.teamDeviceCount >= teamTypeDeviceLimit) {
                // Device specific limit has been reached
                return true
            }
            return false
        },
        bulkActionsDropdownOptions () {
            const actionsEnabled = this.checkedDevices?.length > 0
            const enableDelete = actionsEnabled && this.hasPermission('team:device:bulk-delete', this.applicationContext)
            const enableMove = actionsEnabled && this.hasPermission('team:device:bulk-edit', this.applicationContext)
            const showRemoveFromInstance = this.displayingInstance || this.displayingTeam
            const showRemoveFromApplication = this.displayingApplication || this.displayingTeam
            const menu = []
            menu.push({ name: 'Move to Instance', action: this.showTeamBulkDeviceMoveToInstanceDialog, disabled: !enableMove })
            menu.push({ name: 'Move to Application', action: this.showTeamBulkDeviceMoveToApplicationDialog, disabled: !enableMove })
            if (this.displayingInstance && showRemoveFromInstance) {
                menu.push({ name: 'Remove from Instance', action: this.showTeamBulkDeviceUnassignDialog, disabled: !enableMove })
            } else if (this.displayingApplication && showRemoveFromApplication) {
                menu.push({ name: 'Remove from Application', action: this.showTeamBulkDeviceUnassignDialog, disabled: !enableMove })
            } else if (this.displayingTeam && (showRemoveFromInstance || showRemoveFromApplication)) {
                menu.push({ name: 'Unassign', action: this.showTeamBulkDeviceUnassignDialog, disabled: !enableMove })
            }

            if (enableMove && !this.displayingInstance && this.featuresCheck.isDeviceGroupsFeatureEnabled) {
                menu.push(null)
                menu.push({ name: 'Assign to Group', action: this.showBulkGroupAssignDialog, disabled: !enableMove })
                menu.push({ name: 'Unassign from Group', action: this.showBulkGroupUnassignDialog, disabled: !enableMove })
            }

            menu.push(null)
            menu.push({ name: 'Delete', class: ['text-red-600!'], action: this.showTeamBulkDeviceDeleteDialog, disabled: !enableDelete })
            return menu
        },
        applicationContext () {
            return {
                application: this.application || this.instance?.application
            }
        }
    },
    watch: {
        loading: {
            handler (loading) {
                this.$emit('loading', loading)
            },
            immediate: true
        },
        instance: 'fullReloadOfData',
        application: 'fullReloadOfData',
        team: 'fullReloadOfData',
        checkedDevices (devices) {
            if (this.dialog?.is?.payload?.devices) {
                this.setDialogDevices(devices)
            }
        },
        liveDeviceMetadata: { handler: 'applyLiveStatus', deep: true },
        statusChannelLive (live) {
            if (live) {
                this.pollTimer?.stop()
            } else {
                this.pollTimer?.start()
            }
        }
    },
    mounted () {
        const statusParam = this.$route.query.status
        if (statusParam) {
            const groups = Array.isArray(statusParam) ? statusParam : [statusParam]
            this.selectedStatusGroups = groups.filter(group => this.statusFilters.some(f => f.key === group))
        }
        this.fullReloadOfData()
        this.pollTimer = createPollTimer(this.pollTimerElapsed, POLL_TIME, !this.statusChannelLive)
    },
    async unmounted () {
        this.pollTimer.stop()
        if (this.deviceCountDeltaSincePageLoad !== 0) {
            // Trigger a refresh of team info to resync following device
            // changes
            await useContextStore().refreshTeam()
        }
    },
    methods: {
        ...mapActions(useUxDialogStore, ['setDialogDevices']),
        applyLiveStatus () {
            for (const id of this.allDeviceStatuses.keys()) {
                const meta = this.liveDeviceMetadata[id]
                if (!meta) continue
                const { status: state, onlineStatus } = meta
                const statusObj = this.allDeviceStatuses.get(id)
                if (statusObj.status !== state || (onlineStatus && statusObj.onlineStatus !== onlineStatus)) {
                    this.allDeviceStatuses.set(id, applyLiveState(statusObj, state, { device: true, onlineStatus }))
                }
                const device = this.devices.get(id)
                if (device && (device.status !== state || (onlineStatus && device.onlineStatus !== onlineStatus))) {
                    this.devices.set(id, applyLiveState(device, state, { device: true, onlineStatus }))
                }
            }
        },
        pollTimerElapsed: async function () {
            this.pollTimer.pause()
            try {
                await this.pollForDeviceStatuses()
            } finally {
                this.pollTimer.resume()
            }
        },

        /**
         * filter: Object containing keys:
         *  - devices: an array of device ids
         *  - property: which filter row is being applied, e.g. status or lastseen
         *  - bucket: which value of this property are we filtering on from the buckets in the status bar
         */
        applyFilter (filter) {
            this.filter = filter
            this.page = 1
            this.deviceModeFilters = {
                fleetMode: false,
                developerMode: false
            }
            if (this.selectedStatusGroups.length) {
                this.selectedStatusGroups = []
                this.$router.replace({ query: { ...this.$route.query, status: undefined } })
            }
            this.doFilterServerSide()
        },

        toggleStatusGroup (key) {
            const index = this.selectedStatusGroups.indexOf(key)
            if (index === -1) {
                this.selectedStatusGroups.push(key)
            } else {
                this.selectedStatusGroups.splice(index, 1)
            }
            this.$router.replace({
                query: {
                    ...this.$route.query,
                    status: this.selectedStatusGroups.length ? this.selectedStatusGroups : undefined
                }
            })
            this.filter = null
            this.page = 1
            this.doFilterServerSide()
        },

        updateSearch (searchTerm) {
            this.searchTerm = searchTerm
            this.page = 1
            this.doSearchServerSide()
        },

        updateSort (key, direction) {
            this.sort.key = key
            this.sort.direction = direction
            this.page = 1
            this.doSortServerSide()
        },

        onPageChange (page) {
            this.page = page
            this.loadDevices(true)
        },

        onPageSizeChange (pageSize) {
            this.pageSize = pageSize
            this.page = 1
            this.loadDevices(true)
        },

        doFilterServerSide: debounce(function () {
            this.loadDevices(true)
        }, 50),

        doSearchServerSide: debounce(function () {
            this.loadDevices(true)
        }, 150),

        doSortServerSide: debounce(function () {
            this.loadDevices(true)
        }, 50),

        showCreateDeviceDialog () {
            const showApplicationsList = this.displayingTeam
            this.deviceEditModalOpened = true
            this.$nextTick(() => this.$refs.teamDeviceCreateDialog.show(null, this.instance, this.application, showApplicationsList))
        },

        showEditDeviceDialog (device) {
            // overrides the deviceActionsMixin method
            this.deviceEditModalOpened = true
            const showApplicationsList = this.displayingTeam
            this.$nextTick(() => this.$refs.teamDeviceCreateDialog.show(device,
                null,
                device.application ?? null,
                showApplicationsList))
        },

        confirmBulkDelete () {
            // do the delete
            teamApi.bulkDeviceDelete(this.team?.id, this.checkedDevices.map(device => device.id))
                .then(() => {
                    Alerts.emit('Remote Instances successfully deleted.', 'confirmation')
                    this.fullReloadOfData()
                })
                .catch((error) => {
                    Alerts.emit('Error deleting devices: ' + error.message, 'error')
                })
        },

        showTeamBulkDeviceDeleteDialog () {
            this.$refs.teamBulkDeviceDeleteDialog.show()
        },

        showTeamBulkDeviceUnassignDialog () {
            this.$refs.devicesMoveNoOwnerDialog.show()
        },

        showTeamBulkDeviceMoveToInstanceDialog () {
            this.$refs.deviceAssignInstanceDialog.show(this.checkedDevices)
        },

        showTeamBulkDeviceMoveToApplicationDialog () {
            this.$refs.deviceAssignApplicationDialog.show(this.checkedDevices)
        },

        showBulkGroupUnassignDialog () {
            Dialog.show({
                header: 'Remove selected Remote Instances from their respective groups?',
                kind: 'danger',
                is: {
                    component: markRaw(RemoveDeviceFromGroupDialog),
                    payload: {
                        devices: this.checkedDevices
                    },
                    on: {
                        'selection-removed': this.removeFromSelection
                    }
                },
                confirmLabel: 'Confirm'
            }, () => teamApi.bulkDeviceMove(this.team.id, this.checkedDevices.map(device => device.id), 'group', '')
                .then(() => this.fullReloadOfData())
                .catch(e => e)
            )
        },

        showBulkGroupAssignDialog () {
            let selectedDeviceGroup

            Dialog.show({
                header: 'Add Remote Instances to a group',
                kind: 'danger',
                is: {
                    component: markRaw(AddDeviceToGroupDialog),
                    payload: {
                        devices: this.checkedDevices
                    },
                    on: {
                        selected (selection) {
                            selectedDeviceGroup = selection
                        },
                        'selection-removed': this.removeFromSelection
                    }
                },
                confirmLabel: 'Confirm'
            }, async () => {
                return teamApi.bulkDeviceMove(this.team.id, this.checkedDevices.map(device => device.id), 'group', selectedDeviceGroup)
                    .then(() => Alerts.emit('Successfully assigned Remote Instances.', 'confirmation'))
                    .catch(e => {
                        if (e.response?.data?.code === 'invalid_input' && e.response?.data?.error) {
                            Alerts.emit(e.response.data.error, 'warning')
                        } else Alerts.emit('Something went wrong.', 'warning')

                        console.error(e)
                    })
                    .finally(() => this.fullReloadOfData())
            })
        },

        showSelectTargetSnapshotDialog () {
            this.$refs.snapshotAssignDialog.show()
        },

        async assignDevice (device, instanceId) {
            const updatedDevice = await deviceApi.updateDevice(device.id, { instance: instanceId })

            Alerts.emit('Remote Instance successfully assigned to instance.', 'confirmation')

            this.updateLocalCopyOfDevice({ ...device, ...updatedDevice })
        },

        async assignDeviceToApplication (device, applicationId) {
            const updatedDevice = await deviceApi.updateDevice(device.id, { application: applicationId, instance: null })

            Alerts.emit('Remote Instance successfully assigned to application.', 'confirmation')

            this.updateLocalCopyOfDevice({ ...device, ...updatedDevice })
        },

        /**
         * @param {Array<object>} devices - Array of devices to move
         * @param {string} instance - ID of the instance to move the devices to
         */
        async moveDevicesToInstance (devices, instance) {
            const deviceIds = devices.map(device => device.id)
            const data = await teamApi.bulkDeviceMove(this.team.id, deviceIds, 'instance', instance)
            if (data?.devices.length) {
                Alerts.emit('Remote Instance successfully moved.', 'confirmation')
                data.devices.forEach(updatedDevice => {
                    const device = this.devices.get(updatedDevice.id)
                    // ensure the updated device has `instance` and `application` set so that the local copy is updated correctly
                    const ensureProps = { instance: updatedDevice.instance || null, application: updatedDevice.application || null }
                    this.updateLocalCopyOfDevice({ ...device, ...updatedDevice, ...ensureProps })
                })
            }
        },

        /**
         * @param {Array<object>} devices - Array of devices to move
         * @param {string} application - ID of the application to move the devices to
         */
        async moveDevicesToApplication (devices, application) {
            const deviceIds = devices.map(device => device.id)
            teamApi.bulkDeviceMove(this.team.id, deviceIds, 'application', application)
                .then(() => Alerts.emit('Remote Instances successfully moved.', 'confirmation'))
                .catch((e) => {
                    if (e.response?.data?.code === 'invalid_input' && e.response?.data?.error) {
                        Alerts.emit(e.response.data.error, 'warning')
                    } else Alerts.emit('Something went wrong.', 'warning')

                    console.error(e)
                })
                .finally(() => this.fullReloadOfData())
        },

        /**
         * @param {Array<object>} devices - Array of devices to move
         */
        async moveDevicesToUnassigned (devices) {
            const deviceIds = devices.map(device => device.id)
            teamApi.bulkDeviceMove(this.team.id, deviceIds, 'unassigned')
                .then(() => Alerts.emit('Remote Instances successfully unassigned.', 'confirmation'))
                .catch((e) => {
                    if (e.response?.data?.code === 'invalid_input' && e.response?.data?.error) {
                        Alerts.emit(e.response.data.error, 'warning')
                    } else Alerts.emit('Something went wrong.', 'warning')

                    console.error(e)
                })
                .finally(() => this.fullReloadOfData())
        },

        // Device loading
        fullReloadOfData () {
            this.checkedDevices = []
            this.page = 1
            this.loadDevices(true)
            this.pollForDeviceStatuses(true)
        },

        async loadDevices (reset) {
            if (this.hasLoadedModel) {
                await this.fetchDevices(reset)
            }
        },

        async pollForDeviceStatuses (reset) {
            if (this.hasLoadedModel) {
                await this.fetchAllDeviceStatuses(reset)
            }
        },

        async fetchDevices () {
            /// Params to send to the server
            const extraParams = {
                page: this.page
            }

            // Specific filtering
            const filterParts = []
            if (this.filter?.property && this.filter?.bucket) {
                filterParts.push(`${this.filter.property}:${this.filter.bucket}`)
            }
            if (this.statusStateFilter) {
                filterParts.push(`status:${this.statusStateFilter.join('|')}`)
            }
            const modeFilter = this.deviceModeFilters.fleetMode
                ? 'autonomous'
                : (this.deviceModeFilters.developerMode ? 'developer' : null)
            if (modeFilter) {
                filterParts.push(`mode:${modeFilter}`)
            }
            if (filterParts.length) {
                extraParams.filters = filterParts.join(',')
            }

            // Search and sort
            if (this.searchTerm) {
                extraParams.query = this.searchTerm
            }
            if (this.sort.key) {
                extraParams.sort = this.sort.key
                if (this.sort.direction) {
                    extraParams.dir = this.sort.direction
                }
            }

            const data = await this.fetchData(this.pageSize, extraParams)

            const nextDevices = new Map()
            data.devices.forEach(device => {
                nextDevices.set(device.id, device)
            })
            this.devices = nextDevices

            // Pagination — prefer the new meta.total field, fall back to count for safety.
            this.totalRows = data.meta?.total ?? data.count ?? data.devices.length

            this.loadingDevices = false
        },

        getOwnerSortKeyForDevice (device) {
            if (!this.displayingTeam) {
                return null
            }

            if (device.ownerType === 'application') {
                return 'Application:' + device.application?.name || 'No Name'
            }

            if (device.ownerType === 'instance') {
                return 'Instance:' + device.instance?.name || 'No Name'
            }

            return 'Unassigned'
        },

        onFilterClick (filter) {
            const enabled = !this.deviceModeFilters[filter]
            // Fleet and developer mode remain mutually exclusive
            this.deviceModeFilters = {
                fleetMode: filter === 'fleetMode' ? enabled : false,
                developerMode: filter === 'developerMode' ? enabled : false
            }
            this.filter = null
            this.page = 1
            this.doFilterServerSide()
        },

        removeFromSelection (device) {
            this.$refs.table.toggleRowCheck(device)
        }
    }
}
</script>

<style scoped lang="scss">
.device-filters-panel {
    white-space: nowrap;

    .device-filters-heading {
        display: block;
        padding: 10px 20px 4px;
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: var(--ff-color-text-subtle);
    }
}
.ff-dialog-content .ff-devices-ul {
    list-style-type: disc;
    list-style-position: inside;
    columns: 2;
}
.ff-dialog-content .ff-devices-ul li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

// Viewport-based responsive behavior (matches Tailwind sm: breakpoint)
// Hide button text on narrow viewports (< 640px)
@media (max-width: 639px) {
  .target-snapshot-text,
  .add-remote-instance-text,
  .bulk-actions-text {
    display: none;
  }
}

// Show button text on wider viewports (>= 640px)
@media (min-width: 640px) {
  .target-snapshot-text,
  .add-remote-instance-text,
  .bulk-actions-text {
    display: inline;
  }
}

// Container query for drawer context - responsive button behavior
// Breakpoint matches DRAWER_MOBILE_BREAKPOINT constant in Editor/index.vue
// These override viewport-based rules when inside the drawer
@container drawer (max-width: 639px) {
  // Hide text when drawer is narrow - icon-only mode
  .target-snapshot-text,
  .add-remote-instance-text,
  .bulk-actions-text {
    display: none;
  }

  // Adjust button padding for icon-only mode to prevent excessive spacing
  .ff-btn[data-action="change-target-snapshot"],
  .ff-btn[data-action="register-device"] {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }
}

@container drawer (min-width: 640px) {
  // Show text when drawer is wide enough
  .target-snapshot-text,
  .add-remote-instance-text,
  .bulk-actions-text {
    display: inline;
  }
}

// Status bars layout - responsive to both viewport and container
.devices-status-bars-container {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

// On wider viewports (>= 640px), show side-by-side
@media (min-width: 640px) {
  .devices-status-bars-container {
    flex-direction: row;

    > * {
      flex: 1;
    }
  }
}

// Container query for drawer context
// Breakpoint matches DRAWER_MOBILE_BREAKPOINT constant in Editor/index.vue
@container drawer (max-width: 639px) {
  .devices-status-bars-container {
    flex-direction: column;

    > * {
      flex: none;
    }
  }
}

@container drawer (min-width: 640px) {
  .devices-status-bars-container {
    flex-direction: row;

    > * {
      flex: 1;
    }
  }
}
</style>
