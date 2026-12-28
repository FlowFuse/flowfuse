<template>
    <ff-page :loading="isLoading || waitingForSource" :loading-message="waitingForSource ? 'Loading Instance to Copy From' : 'Loading'">
        <template #header>
            <ff-page-header title="Instances">
                <template #custom-breadcrumbs>
                    <ff-nav-breadcrumb v-if="team" :to="{name: 'team-applications', params: {team_slug: team.slug}}">Applications</ff-nav-breadcrumb>
                    <ff-nav-breadcrumb v-if="team && application" :to="{name: 'application', params: {id: application.id}}">
                        {{ application.name }}
                    </ff-nav-breadcrumb>
                    <ff-nav-breadcrumb>
                        Create Instance
                    </ff-nav-breadcrumb>
                </template>
                <template #context>
                    Let's get your new Node-RED instance setup in no time.
                </template>
            </ff-page-header>
        </template>

        <template v-if="isLoading || waitingForSource" />
        <InstanceForm
            v-else
            :has-header="false"
            :instance="instanceDetails"
            :source-instance="sourceInstance"
            :team="team"
            :applicationFieldsLocked="!!application?.id"
            :billing-enabled="!!features.billing"
            :flow-blueprints-enabled="!!features.flowBlueprints"
            :submit-errors="errors"
            @on-submit="handleFormSubmit"
        />
    </ff-page>
</template>

<script>
import { ChevronLeftIcon } from '@heroicons/vue/20/solid/index.js'
import { mapActions, mapState } from 'pinia'

import instanceApi from '../../api/instances.js'

import { useActiveApplication } from '../../composables/useActiveApplication'
import Alerts from '../../services/alerts.js'
import InstanceForm from '../instance/components/InstanceForm.vue'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useDataFarmApplicationsStore } from '@/stores/data-farm-applications'

export default {
    name: 'ApplicationCreateInstance',
    components: {
        InstanceForm
    },
    inheritAttrs: false,
    props: {
        sourceInstanceId: {
            default: null,
            type: String
        }
    },
    emits: ['application-updated'],
    setup () {
        const { loadActiveApplication } = useActiveApplication()

        return { loadActiveApplication }
    },
    data () {
        return {
            icons: {
                chevronLeft: ChevronLeftIcon
            },
            loading: false,
            sourceInstance: null,
            mounted: false,
            errors: {
                name: ''
            },
            instanceDetails: null
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['features']),
        ...mapState(useDataFarmApplicationsStore, { application: 'activeApplication', applicationHydrated: 'applicationHydrated' }),
        // copying an instance: the form waits for the one it copies from
        waitingForSource () {
            return !!this.sourceInstanceId && !this.sourceInstance
        },
        isLoading () {
            return this.loading || !this.team || !this.applicationHydrated
        }
    },
    async created () {
        await this.loadActiveApplication(this.$route.params.id)

        if (this.sourceInstanceId) {
            instanceApi.getInstance(this.sourceInstanceId).then(instance => {
                this.sourceInstance = instance
            }).catch(err => {
                console.error('Failed to load source instance', err)
            })
        }
    },
    async mounted () {
        this.mounted = true
    },
    beforeUnmount () {
        this.clearActiveApplication()
    },
    methods: {
        ...mapActions(useDataFarmApplicationsStore, ['clearActiveApplication']),
        async handleFormSubmit (formData, copyParts) {
            this.loading = true

            // Drop applicationName from the payload
            const { applicationName, ...instanceFields } = formData

            try {
                await this.createInstance(instanceFields, copyParts)
                await useContextStore().refreshTeam()

                this.$emit('application-updated')

                this.$router.push({ name: 'application-instances', params: { id: this.application.id } })
            } catch (err) {
                this.instanceDetails = instanceFields
                if (err.response?.status === 409) {
                    if (err.response.data?.code === 'invalid_application_name') {
                        this.errors.applicationName = err.response.data.error
                    } else {
                        this.errors.name = err.response.data.error
                    }
                } else if (err.response?.status === 400) {
                    Alerts.emit('Failed to create instance: ' + err.response.data.error, 'warning', 7500)
                } else {
                    Alerts.emit('Failed to create instance')
                    console.error(err)
                }
            }

            this.loading = false
        },
        createInstance (instanceDetails, copyParts) {
            const createPayload = { ...instanceDetails, applicationId: this.application.id }
            if (this.sourceInstance?.id) {
                delete createPayload.flowBlueprintId
                createPayload.sourceProject = {
                    id: this.sourceInstanceId,
                    options: { ...copyParts }
                }
            }
            if (this.features.ha && createPayload.isHA) {
                createPayload.ha = { replicas: 2 }
            }
            delete createPayload.isHA

            return instanceApi.create(createPayload)
        }

    }

}
</script>
