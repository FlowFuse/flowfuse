<template>
    <ff-page :loading="isLoading" loading-message="Loading">
        <template #header>
            <ff-page-header title="Add a new Instance">
                <template #context>
                    Let's get your new Node-RED instance setup in no time.
                </template>
                <template #tools>
                    <section class="flex gap-3">
                        <ff-button
                            class="flex-1"
                            kind="secondary"
                            :disabled="!form.previousButtonState"
                            @click="$refs.multiStepForm.goToPreviousStep()"
                        >
                            Back
                        </ff-button>
                        <ff-button
                            class="flex-1 whitespace-nowrap"
                            :disabled="form.nextButtonState"
                            @click="$refs.multiStepForm.goToNextStep()"
                        >
                            {{ form.nextStepLabel }}
                        </ff-button>
                    </section>
                </template>
            </ff-page-header>
        </template>

        <template v-if="isLoading" />

        <MultiStepInstanceForm
            v-else-if="application"
            ref="multiStepForm" :application="application" @instance-created="onInstanceCreated"
            @previous-step-state-changed="form.previousButtonState = $event"
            @next-step-state-changed="form.nextButtonState = $event"
            @next-step-label-changed="form.nextStepLabel = $event"
        />
    </ff-page>
</template>

<script>
import { mapActions, mapState } from 'pinia'

import MultiStepInstanceForm from '../../components/multi-step-forms/instance/MultiStepInstanceForm.vue'

import { getTeamProperty } from '../../composables/TeamProperties.js'

import { useActiveApplication } from '../../composables/useActiveApplication'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useDataFarmApplicationsStore } from '@/stores/data-farm-applications'

export default {
    name: 'ApplicationCreateInstance',
    components: {
        MultiStepInstanceForm
    },
    inheritAttrs: false,
    emits: ['application-updated'],
    setup () {
        const { loadActiveApplication } = useActiveApplication()

        return { loadActiveApplication }
    },
    data () {
        return {
            loading: false,
            errors: {
                name: ''
            },
            form: {
                nextButtonState: false,
                previousButtonState: false,
                nextStepLabel: 'Next'
            }
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        ...mapState(useAccountSettingsStore, ['features']),
        ...mapState(useDataFarmApplicationsStore, { application: 'activeApplication', applicationHydrated: 'applicationHydrated' }),
        isLoading () {
            return this.loading || !this.team || !this.applicationHydrated
        }
    },
    async created () {
        if (
            // Billing feature must be enabled
            this.features.billing &&
            // Team must not have billing set up
            !this.team.billing?.active &&
            !this.team.billing?.unmanaged &&
            (
                // Redirect to billing if:
                //   - subscription is not unmanaged
                //   - team has cancelled their subscription
                //   - team is not a trial team, or:
                //   - team is a trial team and:
                //     - has expired, or:
                //     - is an instanceType-limited trial and already has a instance created
                this.team.billing?.canceled ||
                !this.team.billing?.trial ||
                this.team.billing?.trialEnded ||
                (getTeamProperty(this.team, 'trial.instanceType') && this.team.instanceCount > 0)
            )
        ) {
            this.$router.push({
                name: 'team-billing',
                params: {
                    team_slug: this.team.slug
                }
            })
        }

        await this.loadActiveApplication(this.$route.params.id)
    },
    beforeUnmount () {
        this.clearActiveApplication()
    },
    methods: {
        ...mapActions(useDataFarmApplicationsStore, ['clearActiveApplication']),
        async onInstanceCreated () {
            await useContextStore().refreshTeam()

            this.$emit('application-updated')

            this.$router.push({
                name: 'application-instances',
                params: { id: this.application.id }
            })
        }
    }
}
</script>
