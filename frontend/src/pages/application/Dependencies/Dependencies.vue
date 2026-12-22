<template>
    <div class="dependencies-wrapper flex flex-col flex-1 min-h-0" data-el="application-dependencies">
        <SectionTopMenu hero="Dependencies" help-header="Node-RED Dependencies - Running in FlowFuse" info="Dependencies of Node-RED Instances belonging to this application.">
            <template #pictogram>
                <img src="../../../images/pictograms/instance_red.png">
            </template>
            <template #helptext>
                <p>This is a list of Node-RED Dependencies in this Application, hosted on the same domain as FlowFuse.</p>
            </template>
        </SectionTopMenu>

        <div class="space-y-6 flex flex-col flex-1 min-h-0">
            <div class="banner-wrapper mt-5">
                <FeatureUnavailable v-if="!featuresCheck.isBOMFeatureEnabledForPlatform" />
                <FeatureUnavailableToTeam v-else-if="!featuresCheck.isBOMFeatureEnabledForTeam" />
            </div>

            <ff-loading-area :loading="loading" message="Loading Dependencies">
                <template v-if="loading" />
                <div v-else-if="hasInstances">
                    <ff-text-input
                        v-model="searchTerm"
                        class="ff-data-table--search mb-5 mt-5"
                        data-form="search"
                        placeholder="Search Package Dependency, Instance or Device"
                    >
                        <template #icon><MagnifyingGlassIcon /></template>
                    </ff-text-input>

                    <BomDependencies :payload="payload" :search-term="searchTerm" />
                </div>
                <EmptyState v-else>
                    <template #img>
                        <img src="../../../images/empty-states/application-instances.png">
                    </template>
                    <template #header>Your application doesn't contain any Instances or Devices</template>
                    <template #message>
                        <p>
                            Applications in FlowFuse are used to manage groups of Node-RED Instances and Devices.
                        </p>
                        <p v-if="!featuresCheck.isBOMFeatureEnabled">
                            Once you assign an Instance or Device to this application, you'll be able to view a complete list of their dependencies.
                        </p>
                    </template>
                </EmptyState>
            </ff-loading-area>
        </div>
    </div>
</template>

<script>
import { MagnifyingGlassIcon } from '@heroicons/vue/24/outline'
import { mapState } from 'pinia'

import ApplicationsApi from '../../../api/application.js'
import EmptyState from '../../../components/EmptyState.vue'
import SectionTopMenu from '../../../components/SectionTopMenu.vue'
import FeatureUnavailable from '../../../components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '../../../components/banners/FeatureUnavailableToTeam.vue'
import BomDependencies from '../../../components/bill-of-materials/BomDependencies.vue'
import usePermissions from '../../../composables/Permissions.js'

import { useAccountSettingsStore } from '@/stores/account-settings.js'

export default {
    name: 'ApplicationDependencies',
    components: {
        BomDependencies,
        FeatureUnavailable,
        FeatureUnavailableToTeam,
        EmptyState,
        SectionTopMenu,
        MagnifyingGlassIcon
    },
    inheritAttrs: false,
    props: {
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
            payload: null,
            loading: false,
            searchTerm: ''
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        hasTeamPermission () {
            return this.hasPermission('application:bom', { application: this.application })
        },
        hasInstances () {
            return !(!this.payload || this.payload.children.length === 0)
        }
    },
    mounted () {
        if (!this.hasTeamPermission) {
            return this.$router.push({ name: 'application', params: { id: this.application.id } })
        }
        this.getDependencies()
    },
    methods: {
        getDependencies () {
            if (this.featuresCheck.isBOMFeatureEnabled) {
                this.loading = true
                ApplicationsApi.getDependencies(this.application.id)
                    .then(res => {
                        this.payload = res
                    })
                    .catch(err => {
                        this.payload = []
                        console.warn(err)
                    })
                    .finally(() => {
                        this.loading = false
                    })
            }
        }
    }
}
</script>

<style scoped lang="scss">

</style>
