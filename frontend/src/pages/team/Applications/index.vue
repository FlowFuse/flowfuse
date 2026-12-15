<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Applications">
                <template #context>
                    View all of your Node-RED instances.
                </template>
                <template #help-header>
                    Applications
                </template>
                <template #pictogram>
                    <img src="../../../images/pictograms/application_red.png">
                </template>
                <template #helptext>
                    <p>Each Application can host multiple Node-RED instances, both Hosted and Remote.</p>
                    <p>Click an Application header to go to the overview of that Application.</p>
                    <p>Click an Instance within an Application to go to the Instance's overview.</p>
                </template>
                <template #tools>
                    <div class="flex gap-2 justify-end">
                        <ExpertBuildButton v-if="hasPermission('project:create')" target="application" />
                        <ff-button
                            v-if="hasPermission('project:create')"
                            v-ff-track="'ff-application-create-clicked'"
                            data-action="create-application"
                            kind="primary"
                            :to="{name: 'team-application-create'}"
                            type="anchor"
                        >
                            <template #icon-left>
                                <PlusSmallIcon />
                            </template>
                            Create Application
                        </ff-button>
                    </div>
                </template>
            </ff-page-header>
        </template>
        <div class="space-y-6">
            <template v-if="teamApplications.length > 0">
                <ff-text-input
                    v-model="filterTerm"
                    class="ff-data-table--search"
                    data-form="search"
                    placeholder="Search Applications, Instances and Devices..."
                >
                    <template #icon><MagnifyingGlassIcon /></template>
                </ff-text-input>
                <ul v-if="filteredApplications.length > 0" class="ff-applications-list relative" data-el="applications-list">
                    <transition-group name="fade-slide">
                        <ApplicationListItem
                            v-for="application in filteredApplications"
                            :key="application.id"
                            data-el="application-item"
                            :application="application"
                            @instance-deleted="refreshApplications"
                            @device-deleted="refreshApplications"
                        />
                    </transition-group>
                </ul>
                <p v-else class="no-results">
                    No Data Found. Try Another Search.
                </p>
            </template>

            <EmptyState v-else>
                <template #img>
                    <img src="../../../images/empty-states/team-applications.png">
                </template>
                <template #header>Get Started with your First Application</template>
                <template #message>
                    <p>Applications in FlowFuse are used to manage groups of Node-RED Instances</p>
                    <p>
                        Instances within Applications can be connected as
                        <a class="ff-link" href="https://flowfuse.com/docs/user/staged-deployments" target="_blank">Staged Deployments.</a>
                    </p>
                </template>
                <template #actions>
                    <ExpertBuildButton v-if="hasPermission('project:create')" target="application" />
                    <ff-button
                        v-if="hasPermission('project:create')"
                        v-ff-track="'ff-application-create-clicked'"
                        data-action="create-application"
                        kind="primary"
                        type="anchor"
                        :to="{name: 'team-application-create'}"
                    >
                        <template #icon-left>
                            <PlusSmallIcon />
                        </template>
                        Create Application
                    </ff-button>
                </template>
                <template #note>
                    <p>
                        The FlowFuse team also have more planned for Applications, including
                        <a class="ff-link" href="https://github.com/FlowFuse/flowfuse/issues/1734" target="_blank">
                            shared settings across Instances</a>.
                    </p>
                </template>
            </EmptyState>
        </div>
        <router-view />
    </ff-page>
</template>

<script>
import { MagnifyingGlassIcon, PlusSmallIcon } from '@heroicons/vue/24/outline'

import { mapActions, mapState } from 'pinia'

import EmptyState from '../../../components/EmptyState.vue'
import usePermissions from '../../../composables/Permissions.js'

import ApplicationListItem from './components/Application.vue'

import ExpertBuildButton from '@/components/expert/ExpertBuildButton.vue'
import { LOADER_POSE } from '@/components/loader/gate.js'
import { useDataFarmApplicationsStore } from '@/stores/data-farm-applications'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'TeamApplications',
    components: {
        ExpertBuildButton,
        MagnifyingGlassIcon,
        ApplicationListItem,
        EmptyState,
        PlusSmallIcon
    },
    setup () {
        const { hasPermission } = usePermissions()

        return { hasPermission }
    },
    data () {
        return {
            columns: [
                { label: 'Name', class: ['grow'], key: 'name', sortable: true }
            ],
            filterTerm: '',
            isSearching: false,
            // true while the loader is being shown on purpose, see created(). It has to start out true
            // here and not in created(): the watcher below runs before created(), so the page would
            // first report "not loading" and be painted for a moment before the loader covered it
            forcedLoader: useDataFarmApplicationsStore().applicationsListHydrated
        }
    },
    computed: {
        ...mapState(useDataFarmApplicationsStore, ['teamApplications', 'applicationsListHydrated']),
        shouldShowPageLoader () {
            return !this.applicationsListHydrated || this.forcedLoader
        },
        filteredApplications () {
            if (this.filterTerm.length) {
                return this.teamApplications
                    .filter(app => {
                        return [
                            app?.name?.toLowerCase().includes(this.filterTerm.toLowerCase()),
                            app?.id?.toLowerCase().includes(this.filterTerm.toLowerCase())
                        ].includes(true)
                    })
            } return this.teamApplications
        }
    },
    watch: {
        applicationsListHydrated: {
            handler (isHydrated) {
                if (!isHydrated) {
                    this.ensureTeamApplicationsLoaded()
                }
            },
            immediate: true
        },
        shouldShowPageLoader: {
            handler (show) {
                this.setPageLoader(show, 'Loading Applications')
            },
            immediate: true
        }
    },
    created () {
        // POC: the list is fetched once per team and kept, so a return visit has nothing to wait for
        // and would show no loader at all. We force one for three poses so the page always opens the
        // same way. Loading is held for two and a half poses; the loader gate (components/loader/gate.js)
        // then lets the current pose finish, which lands on three.
        if (this.forcedLoader) {
            this.forcedLoaderTimer = setTimeout(() => { this.forcedLoader = false }, LOADER_POSE * 2.5)
        }
    },
    mounted () {
        this.setSearchQuery()
    },
    beforeUnmount () {
        clearTimeout(this.forcedLoaderTimer)
        this.setPageLoader(false)
    },
    methods: {
        ...mapActions(useDataFarmApplicationsStore, ['ensureTeamApplicationsLoaded']),
        ...mapActions(useUxLoadingStore, ['setPageLoader']),
        refreshApplications () {
            return this.ensureTeamApplicationsLoaded({ force: true })
        },
        setSearchQuery () {
            if (this.$route?.query && Object.prototype.hasOwnProperty.call(this.$route.query, 'searchQuery')) {
                this.filterTerm = this.$route.query.searchQuery
            }
        }
    }
}
</script>

<style lang="scss">
@use "../../../stylesheets/components/applications-list" as *;

.no-results {
  text-align: center;
  color: var(--ff-color-text-subtle);
}

.fade-slide-enter-active,
.fade-slide-leave-active,
.fade-slide-move {
    transition: all 0.3s ease;
}

.fade-slide-enter-from {
    opacity: 0;
    transform: translateX(30px);
}

.fade-slide-enter-to {
    opacity: 1;
    transform: translateX(0);
}

.fade-slide-leave-from {
    opacity: 1;
    transform: translateX(0);
}

.fade-slide-leave-to {
    opacity: 0;
    transform: translateX(30px);
}

.fade-slide-move {
    transition: transform 0.3s ease;
}
</style>
