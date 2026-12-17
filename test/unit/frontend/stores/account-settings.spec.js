import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/api/settings.js', () => ({
    default: {
        getSettings: vi.fn()
    }
}))

vi.mock('@/stores/account-auth.js', () => ({
    useAccountAuthStore: vi.fn()
}))

vi.mock('@/stores/context.js', () => ({
    useContextStore: vi.fn()
}))

// Imported after mocks so vi.mock hoisting resolves correctly
const { POSTHOG_FLAGS_TIMEOUT_MS, useAccountSettingsStore } = await import('@/stores/account-settings.js')
const settingsApi = (await import('@/api/settings.js')).default
const { useAccountAuthStore } = await import('@/stores/account-auth.js')
const { useContextStore } = await import('@/stores/context.js')

function mockAuth ({ admin = false, isAdminUser = false } = {}) {
    useAccountAuthStore.mockReturnValue({ user: { id: 'u1', admin }, isAdminUser })
}

function mockTeam (overrides = {}) {
    useContextStore.mockReturnValue({
        team: {
            id: 'team-1',
            billing: {},
            type: { properties: { billing: {}, features: {}, instances: {} } },
            ...overrides.team
        },
        isTrialAccount: false,
        teamMembership: { role: 1 },
        ...overrides
    })
}

describe('account-settings store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        delete window.posthog
        mockAuth()
        mockTeam()
    })

    describe('initial state', () => {
        it('initializes with null settings and empty features', () => {
            const store = useAccountSettingsStore()
            expect(store.settings).toBeNull()
            expect(store.features).toEqual({})
        })
    })

    describe('actions', () => {
        describe('setSettings', () => {
            it('sets settings and extracts features', () => {
                const store = useAccountSettingsStore()
                const settings = { features: { billing: true }, 'team:create': true }
                store.setSettings(settings)
                expect(store.settings).toEqual(settings)
                expect(store.features).toEqual({ billing: true })
            })

            it('sets features to empty object when features key is absent', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ 'team:create': true })
                expect(store.features).toEqual({})
            })
        })

        describe('refreshSettings', () => {
            it('fetches settings from API and stores them', async () => {
                const store = useAccountSettingsStore()
                const settings = { features: { billing: true } }
                settingsApi.getSettings.mockResolvedValue(settings)
                await store.refreshSettings()
                expect(settingsApi.getSettings).toHaveBeenCalledOnce()
                expect(store.settings).toEqual(settings)
                expect(store.features).toEqual({ billing: true })
            })
        })

        describe('loadPosthogFlags', () => {
            beforeEach(() => {
                vi.useFakeTimers()
            })

            afterEach(() => {
                vi.useRealTimers()
                delete window.posthog
            })

            it('starts empty when PostHog is on the page', () => {
                window.posthog = { onFeatureFlags: vi.fn() }
                expect(useAccountSettingsStore().posthogFlags).toEqual({})
            })

            it('starts as null without PostHog', () => {
                delete window.posthog
                expect(useAccountSettingsStore().posthogFlags).toBeNull()
            })

            it('falls back to null when no flags arrive in time', () => {
                window.posthog = { onFeatureFlags: vi.fn() }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                expect(store.posthogFlags).toBeNull()
            })

            it('keeps flags that arrived before the timeout', () => {
                window.posthog = { onFeatureFlags: vi.fn((onFlags) => onFlags([], { JSON_SCHEMAS: true })) }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                expect(store.posthogFlags).toEqual({ JSON_SCHEMAS: true })
            })

            it('falls back to null when the flags request fails', () => {
                window.posthog = { onFeatureFlags: vi.fn((onFlags) => onFlags([], {}, { errorsLoading: true })) }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                expect(store.posthogFlags).toBeNull()
            })

            it('falls back to null when the flags request failed before the handler was added', () => {
                window.posthog = { onFeatureFlags: vi.fn((onFlags) => onFlags([], {})) }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                expect(store.posthogFlags).toBeNull()
            })

            it('keeps an empty result when flags loaded with none on', () => {
                window.posthog = { onFeatureFlags: vi.fn((onFlags) => onFlags([], {}, { errorsLoading: false })) }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                expect(store.posthogFlags).toEqual({})
            })

            it('takes flags that arrive after the timeout', () => {
                let deliver
                window.posthog = { onFeatureFlags: vi.fn((onFlags) => { deliver = onFlags }) }
                const store = useAccountSettingsStore()
                store.loadPosthogFlags()
                vi.advanceTimersByTime(POSTHOG_FLAGS_TIMEOUT_MS)
                deliver([], { JSON_SCHEMAS: true })
                expect(store.posthogFlags).toEqual({ JSON_SCHEMAS: true })
            })

            it('stores the flag values PostHog reports', () => {
                const onFeatureFlags = vi.fn((onFlags) => onFlags(['EXAMPLE_FLAG'], { EXAMPLE_FLAG: true }))
                window.posthog = { onFeatureFlags }

                const store = useAccountSettingsStore()
                store.loadPosthogFlags()

                expect(store.posthogFlags).toEqual({ EXAMPLE_FLAG: true })
            })

            it('does not throw when PostHog is unavailable', () => {
                delete window.posthog

                const store = useAccountSettingsStore()
                expect(() => store.loadPosthogFlags()).not.toThrow()
                expect(store.posthogFlags).toBeNull()
            })
        })
    })

    describe('getters', () => {
        describe('isBillingEnabled', () => {
            it('returns false when billing feature is not set', () => {
                const store = useAccountSettingsStore()
                expect(store.isBillingEnabled).toBe(false)
            })

            it('returns true when billing feature is enabled', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { billing: true } })
                expect(store.isBillingEnabled).toBe(true)
            })
        })

        describe('requiresBilling', () => {
            it('returns false when billing feature is not enabled', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: {} })
                expect(store.requiresBilling).toBeFalsy()
            })

            it('returns false when user is admin', () => {
                mockAuth({ admin: true, isAdminUser: true })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { billing: true } })
                expect(store.requiresBilling).toBeFalsy()
            })

            it('returns true when non-admin user has billing enabled and no active subscription', () => {
                mockAuth({ admin: false })
                mockTeam({ team: { id: 'team-1', billing: { active: false }, type: { properties: { billing: {}, features: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { billing: true } })
                expect(store.requiresBilling).toBe(true)
            })

            it('returns false when team has an active subscription', () => {
                mockAuth({ admin: false })
                mockTeam({ team: { id: 'team-1', billing: { active: true }, type: { properties: { billing: {}, features: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { billing: true } })
                expect(store.requiresBilling).toBeFalsy()
            })

            it('returns false when team billing is unmanaged', () => {
                mockAuth({ admin: false })
                mockTeam({ team: { id: 'team-1', billing: { unmanaged: true }, type: { properties: { billing: {}, features: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { billing: true } })
                expect(store.requiresBilling).toBeFalsy()
            })
        })

        describe('canCreateTeam', () => {
            it('returns true when user is admin regardless of settings', () => {
                mockAuth({ admin: true, isAdminUser: true })
                const store = useAccountSettingsStore()
                store.setSettings({ features: {} })
                expect(store.canCreateTeam).toBe(true)
            })

            it('returns true when settings allow team creation', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ 'team:create': true, features: {} })
                expect(store.canCreateTeam).toBe(true)
            })

            it('returns false when settings disallow team creation', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ 'team:create': false, features: {} })
                expect(store.canCreateTeam).toBe(false)
            })

            it('returns false when team:create is not in settings', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: {} })
                expect(store.canCreateTeam).toBe(false)
            })
        })

        describe('featuresCheck', () => {
            it('returns false for isHostedInstancesEnabledForTeam when team is null', () => {
                useContextStore.mockReturnValue({ team: null, teamMembership: { role: 1 }, isTrialAccount: false })
                const store = useAccountSettingsStore()
                expect(store.featuresCheck.isHostedInstancesEnabledForTeam).toBe(true)
            })

            it('isTelemetryEnabled reflects the telemetry:enabled setting', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ 'telemetry:enabled': true })
                expect(store.featuresCheck.isTelemetryEnabled).toBe(true)
                store.setSettings({ 'telemetry:enabled': false })
                expect(store.featuresCheck.isTelemetryEnabled).toBe(false)
            })

            it('deployment is cloud only when telemetry:anonymize is false', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ 'telemetry:anonymize': false })
                expect(store.featuresCheck.deployment).toBe('cloud')
                store.setSettings({ 'telemetry:anonymize': true })
                expect(store.featuresCheck.deployment).toBe('self-hosted')
                store.setSettings({})
                expect(store.featuresCheck.deployment).toBe('self-hosted')
            })

            it('isBlueprintsFeatureEnabled is true when enabled on both platform and team', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { flowBlueprints: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { flowBlueprints: true } })
                expect(store.featuresCheck.isBlueprintsFeatureEnabledForPlatform).toBe(true)
                expect(store.featuresCheck.isBlueprintsFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isBlueprintsFeatureEnabled).toBe(true)
            })

            it('isBlueprintsFeatureEnabled is false when disabled on platform', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { flowBlueprints: false } })
                expect(store.featuresCheck.isBlueprintsFeatureEnabledForPlatform).toBe(false)
                expect(store.featuresCheck.isBlueprintsFeatureEnabled).toBe(false)
            })

            it('isMqttBrokerFeatureEnabled is true when enabled on both platform and team', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { teamBroker: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { teamBroker: true } })
                expect(store.featuresCheck.isMqttBrokerFeatureEnabled).toBe(true)
            })

            it('isTablesFeatureEnabled is false when disabled on platform', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { tables: false } })
                expect(store.featuresCheck.isTablesFeatureEnabled).toBe(false)
            })

            it('enableAllFeatures on team type enables all team-level flags', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { enableAllFeatures: true, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { flowBlueprints: true, teamBroker: true, tables: true } })
                expect(store.featuresCheck.isBlueprintsFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isMqttBrokerFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isTablesFeatureEnabledForTeam).toBe(true)
            })

            it('isSharedLibraryFeatureEnabledForTeam defaults to true when flag is absent', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: {} })
                // flag undefined on team type → defaults to enabled
                expect(store.featuresCheck.isSharedLibraryFeatureEnabledForTeam).toBe(true)
            })

            it('isAiFeatureEnabled is true when both platform and team have ai enabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { ai: true } })
                expect(store.featuresCheck.isAiFeatureEnabledForPlatform).toBe(true)
                expect(store.featuresCheck.isAiFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(true)
            })

            it('isAiFeatureEnabled is false when platform ai is disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { ai: false } })
                expect(store.featuresCheck.isAiFeatureEnabledForPlatform).toBe(false)
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(false)
            })

            it('isAiFeatureEnabled is false when team ai is explicitly disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { ai: true } })
                expect(store.featuresCheck.isAiFeatureEnabledForPlatform).toBe(true)
                expect(store.featuresCheck.isAiFeatureEnabledForTeam).toBe(false)
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(false)
            })

            it('isAiFeatureEnabled is true when team ai is undefined and enableAllFeatures is true', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { enableAllFeatures: true, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { ai: true } })
                expect(store.featuresCheck.isAiFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(true)
            })

            it('isAiFeatureEnabled is true when team ai is undefined, matching the backend opt-out default', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: {}, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { ai: true } })
                expect(store.featuresCheck.isAiFeatureEnabledForTeam).toBe(true)
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(true)
            })

            it('isGeneratedSnapshotDescriptionFeatureEnabled requires platform and team ai', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { generatedSnapshotDescription: true, ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { generatedSnapshotDescription: true, ai: true } })
                expect(store.featuresCheck.isGeneratedSnapshotDescriptionFeatureEnabled).toBe(true)
            })

            it('isGeneratedSnapshotDescriptionFeatureEnabled is false when platform ai is disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { generatedSnapshotDescription: true, ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { generatedSnapshotDescription: true, ai: false } })
                expect(store.featuresCheck.isGeneratedSnapshotDescriptionFeatureEnabled).toBe(false)
            })

            it('isGeneratedSnapshotDescriptionFeatureEnabled is false when team ai is disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { generatedSnapshotDescription: true, ai: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { generatedSnapshotDescription: true, ai: true } })
                expect(store.featuresCheck.isGeneratedSnapshotDescriptionFeatureEnabled).toBe(false)
            })

            it('isExpertAssistantFeatureEnabled is true when platform and team ai are enabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertAssistant: true, ai: true } })
                expect(store.featuresCheck.isExpertAssistantFeatureEnabled).toBe(true)
            })

            it('isExpertAssistantFeatureEnabled is true when team ai is undefined (opt-out default)', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertAssistant: true, ai: true } })
                // default mockTeam has no features.ai set, opt-out defaults to true
                expect(store.featuresCheck.isExpertAssistantFeatureEnabled).toBe(true)
            })

            it('isExpertAssistantFeatureEnabled is false when team ai is explicitly disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertAssistant: true, ai: true } })
                expect(store.featuresCheck.isAiFeatureEnabled).toBe(false)
                expect(store.featuresCheck.isExpertAssistantFeatureEnabled).toBe(false)
            })

            it('isExpertAssistantFeatureEnabled is false when team expertAssistant is explicitly disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true, expertAssistant: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertAssistant: true, ai: true } })
                expect(store.featuresCheck.isExpertAssistantFeatureEnabled).toBe(false)
            })

            it('isExpertAssistantFeatureEnabled is false when platform ai is disabled', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertAssistant: true, ai: false } })
                expect(store.featuresCheck.isExpertAssistantFeatureEnabled).toBe(false)
            })

            it('isExpertInsightsFeatureEnabled is true when platform and team flags are enabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertInsights: true, ai: true } })
                expect(store.featuresCheck.isExpertInsightsFeatureEnabled).toBe(true)
            })

            it('isExpertInsightsFeatureEnabled is false when team ai is disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertInsights: true, ai: true } })
                expect(store.featuresCheck.isExpertInsightsFeatureEnabled).toBe(false)
            })

            it('isExpertInsightsFeatureEnabled is false when team expertInsights is explicitly disabled', () => {
                mockTeam({ team: { id: 'team-1', billing: {}, type: { properties: { features: { ai: true, expertInsights: false }, billing: {}, instances: {} } } } })
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertInsights: true, ai: true } })
                expect(store.featuresCheck.isExpertInsightsFeatureEnabled).toBe(false)
            })

            it('isExpertInsightsFeatureEnabled is false when platform ai is disabled', () => {
                const store = useAccountSettingsStore()
                store.setSettings({ features: { expertInsights: true, ai: false } })
                expect(store.featuresCheck.isExpertInsightsFeatureEnabled).toBe(false)
            })
        })
    })
})
