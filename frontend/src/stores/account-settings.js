import { defineStore } from 'pinia'

import settingsApi from '@/api/settings.js'
import { buildFeatureChecks } from '@/composables/FeatureChecks'
import { useAccountAuthStore } from '@/stores/account-auth.js'
import { useContextStore } from '@/stores/context.js'

export const POSTHOG_FLAGS_TIMEOUT_MS = 3000

export const useAccountSettingsStore = defineStore('account-settings', {
    state: () => ({
        settings: null,
        features: {},
        posthogFlags: window.posthog ? {} : null
    }),
    getters: {
        isBillingEnabled: state => !!state.features.billing,
        requiresBilling (state) {
            const authStore = useAccountAuthStore()
            const contextStore = useContextStore()
            const isNotAdmin = authStore.user && !authStore.user.admin
            return isNotAdmin &&
                state.features.billing &&
                !contextStore.team?.billing?.unmanaged &&
                (!contextStore.isTrialAccount || contextStore.team?.billing?.trialEnded) &&
                !contextStore.team?.type?.properties?.billing?.disabled &&
                !contextStore.team?.billing?.active
        },
        canCreateTeam (state) {
            if (useAccountAuthStore().isAdminUser) {
                return true
            }
            return Object.prototype.hasOwnProperty.call(state.settings, 'team:create') &&
                state.settings['team:create']
        },
        featuresCheck (state) {
            const contextStore = useContextStore()
            const team = contextStore.team
            const checks = buildFeatureChecks(state, team)

            // Instances (deprecated, used for the free team type)
            checks.isHostedInstancesEnabledForTeam = true

            // External broker: platform check is its own, team check reuses MqttBroker's
            checks.isExternalMqttBrokerFeatureEnabled =
                checks.isExternalMqttBrokerFeatureEnabledForPlatform && checks.isMqttBrokerFeatureEnabledForTeam

            checks.deployment = checks.isTelemetryAnonymized === false ? 'cloud' : 'self-hosted'

            return checks
        }
    },
    actions: {
        setSettings (settings) {
            this.settings = settings
            this.features = settings.features || {}
        },
        async refreshSettings () {
            const settings = await settingsApi.getSettings()
            this.setSettings(settings)
        },
        loadPosthogFlags () {
            if (!window.posthog) return
            let received = false
            try {
                window.posthog.onFeatureFlags((_flags, values, { errorsLoading } = {}) => {
                    if (errorsLoading ?? !Object.keys(values || {}).length) return
                    received = true
                    this.posthogFlags = values || {}
                })
                setTimeout(() => {
                    if (!received) this.posthogFlags = null
                }, POSTHOG_FLAGS_TIMEOUT_MS)
            } catch (err) {
                console.error('Error loading PostHog feature flags', err)
            }
        }
    },
    persist: {
        pick: ['settings', 'features'],
        storage: localStorage
    }
})
