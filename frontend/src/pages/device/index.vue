<template>
    <!-- the page layout is there from the start so it can show the page loader while the remote
         instance is fetched (see the device watcher); it adds no header or padding of its own -->
    <ff-page no-padding>
        <div v-if="device" class="ff-with-status-header flex-1 flex flex-col overflow-auto">
            <Teleport v-if="mounted" to="#platform-banner">
                <SubscriptionExpiredBanner :team="team" />
                <TeamTrialBanner v-if="team.billing?.trial" :team="team" />
                <TeamBanner :team="team" />
            </Teleport>
            <SectionNavigationHeader :tabs="navigation">
                <template #breadcrumbs>
                    <ff-nav-breadcrumb :to="{name: 'team-remote-instances', params: {team_slug: team.slug}}">Remote Instances</ff-nav-breadcrumb>
                    <ff-nav-breadcrumb>{{ device.name }}</ff-nav-breadcrumb>
                </template>
                <template #status>
                    <div class="flex flex-wrap gap-2">
                        <DeviceOnlineStatusCell
                            :onlineStatus="device.onlineStatus"
                            :status="device.status"
                            :lastSeenAt="device.lastSeenAt"
                        />
                        <DeviceModeBadge v-if="isDevModeAvailable " :mode="device.mode" />
                        <div v-if="isLiteAgent" class="forge-badge">
                            <span class="inline-flex space-x-2 items-center">
                                <span class="ml-1"> Lite Agent</span>
                            </span>
                        </div>
                    </div>
                </template>
                <template #context>
                    <div v-if="device?.ownerType === 'application' && device.application" data-el="device-assigned-application">
                        Application:
                        <ff-team-link :to="{name: 'application', params: {id: device.application?.id}}" class="text-blue-600 cursor-pointer hover:text-blue-700 hover:underline">{{ device.application?.name }}</ff-team-link>
                    </div>
                    <div v-else-if="device?.ownerType === 'instance' && device.instance" data-el="device-assigned-instance">
                        Instance:
                        <ff-team-link :to="{name: 'instance', params: {id: device.instance.id}}" class="text-blue-600 cursor-pointer hover:text-blue-700 hover:underline">{{ device.instance.name }}</ff-team-link>
                    </div>
                    <div v-else data-el="device-assigned-none">
                        <span class="italic">No Application or Instance Assigned</span> - <a class="ff-link" data-action="assign-device" @click="openAssignmentDialog">Assign</a>
                    </div>
                </template>
                <template #tools>
                    <!--
                    div style 34px is a workaround to prevent the Device Editor button growing taller than adjacent
                    button (size difference is caused by odd padding in the toggle button, which though not visible
                    is still there and affects the button height in this div group)
                -->
                    <div class="flex gap-2 align-center" style="height: 34px;">
                        <template v-if="isDevModeAvailable">
                            <template v-if="neverConnected && !isLiteAgent">
                                <FinishSetupButton
                                    v-if="hasPermission('device:create', {application: device.application})"
                                    :is-primary="neverConnected"
                                    :device="device"
                                />
                            </template>
                            <template v-else>
                                <DeveloperModeToggle
                                    data-el="device-devmode-toggle"
                                    :device="device"
                                    :disabled="disableModeToggle"
                                    :disabledReason="disableModeToggleReason"
                                    @mode-change="setDeviceMode"
                                />
                                <device-editor-link
                                    :device="device"
                                    :title="editorLinkTitle"
                                    :disabled="!editorAvailable"
                                    :primary="editorAvailable"
                                    data-action="open-editor"
                                    @open-immersive-editor="openTunnel({launchEditor: true, event: $event, immersive: true})"
                                    @open-editor="openTunnel({launchEditor: true, event: $event, immersive: false})"
                                />
                            </template>
                        </template>
                        <DropdownMenu
                            v-if="hasPermission('device:change-status', permissionContext) && actionsDropdownOptions.length"
                            data-el="device-actions-dropdown"
                            :buttonClass="`ff-btn ff-btn-icon ${ actionsButtonKind }`"
                            :options="actionsDropdownOptions"
                        >
                            <Cog8ToothIcon class="ff-btn--icon ff-btn--icon-left" />
                            Actions
                        </DropdownMenu>
                    </div>
                </template>
            </SectionNavigationHeader>
            <div class="mt-4 sm:mt-8 flex-1 flex flex-col overflow-auto">
                <Teleport v-if="mounted && isVisitingAdmin" to="#platform-banner">
                    <div class="ff-banner" data-el="banner-device-as-admin">You are viewing this device as an Administrator</div>
                </Teleport>
                <div class="px-3 pb-3 md:px-6 md:pb-6 flex-1 flex flex-col overflow-auto">
                    <router-view :instance="device.instance" :closingTunnel="closingTunnel" :openingTunnel="openingTunnel" :device="device" @device-updated="loadDevice" @close-tunnel="closeTunnel" @open-tunnel="openTunnel" @device-refresh="deviceRefresh" @assign-device="openAssignmentDialog" />
                </div>
            </div>
            <!-- Dialogs -->
            <!-- device tunnel connecting -->
            <ff-dialog ref="dialog" data-el="establish-device-tunnel-dialog" header="Preparing the connection...">
                <template #default>
                    <div class="flex flex-col ml-6 mr-6">
                        <div class="mb-4">
                            <p>Connecting to the device</p>
                        </div>
                        <div class="flex justify-between items-center">
                            <div class="flex text-center">
                                <img class="h-16 w-16" src="../../images/pictograms/cloud_teal.png">
                            </div>
                            <div class="grow m-4">
                                <div class="w-full">
                                    <div class="h-1 w-full bg-teal-200 overflow-hidden">
                                        <div kind="secondary" class="progress w-full h-full bg-teal-800 left-right" />
                                    </div>
                                </div>
                            </div>
                            <div class="flex text-center">
                                <img class="h-16 w-16" src="../../images/pictograms/devices_red.png">
                            </div>
                        </div>
                    </div>
                </template>
                <template #actions>
                    <ff-button data-action="tunnel-connect-cancel" kind="secondary" class="ml-4" @click="closeTunnel()">Cancel</ff-button>
                </template>
            </ff-dialog>
            <AssignDeviceDialog
                v-if="notAssigned"
                ref="assignment-dialog"
                data-el="assignment-dialog"
                @assign-option-selected="assignOptionSelected"
            />
            <DeviceAssignInstanceDialog
                v-if="notAssigned"
                ref="deviceAssignInstanceDialog"
                data-el="assignment-dialog-instance"
                @assign-device="assignDeviceToInstance"
            />
            <DeviceAssignApplicationDialog
                v-if="notAssigned"
                ref="deviceAssignApplicationDialog"
                data-el="assignment-dialog-application"
                @assign-device="assignDeviceToApplication"
            />
        </div>
    </ff-page>
</template>

<script>

import { Cog8ToothIcon } from '@heroicons/vue/20/solid/index.js'
import { mapActions, mapState } from 'pinia'
import semver from 'semver'

import deviceApi from '../../api/devices.js'
import DropdownMenu from '../../components/DropdownMenu.vue'
import FinishSetupButton from '../../components/FinishSetup.vue'
import SectionNavigationHeader from '../../components/SectionNavigationHeader.vue'
import SubscriptionExpiredBanner from '../../components/banners/SubscriptionExpired.vue'
import TeamBanner from '../../components/banners/TeamBanner.vue'
import TeamTrialBanner from '../../components/banners/TeamTrial.vue'
import { useInstanceStates } from '../../composables/InstanceStates.js'
import { useNavigationHelper } from '../../composables/NavigationHelper.js'
import usePermissions from '../../composables/Permissions.js'
import deviceActionsMixin from '../../mixins/DeviceActions.js'

import Alerts from '../../services/alerts.js'
import Dialog from '../../services/dialog.js'

import { DeviceStateMutator } from '../../utils/DeviceStateMutator.js'
import { applyLiveState } from '../../utils/applyLiveState.js'
import { createPollTimer } from '../../utils/timers.js'

import DeviceAssignApplicationDialog from '../team/Devices/dialogs/DeviceAssignApplicationDialog.vue'
import DeviceAssignInstanceDialog from '../team/Devices/dialogs/DeviceAssignInstanceDialog.vue'

import AssignDeviceDialog from './components/AssignDeviceDialog.vue'

import DeveloperModeToggle from './components/DeveloperModeToggle.vue'
import DeviceEditorLink from './components/DeviceEditorLink.vue'
import DeviceModeBadge from './components/DeviceModeBadge.vue'
import DeviceOnlineStatusCell from './components/DeviceOnlineStatusCell.vue'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useAccountStore } from '@/stores/account.js'
import { useContextStore } from '@/stores/context.js'
import { useLiveStatusStore } from '@/stores/live-status'

import { useUxLoadingStore } from '@/stores/ux-loading.js'
import { useUxStore } from '@/stores/ux.js'

// constants
const POLL_TIME = 5000

export default {
    name: 'DevicePage',
    components: {
        Cog8ToothIcon,
        DeviceEditorLink,
        FinishSetupButton,
        DeveloperModeToggle,
        DeviceModeBadge,
        DeviceOnlineStatusCell,
        DropdownMenu,
        SectionNavigationHeader,
        SubscriptionExpiredBanner,
        TeamBanner,
        TeamTrialBanner,
        AssignDeviceDialog,
        DeviceAssignApplicationDialog,
        DeviceAssignInstanceDialog
    },
    mixins: [deviceActionsMixin],
    setup () {
        const { hasPermission, isVisitingAdmin } = usePermissions()
        const { navigateTo, openInANewTab } = useNavigationHelper()
        const { isTransitionState } = useInstanceStates()

        return { hasPermission, isVisitingAdmin, navigateTo, openInANewTab, isTransitionState }
    },
    data: function () {
        return {
            mounted: false,
            device: null,
            agentSupportsDeviceAccess: false,
            agentSupportsActions: false,
            openingTunnel: false,
            closingTunnel: false,
            /** @type {import('../../utils/timers.js').PollTimer} */
            pollTimer: null,
            /** @type {DeviceStateMutator} */
            deviceStateMutator: null
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        pageLoading () {
            return !this.device
        },
        ...mapState(useAccountSettingsStore, ['features']),
        ...mapState(useLiveStatusStore, { liveDeviceMetadata: 'deviceMetadata', statusChannelLive: 'live' }),
        actionsButtonKind () {
            switch (true) {
            case this.neverConnected:
                return 'ff-btn--secondary'
            case this.editorAvailable:
                return 'ff-btn--secondary'
            default:
                return 'ff-btn--primary'
            }
        },
        permissionContext () {
            if (this.device?.ownerType === 'application' || this.device?.ownerType === 'instance') {
                return { application: this.device.application }
            }
            return {}
        },
        isDevModeAvailable: function () {
            return !!this.features.deviceEditor
        },
        isLiteAgent: function () {
            return this.device?.agentType === 'lite'
        },
        isLiteAgentVersionSupported: function () {
            return this.device.agentVersion && semver.gte(this.device.agentVersion, '4.1.0')
        },
        developerMode: function () {
            return this.device && this.agentSupportsDeviceAccess && this.device.mode === 'developer'
        },
        deviceRunning () {
            return this.device?.status === 'running'
        },
        disableModeToggle: function () {
            return !this.isDevModeAvailable ||
                !this.device ||
                !this.agentSupportsDeviceAccess ||
                !this.hasPermission('device:editor', this.permissionContext) ||
                (this.isLiteAgent && !this.isLiteAgentVersionSupported)
        },
        disableModeToggleReason: function () {
            if (!this.device) {
                return 'No Device selected'
            }
            if (!this.agentSupportsDeviceAccess) {
                return 'Device Agent V0.8 or greater is required'
            }
            if (this.isLiteAgent) {
                return 'Device is a Lite Agent, which does not support Fleet Mode'
            }
            if (!this.hasPermission('device:editor', this.permissionContext)) {
                return 'Only an Owner or Member can change the Device Mode'
            }
            return undefined
        },
        editorAvailable: function () {
            return this.isDevModeAvailable &&
                this.device &&
                this.agentSupportsDeviceAccess &&
                this.developerMode &&
                this.device.status === 'running' &&
                !this.isLiteAgent &&
                this.hasPermission('device:editor', this.permissionContext)
        },
        editorLinkTitle: function () {
            if (!this.hasPermission('device:editor', this.permissionContext)) {
                return 'Only an Owner or Member can open the Device Editor'
            }
            return !this.editorAvailable ? 'You can edit flows directly when Developer Mode is enabled, and your Edge Instance is connected.' : 'Open Edge Instance Editor'
        },
        deviceEditorURL: function () {
            return this.device.editor?.url || ''
        },
        neverConnected () {
            return !this.device.lastSeenAt
        },
        notAssigned () {
            const device = this.device
            const hasApplication = device?.ownerType === 'application' && device.application
            const hasInstance = device?.ownerType === 'instance' && device.instance
            return !hasApplication && !hasInstance
        },
        navigation () {
            return [
                {
                    label: 'Overview',
                    to: { name: 'device-overview' },
                    tag: 'device-overview'
                },
                {
                    label: 'Version History',
                    to: {
                        name: 'device-version-history',
                        params: { id: this.$route.params.id }
                    },
                    tag: 'version-history'
                },
                {
                    label: 'Audit Log',
                    to: { name: 'device-audit-log' },
                    tag: 'device-audit-log'
                },
                {
                    label: 'Node-RED Logs',
                    to: { name: 'device-logs' },
                    tag: 'device-logs'
                    // icon: CommandLineIcon
                },
                {
                    label: 'Performance',
                    to: { name: 'device-performance' },
                    tag: 'device-performance'
                },
                {
                    label: 'Settings',
                    to: { name: 'device-settings' },
                    tag: 'device-settings'
                },
                {
                    label: 'Developer Mode',
                    to: { name: 'device-developer-mode' },
                    tag: 'device-devmode',
                    hidden: !(this.isDevModeAvailable && this.device.mode === 'developer')
                }
            ]
        },
        actionsDropdownOptions () {
            const flowActionsDisabled = !(this.device.status !== 'suspended')

            const deviceStateChanging = this.device.pendingStateChange || this.device.optimisticStateChange

            const result = [
                // Start and Suspend are disabled until resolution of the feature is complete
                // See comments in #3292
                // {
                //     name: 'Start',
                //     action: this.startDevice,
                //     disabled: deviceStateChanging || this.deviceRunning
                // },
                // { name: 'Suspend', class: ['text-red-700'], action: this.showConfirmSuspendDialog, disabled: deviceStateChanging || flowActionsDisabled }
            ]

            // TODO: if isLiteAgent, check the version and only restart if supported - version number TDB
            if (!this.neverConnected) {
                // if we've never connected, we know we can't restart
                result.push({ name: 'Restart', action: this.restartDevice, disabled: deviceStateChanging || flowActionsDisabled })
            }

            if (this.hasPermission('device:delete', this.permissionContext)) {
                result.push(null)
                result.push({ name: 'Delete', class: ['text-red-700'], action: this.showConfirmDeleteDialog })
            }

            return result
        }
    },
    watch: {
        device: 'deviceChanged',
        // nothing fetched yet: the page loader covers the page until the remote instance is in
        pageLoading: {
            handler (pageLoading) {
                this.setPageLoader(pageLoading, 'Loading Remote Instance')
            },
            immediate: true
        },
        liveDeviceMetadata: { handler: 'applyLiveStatus', deep: true },
        statusChannelLive (live) {
            if (live) {
                this.pollTimer?.stop()
            } else if (this.pollTimer) {
                this.pollTimer.start()
            } else {
                this.pollTimer = createPollTimer(this.pollTimerElapsed, POLL_TIME)
            }
        }
    },
    async mounted () {
        this.mounted = true
        await this.loadDevice()
    },
    beforeUnmount () {
        // the flag is shared by every page, so a page leaving mid-load must not leave it on
        this.setPageLoader(false)
        this.setContextualDevice(null)
    },
    unmounted () {
        this.pollTimer?.stop()
        clearTimeout(this.openTunnelTimeout)
    },
    methods: {
        ...mapActions(useUxStore, ['validateUserAction']),
        ...mapActions(useUxLoadingStore, ['setPageLoader']),
        ...mapActions(useContextStore, {
            setContextualDevice: 'setDevice',
        }),
        applyLiveStatus () {
            const meta = this.liveDeviceMetadata[this.device?.id]
            if (!meta || (this.device?.status === meta.status && this.device?.onlineStatus === meta.onlineStatus)) return
            this.device = applyLiveState(this.device, meta.status, { device: true, clearFlags: true, onlineStatus: meta.onlineStatus })
        },
        pollTimerElapsed: async function () {
            // Only refresh device via the timer if we are on the overview page, developer mode page
            // the device status is empty or the device is in a transition state
            // This is to prevent settings pages from refreshing the device state while modifying settings
            // See `watch: { device: { handler () ...  in pages/device/Settings/General.vue for why that happens
            const settingsPages = ['device-overview', 'device-developer-mode']
            try {
                if (settingsPages.includes(this.$route.name)) {
                    await this.loadDevice()
                } else if (typeof this.device?.status === 'undefined') {
                    await this.loadDevice()
                } else if (this.isTransitionState(this.device?.status)) {
                    await this.loadDevice()
                }
            } catch (err) {
                if (err.response.status === 404) {
                    this.pollTimer?.stop()
                }
            }
        },
        loadDevice: async function () {
            try {
                this.device = await deviceApi.getDevice(this.$route.params.id)
            } catch (err) {
                if (err.status === 403) {
                    this.pollTimer?.stop()
                    clearTimeout(this.openTunnelTimeout)
                    return this.$router.push({ name: 'home' })
                }
            }
            if (!this.pollTimer && !this.statusChannelLive) {
                this.pollTimer = createPollTimer(this.pollTimerElapsed, POLL_TIME)
            }

            if (this.deviceStateMutator) {
                this.deviceStateMutator.clearState()
            }
            this.agentSupportsDeviceAccess = this.device.agentVersion && semver.gte(this.device.agentVersion, '0.8.0')
            this.agentSupportsActions = this.device.agentVersion && semver.gte(this.device.agentVersion, '2.3.0')
            useAccountStore().setTeam(this.device.team.slug)
        },
        deviceRefresh: async function () {
            if (this.pollTimer?.running) {
                // If the poll timer is running, we don't need to manually refresh the device
                return
            }
            this.loadDevice()
        },
        showOpenEditorDialog: async function () {
            this.$refs['open-editor-dialog'].show()
        },
        setDeviceMode: async function (newMode, callback) {
            try {
                if (newMode !== 'autonomous' && newMode !== 'developer') {
                    throw new Error('Unsupported mode')
                }
                // call to close tunnel regardless of selected mode being set
                const disableResult = await deviceApi.disableEditorTunnel(this.device.id)
                // set the selected mode
                const setModeResult = await deviceApi.setMode(this.device.id, newMode)
                // update the device properties to reflect immediate status
                this.device.editor = {
                    enabled: !!disableResult?.editor?.enabled,
                    connected: !!disableResult?.editor?.connected,
                    url: disableResult?.editor?.url
                }
                this.device.mode = setModeResult?.mode
                callback(null, setModeResult)
            } catch (error) {
                if (callback) {
                    callback(error)
                } else {
                    throw new Error('Unknown mode')
                }
            }
        },
        openAssignmentDialog () {
            this.$refs['assignment-dialog'].show()
        },
        assignOptionSelected (option) {
            if (option === 'instance') {
                this.$refs.deviceAssignInstanceDialog.show(this.device)
            } else if (option === 'application') {
                this.$refs.deviceAssignApplicationDialog.show(this.device)
            }
        },
        async assignDeviceToInstance (device, instanceId) {
            this.device = await deviceApi.updateDevice(device.id, { instance: instanceId })

            Alerts.emit('Device successfully assigned to instance.', 'confirmation')
        },

        async assignDeviceToApplication (device, applicationId) {
            this.device = await deviceApi.updateDevice(device.id, { application: applicationId, instance: null })

            Alerts.emit('Device successfully assigned to application.', 'confirmation')
        },
        openEditor ({ event = null, immersive = false } = {}) {
            this.validateUserAction('hasOpenedDeviceEditor')
            if (!immersive) {
                this.openInANewTab(this.deviceEditorURL, `device-editor-${this.device.id}`)
            } else {
                this.navigateTo({ name: 'device-editor' }, event, { target: `device-editor-${this.device.id}` })
            }
        },
        async openTunnel ({
            event,
            immersive = true,
            launchEditor = false
        } = {}) {
            try {
                if (this.deviceRunning) {
                    if (this.device.editor?.enabled && this.device.editor?.connected && this.device.editor?.local) {
                        this.openEditor({ event, immersive })
                    } else {
                        this.openingTunnel = true
                        this.$refs.dialog.show()

                        // Polls the tunnel status until we see it connected to the
                        // 'local' platform instance - will give up after 10 attempts
                        const pollTunnelStatus = (done, attempt = 0, timeout = 500) => {
                            if (attempt < 10) {
                                this.openTunnelTimeout = setTimeout(async () => {
                                    await this.loadDevice()
                                    if (this.device.editor?.enabled && this.device.editor?.connected) {
                                        if (this.device.editor?.local) {
                                            if (launchEditor) {
                                                this.openEditor({ event, immersive })
                                            }
                                        } else {
                                            pollTunnelStatus(done, attempt + 1, 200)
                                            return
                                        }
                                    }
                                    done()
                                }, timeout)
                            }
                        }

                        try {
                            if (!this.device.editor?.enabled || !this.device.editor?.connected) {
                                // * Enable Device Editor (Step 1) - (browser->frontendApi) User clicks button to "Enable Editor"
                                const result = await deviceApi.enableEditorTunnel(this.device.id)
                                this.updateTunnelStatus(result)
                            }
                            pollTunnelStatus(() => {
                                this.$refs.dialog.close()
                                this.openingTunnel = false
                            })
                        } catch (err) {
                            this.$refs.dialog?.close()
                            this.openingTunnel = false

                            const enhancedError = new Error(`Failed to enable device editor tunnel: ${err.message}`)
                            enhancedError.originalError = err
                            enhancedError.deviceId = this.device?.id
                            enhancedError.deviceStatus = this.device?.status
                            enhancedError.context = 'openTunnel'

                            throw enhancedError
                        }
                    }
                } else {
                    Alerts.emit('Unable to establish a connection to the device. Please check it is connected and running then try again', 'warning', 7500)
                }
            } catch (err) {
                console.warn('Error in openTunnel', err)
                if (Object.hasOwnProperty.call(err, 'context') && err.context === 'openTunnel') {
                    throw err
                }
            }
        },
        async closeTunnel () {
            this.closingTunnel = true
            this.$refs.dialog.close()
            clearTimeout(this.openTunnelTimeout)
            try {
                const result = await deviceApi.disableEditorTunnel(this.device.id)
                this.updateTunnelStatus(result)
                this.loadDevice(this.loadDevice())
            } finally {
                this.closingTunnel = false
            }
        },
        updateTunnelStatus (status) {
            this.device.editor = this.device.editor || {}
            this.device.editor.url = status.url
            this.device.editor.enabled = !!status.enabled
            this.device.editor.connected = !!status.connected
        },
        deviceChanged () {
            this.deviceStateMutator = new DeviceStateMutator(this.device)
            this.setContextualDevice(this.device)
        },
        showConfirmDeleteDialog () {
            Dialog.show({
                header: 'Delete Device',
                kind: 'danger',
                text: 'Are you sure you want to delete this device? Once deleted, there is no going back.',
                confirmLabel: 'Delete'
            }, async () => {
                try {
                    await deviceApi.deleteDevice(this.device.id)
                    Alerts.emit('Successfully deleted the device', 'confirmation')
                    // Trigger a refresh of team info to resync following device changes
                    await useContextStore().refreshTeam()
                    this.$router.push({ name: 'team-remote-instances', params: { team_slug: this.team.slug } })
                } catch (err) {
                    Alerts.emit('Failed to delete device: ' + err.toString(), 'warning', 7500)
                }
            })
        },
        /**
         * Checks agent version and shows warning if known old version is present. Returns true if the action can proceed
         * @param {string} [message] - optional message to show in confirmation dialog. If omitted, no confirmation is shown
         */
        preActionChecks (message) {
            if (this.device.agentVersion && !this.agentSupportsActions) {
                // if agent version is present but is less than required version, show warning and halt
                Alerts.emit('Device Agent V2.3 or greater is required to perform this action.', 'warning')
                return false
            }
            if (!message) {
                // no message means silent operation, no need to show confirmation
                return true
            }
            if (!this.device.agentVersion) {
                // if agent version is missing, be optimistic and give it a go, but show warning
                Alerts.emit(`${message}.  NOTE: The device agent version is not known, the action may timeout`, 'warning')
            } else {
                Alerts.emit(message, 'confirmation')
            }
            return true
        },
        async startDevice () {
            const preCheckOk = this.preActionChecks('Starting device...')
            if (!preCheckOk) {
                return
            }
            this.deviceStateMutator.setStateOptimistically('starting')
            try {
                await deviceApi.startDevice(this.device)
                this.deviceStateMutator.setStateAsPendingFromServer()
            } catch (err) {
                let message = 'Device start request failed.'
                if (err.response?.data?.error) {
                    message = err.response.data.error
                }
                console.warn(message, err)
                Alerts.emit(message, 'warning')
                this.deviceStateMutator.restoreState()
            }
        },
        async restartDevice () {
            const preCheckOk = this.preActionChecks('Restarting device...')
            if (!preCheckOk) {
                return
            }
            this.deviceStateMutator.setStateOptimistically('restarting')
            try {
                await deviceApi.restartDevice(this.device)
                this.deviceStateMutator.setStateAsPendingFromServer()
            } catch (err) {
                let message = 'Device restart request failed.'
                if (err.response?.data?.error) {
                    message = err.response.data.error
                }
                console.warn(message, err)
                Alerts.emit(message, 'warning')
            }
        },
        showConfirmSuspendDialog () {
            const preCheckOk = this.preActionChecks() // silent check
            if (!preCheckOk) {
                return
            }
            Dialog.show({
                header: 'Suspend Device',
                text: 'Are you sure you want to suspend this device?',
                confirmLabel: 'Suspend',
                kind: 'danger'
            }, () => {
                this.deviceStateMutator.setStateOptimistically('suspending')
                deviceApi.suspendDevice(this.device).then(() => {
                    this.deviceStateMutator.setStateAsPendingFromServer()
                    Alerts.emit('Device suspend request succeeded.', 'confirmation')
                }).catch(err => {
                    let message = 'Device suspend request failed.'
                    if (err.response?.data?.error) {
                        message = err.response.data.error
                    }
                    console.warn(message, err)
                    Alerts.emit(message, 'warning')
                })
            })
        }
    }
}
</script>

<style scoped>
.progress {
    animation: progress 1s infinite linear;
}

.left-right {
    transform-origin: 0% 50%;
}
    @keyframes progress {
    0% {
        transform:  translateX(0) scaleX(0);
    }
    40% {
        transform:  translateX(0) scaleX(0.4);
    }
    100% {
        transform:  translateX(100%) scaleX(0.5);
    }
}
</style>
