<template>
    <div class="banner-wrapper">
        <FeatureUnavailable v-if="!featuresCheck.isPrivateRegistryFeatureEnabledForPlatform" />
        <FeatureUnavailableToTeam v-else-if="!featuresCheck.isPrivateRegistryFeatureEnabledForTeam" />
    </div>
    <div class="-mt-2">
        <SectionTopMenu hero="Custom Node Catalog" info="Your Team's private Node catalog. Here you can publish private npm repositories for your team to use within your Node-RED Instances.">
            <template #tools>
                <div v-if="enabled" class="flex gap-2">
                    <ff-button
                        kind="secondary"
                        data-action="refresh-registry"
                        :disabled="reloading"
                        @click="loadRegistry"
                    >
                        <template #icon-left>
                            <ff-loader v-if="reloading" size="inline" />
                            <ArrowPathIcon v-else />
                        </template>
                        Refresh
                    </ff-button>
                    <ff-button
                        v-if="canPublish"
                        data-action="publish-package"
                        @click="publish"
                    >
                        <template #icon-left>
                            <ArrowUpCircleIcon />
                        </template>
                        Publish
                    </ff-button>
                </div>
            </template>
        </SectionTopMenu>
    </div>
    <div class="flex flex-col flex-1">
        <ff-loading-area :loading="firstLoad" :reloading="reloading" message="Loading Registry">
            <template v-if="firstLoad" />
            <EmptyState v-else-if="!registry.length" data-el="team-no-devices">
                <template #img>
                    <img src="../../../../images/empty-states/team-library.png" alt="placeholder-image">
                </template>
                <template #header>Publish Your First Custom Nodes</template>
                <template #message>
                    <p>
                        Store and manage your own private NodeJS and Node-RED packages.
                    </p>
                    <p>
                        FlowFuse hosts a private NPM registry for your team. Anything you publish to this registry
                        will then be made available to install within all of your Node-RED Instances via the Node-RED Palette Manager.
                    </p>
                </template>
                <template v-if="enabled" #actions>
                    <ff-button
                        kind="secondary"
                        data-action="refresh-registry"
                        :disabled="reloading"
                        @click="loadRegistry"
                    >
                        <template #icon-left>
                            <ff-loader v-if="reloading" size="inline" />
                            <ArrowPathIcon v-else />
                        </template>
                        Refresh
                    </ff-button>
                    <ff-button
                        v-if="canPublish"
                        kind="primary"
                        data-action="publish-package"
                        @click="publish"
                    >
                        <template #icon-left>
                            <ArrowUpCircleIcon />
                        </template>
                        Publish
                    </ff-button>
                </template>
            </EmptyState>
            <div v-else class="mt-3 space-y-2">
                <label class="block text-lg font-medium" data-el="registry-count">{{ registry.length }} package<template v-if="registry.length > 1">s</template></label>
                <ul class="ff-registry-list">
                    <RegistryEntry
                        v-for="pkg in registry"
                        :key="pkg.name"
                        :pkg="pkg"
                        :can-delete="canDelete"
                        @delete="confirmDelete"
                    />
                </ul>
            </div>
        </ff-loading-area>
    </div>

    <PublishNodeDialog ref="publishNodeDialog" />
</template>

<script>
import { ArrowPathIcon, ArrowUpCircleIcon } from '@heroicons/vue/24/outline'
import { mapActions, mapState } from 'pinia'
import { markRaw } from 'vue'

import TeamAPI from '../../../../api/team.js'

import EmptyState from '../../../../components/EmptyState.vue'
import SectionTopMenu from '../../../../components/SectionTopMenu.vue'
import FeatureUnavailable from '../../../../components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '../../../../components/banners/FeatureUnavailableToTeam.vue'
import usePermissions from '../../../../composables/Permissions.js'
import Alerts from '../../../../services/alerts.js'
import Dialog from '../../../../services/dialog.js'

import RegistryEntry from './components/RegistryEntry.vue'

import DeletePackageDialog from './dialogs/DeletePackage.vue'
import PublishNodeDialog from './dialogs/PublishNode.vue'

import firstLoadMixin from '@/mixins/FirstLoad.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useUxDialogStore } from '@/stores/ux-dialog.js'

export default {
    name: 'NodeRegistry',
    components: {
        ArrowUpCircleIcon,
        EmptyState,
        SectionTopMenu,
        PublishNodeDialog,
        RegistryEntry,
        ArrowPathIcon,
        FeatureUnavailable,
        FeatureUnavailableToTeam
    },
    mixins: [firstLoadMixin],
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            loading: false,
            registryByPackage: []
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        ...mapState(useUxDialogStore, ['dialog']),
        enabled () {
            return this.featuresCheck?.isPrivateRegistryFeatureEnabledForPlatform && this.featuresCheck?.isPrivateRegistryFeatureEnabledForTeam
        },
        canPublish () {
            // user has access to publish
            return true
        },
        canDelete () {
            return this.hasPermission('team:packages:manage')
        },
        registry () {
            return Object.values(this.registryByPackage)
        }
    },
    mounted () {
        this.loadRegistry()
    },
    methods: {
        async loadRegistry () {
            this.loading = true
            if (this.enabled) {
                const registry = await TeamAPI.getTeamRegistry(this.team.id)
                if (registry.data) {
                    this.registryByPackage = registry.data
                }
            }
            this.loading = false
        },
        publish () {
            this.$refs.publishNodeDialog.show()
        },
        ...mapActions(useUxDialogStore, ['updateDialogPayload']),
        confirmDelete (pkg) {
            Dialog.show({
                header: 'Delete package',
                kind: 'danger',
                confirmLabel: 'Delete',
                disablePrimary: true,
                closeOnConfirm: false,
                is: {
                    component: markRaw(DeletePackageDialog),
                    payload: { name: pkg.name, teamId: this.team.id, deleting: false, error: '' }
                }
            }, () => this.deletePackage(pkg))
        },
        // the dialog can be cancelled while the delete runs, and another one opened in its place
        isDeleteDialogOpen (pkg) {
            return this.dialog.is?.component === DeletePackageDialog && this.dialog.is.payload?.name === pkg.name
        },
        async deletePackage (pkg) {
            this.updateDialogPayload({ deleting: true, error: '' })
            try {
                await TeamAPI.deleteTeamPackage(this.team.id, pkg.name.split('/').pop())
                Alerts.emit(`'${pkg.name}' deleted.`, 'confirmation')
            } catch (err) {
                if (err.response?.status !== 404) {
                    const error = err.response?.data?.error || 'Something went wrong deleting the package, please try again.'
                    if (this.isDeleteDialogOpen(pkg)) {
                        this.updateDialogPayload({ deleting: false, error })
                    } else if (err.response?.status !== 500) {
                        // the dialog is gone, and the API client already raises an alert for a 500
                        Alerts.emit(`'${pkg.name}' could not be deleted: ${error}`, 'warning')
                    }
                    return
                }
                // someone else deleted it in the meantime
                Alerts.emit(`'${pkg.name}' was already deleted.`, 'info')
            }
            if (this.isDeleteDialogOpen(pkg)) {
                Dialog.close()
            }
            this.loadRegistry()
        }
    }
}
</script>

<style lang="scss" scoped>
.ff-registry-list {
    display: grid;
    gap: 6px;
}
</style>
