<template>
    <section data-el="delete-package-dialog">
        <!-- the dialog waits for the usage check before it shows its warning and form -->
        <ff-loading-area kind="dialog" :loading="loadingUsage" message="Checking Usage">
            <div class="space-y-4">
                <p>
                    Deleting <span class="font-bold">{{ name }}</span> removes it and all of its versions from your team's catalog.
                    Once deleted, there is no going back.
                </p>

                <div v-if="!loadingUsage" data-el="package-usage">
                    <template v-if="usage">
                        <template v-if="usageCount">
                            <notice-banner
                                :text="`It is installed on ${usageCount} ${pluralize('Instance', usageCount)}. Deleting it doesn't remove it from them, but they will fail to start the next time they restart, because the package can no longer be installed.`"
                            />
                            <div class="mt-3">
                                <versions-list
                                    v-for="[version, instances] in usage"
                                    :key="version"
                                    :version="version"
                                    :instances="instances"
                                />
                            </div>
                        </template>
                        <p v-else class="text-gray-500" data-el="package-not-installed">
                            It isn't installed on any of your team's Hosted or Remote Instances.
                        </p>
                    </template>
                    <notice-banner
                        v-else
                        text="Hosted and Remote Instances that have this package installed will fail to start the next time they restart, because the package can no longer be installed."
                    />
                </div>

                <form class="space-y-2" @submit.prevent>
                    <label for="delete-package-name" class="block">Type the package name to confirm.</label>
                    <ff-text-input
                        id="delete-package-name"
                        v-model="confirmName"
                        :placeholder="name"
                        :disabled="deleting"
                        data-form="delete-package-name"
                    />
                    <span v-if="error" class="ff-error-inline" data-el="delete-package-error">{{ error }}</span>
                </form>
            </div>
        </ff-loading-area>
    </section>
</template>

<script>
import { mapActions, mapState } from 'pinia'

import TeamAPI from '../../../../../api/team.js'
import VersionsList from '../../../../../components/bill-of-materials/VersionsList.vue'
import NoticeBanner from '../../../../../components/notices/NoticeBanner.vue'
import { pluralize } from '../../../../../composables/strings/String.js'
import Dialog from '../../../../../services/dialog.js'
import packageUsage from '../../../../../utils/packageUsage.js'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useUxDialogStore } from '@/stores/ux-dialog.js'

export default {
    name: 'DeletePackageDialog',
    components: { NoticeBanner, VersionsList },
    props: {
        // the full, scoped package name
        name: {
            type: String,
            required: true
        },
        teamId: {
            type: String,
            required: true
        },
        // set by the page while the delete request is running
        deleting: {
            type: Boolean,
            default: false
        },
        // set by the page when the delete request fails
        error: {
            type: String,
            default: ''
        }
    },
    data () {
        return {
            confirmName: '',
            loadingUsage: false,
            // [version, instances][] when we could tell where it's installed, null when we couldn't
            usage: null
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        canCheckUsage () {
            return !!this.featuresCheck?.isBOMFeatureEnabled
        },
        usageCount () {
            return (this.usage || []).reduce((count, [, instances]) => count + instances.length, 0)
        }
    },
    watch: {
        confirmName: 'updatePrimary',
        deleting: 'updatePrimary',
        $route () {
            // a link to one of the instances was followed, the dialog shouldn't stay on top of that page
            Dialog.close()
        }
    },
    mounted () {
        this.updatePrimary()
        this.loadUsage()
    },
    methods: {
        pluralize,
        ...mapActions(useUxDialogStore, ['setDisablePrimary']),
        updatePrimary () {
            this.setDisablePrimary(this.deleting || this.confirmName !== this.name)
        },
        async loadUsage () {
            if (!this.canCheckUsage) {
                return
            }
            this.loadingUsage = true
            try {
                const applications = await TeamAPI.getDependencies(this.teamId)
                this.usage = packageUsage(applications, this.name)
            } catch (err) {
                // fall back to the generic warning
                this.usage = null
            } finally {
                this.loadingUsage = false
            }
        }
    }
}
</script>
