<template>
    <ff-page :loading="featuresCheck.isTablesFeatureEnabled && (loading || pendingTeamChange)" loading-message="Loading Databases">
        <template #header>
            <ff-page-header title="Tables" :tabs="tabs">
                <template #context>
                    Manage your Database tables all in one place with FlowFuse Tables
                </template>
            </ff-page-header>
        </template>

        <div id="team-tables" class="h-full">
            <template v-if="!featuresCheck.isTablesFeatureEnabled">
                <div class="banner-wrapper">
                    <FeatureUnavailable v-if="!featuresCheck.isTablesFeatureEnabledForPlatform" />
                    <FeatureUnavailableToTeam v-else-if="!featuresCheck.isTablesFeatureEnabledForTeam" />
                </div>

                <EmptyState>
                    <template #img>
                        <img alt="empty-state-logo" src="../../../images/empty-states/team-tables-unavailable.png">
                    </template>
                    <template #header>Tables are not available!</template>
                    <template #message>
                        <p>
                            This feature is not supported for your Team Tier or in your Platform settings. Explore upgrade options to enable it.
                        </p>
                    </template>
                </EmptyState>
            </template>
            <template v-else>
                <template v-if="loading || pendingTeamChange" />

                <EmptyState v-else-if="needsOwnerToSetUp" data-el="no-database">
                    <template #img>
                        <img alt="No database" src="../../../images/empty-states/team-tables.png">
                    </template>
                    <template #header>No database yet</template>
                    <template #message>
                        <p>This team doesn't have a database yet. Once a team owner sets one up, its tables will show up here.</p>
                    </template>
                </EmptyState>

                <router-view v-else v-slot="{ Component }">
                    <transition name="page-fade" mode="out-in">
                        <component
                            :is="Component"
                            :key="$route.fullPath"
                            @set-tabs="tabs = $event"
                        />
                    </transition>
                </router-view>
            </template>
        </div>
    </ff-page>
</template>

<script>
import { mapActions, mapState } from 'pinia'
import { defineComponent } from 'vue'

import EmptyState from '../../../components/EmptyState.vue'
import FeatureUnavailable from '../../../components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '../../../components/banners/FeatureUnavailableToTeam.vue'

import usePermissions from '@/composables/Permissions.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useAccountStore } from '@/stores/account.js'
import { useProductTablesStore } from '@/stores/product-tables.js'

export default defineComponent({
    name: 'TeamTables',
    components: {
        FeatureUnavailable,
        FeatureUnavailableToTeam,
        EmptyState
    },
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            loading: true,
            tabs: []
        }
    },
    computed: {
        ...mapState(useAccountStore, ['pendingTeamChange']),
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        ...mapState(useProductTablesStore, ['databases']),
        // there is no database and this person is not allowed to create one
        needsOwnerToSetUp () {
            return Object.keys(this.databases).length === 0 && !this.hasPermission('team:database:create')
        }
    },
    watch: {
        '$route.params.id': {
            immediate: true,
            handler (newVal) {
                if (newVal) {
                    this.updateDatabaseSelection(this.$route.params.id)
                }
            }
        }
    },
    updated () {
        // the page's loading state is now part of its own render, so this hook also runs while there
        // is no database yet (an owner is on their way to the page for creating one)
        const firstDatabase = Object.values(this.databases)[0]
        if (!this.$route.params.id && !this.needsOwnerToSetUp && firstDatabase) {
            // if the route we hit doesn't contain a specific database id and the user already has a table, it means
            // he was redirected from somewhere to the generic tables page
            return this.$router.push({ name: 'team-tables-table', params: { id: firstDatabase.id } })
        }
    },
    mounted () {
        if (this.pendingTeamChange) {
            return
        }

        if (!this.featuresCheck.isTablesFeatureEnabledForPlatform) {
            return this.$router.push({ name: 'home' })
        }

        if (this.featuresCheck.isTablesFeatureEnabledForTeam) {
            this.getDatabases()
                .then(() => this.redirectIfNeeded())
                .catch(e => e)
                .finally(() => {
                    this.loading = false
                })
        }
    },
    methods: {
        ...mapActions(useProductTablesStore, ['getDatabases', 'updateDatabaseSelection']),
        redirectIfNeeded () {
            if (this.needsOwnerToSetUp) {
                return
            }
            if (Object.keys(this.databases).length === 0) {
                // if the user doesn't have any tables, we'll redirect him to the offering page
                return this.$router.replace({ name: 'team-tables-add' })
            } else if (!this.$route.params.id) {
                // if the route we hit doesn't contain a specific database id and the user already has a table, it means
                // he was redirected from somewhere to the generic tables page
                return this.$router.push({ name: 'team-tables-table', params: { id: this.databases[Object.keys(this.databases)[0]].id } })
            }
        }
    }
})
</script>

<style scoped lang="scss">

</style>
