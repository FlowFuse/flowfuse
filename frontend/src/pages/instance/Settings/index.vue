<template>
    <div id="instance-settings-page" class="flex-1 flex flex-col overflow-auto">
        <div class="mb-3">
            <SectionTopMenu hero="Settings" info="">
                <template #tools>
                    <ff-button
                        v-if="tools.saveButton.visible"
                        :disabled="tools.saveButton.disabled"
                        class="ff-btn ff-btn--primary"
                        size="small"
                        data-el="save-settings-button"
                        @click="onSaveButtonClick"
                    >
                        {{ tools.saveButton.label }}
                    </ff-button>
                </template>
            </SectionTopMenu>
        </div>
        <div class="flex-1 flex flex-col sm:flex-row overflow-auto" data-el="instance-settings">
            <SectionSideMenu :options="navigation" />
            <!-- the form pane: changing the side menu loads here and the menu stays (see LoadingArea.vue) -->
            <ff-loading-area follow-route class="grow overflow-auto">
                <router-view v-slot="{ Component }">
                    <component
                        :is="Component"
                        ref="settingsPage"
                        :project="instance"
                        :instance="instance"
                        @instance-updated="$emit('instance-updated')"
                        @restart-instance="restartInstance"
                        @instance-confirm-suspend="$emit('instance-confirm-suspend')"
                        @instance-confirm-delete="$emit('instance-confirm-delete')"
                        @save-button-state="onSaveButtonStateChange"
                    />
                </router-view>
            </ff-loading-area>
        </div>
    </div>
</template>

<script>
import { mapState } from 'pinia'

import SectionSideMenu from '../../../components/SectionSideMenu.vue'
import SectionTopMenu from '../../../components/SectionTopMenu.vue'
import usePermissions from '../../../composables/Permissions.js'
import instanceActionsMixin from '../../../mixins/InstanceActions.js'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'

export default {
    name: 'InstanceSettings',
    components: {
        SectionTopMenu,
        SectionSideMenu
    },
    mixins: [instanceActionsMixin],
    inheritAttrs: false,
    props: {
        instance: {
            type: Object,
            required: true
        }
    },
    emits: ['instance-updated', 'instance-confirm-delete', 'instance-confirm-suspend'],
    setup () {
        const { hasPermission } = usePermissions()

        return {
            hasPermission
        }
    },
    data () {
        return {
            sideNavigation: [],
            tools: {
                saveButton: {
                    visible: false,
                    disabled: true,
                    label: 'Save Changes'
                }
            }
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['features', 'settings']),
        navigation () {
            const canEditProject = this.hasPermission('project:edit', { application: this.instance.application })

            const routes = [
                { name: 'General', path: { name: 'instance-settings-general' } },
                { name: 'Environment', path: { name: 'instance-settings-environment' } },
                {
                    name: 'High Availability',
                    key: 'high-availability',
                    path: { name: 'instance-settings-ha' },
                    hidden: !canEditProject || !!this.features.ha === false
                },
                {
                    name: 'Protect Instance',
                    key: 'protect-instance',
                    path: { name: 'instance-settings-protect' },
                    hidden: !canEditProject ||
                        !!this.features?.protectedInstance === false ||
                        !!this.team?.type?.properties?.features?.protectedInstance === false
                },
                { name: 'Editor', path: { name: 'instance-settings-editor' }, hidden: !canEditProject },
                { name: 'Security', path: { name: 'instance-settings-security' }, hidden: !canEditProject },
                { name: 'Palette', path: { name: 'instance-settings-palette' }, hidden: !canEditProject },
                { name: 'Launcher', path: { name: 'instance-settings-launcher' }, hidden: !canEditProject },
                {
                    name: 'Alerts',
                    path: { name: 'instance-settings-alerts' },
                    hidden: !canEditProject ||
                        !!this.features?.emailAlerts === false ||
                        !!this.team?.type?.properties?.features?.emailAlerts === false
                },
                {
                    name: 'Maintenance',
                    path: { name: 'instance-settings-maintenance' },
                    hidden: !canEditProject || !this.features?.autoStackUpdate
                }
            ]
            return routes.map(route => {
                if (this.$route.name.includes('-editor-')) {
                    route.path.name = route.path.name.replace('instance-', 'instance-editor-')
                }
                return route
            })
        }
    },
    methods: {
        onSaveButtonStateChange (state) {
            this.tools.saveButton = {
                ...this.tools.saveButton,
                ...state
            }
        },
        onSaveButtonClick () {
            if (
                Object.prototype.hasOwnProperty.call(this.$refs.settingsPage, 'saveSettings') &&
                typeof this.$refs.settingsPage.saveSettings === 'function'
            ) {
                this.$refs.settingsPage.saveSettings()
            }
        },
        restartInstance () {
            this.instanceRestart(this.instance) // from the InstanceActions mixin
        }
    }
}
</script>
