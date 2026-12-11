import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useUxNavigationStore } from '@/stores/ux-navigation.js'

vi.mock('@/stores/context.js', () => ({
    useContextStore: vi.fn(() => ({
        team: null,
        teamMembership: { role: 0 },
        isTrialAccountExpired: false
    }))
}))

vi.mock('@/stores/account-settings.js', () => ({
    useAccountSettingsStore: vi.fn(() => ({
        features: {},
        featuresCheck: {
            isBlueprintsFeatureEnabledForPlatform: true,
            isCertifiedNodesFeatureEnabledForPlatform: false,
            isHostedInstancesEnabledForTeam: true,
            isDeviceGroupsFeatureEnabled: true,
            isDevOpsPipelinesFeatureEnabled: true,
            isBOMFeatureEnabled: true,
            isMqttBrokerFeatureEnabled: true,
            isMqttBrokerFeatureEnabledForPlatform: true,
            isInstanceResourcesFeatureEnabled: true,
            isInstanceResourcesFeatureEnabledForPlatform: true,
            isTablesFeatureEnabled: true,
            isTablesFeatureEnabledForPlatform: true,
            isSharedLibraryFeatureEnabledForPlatform: true,
            isSharedLibraryFeatureEnabledForTeam: true
        },
        requiresBilling: false
    }))
}))

// ux-navigation reads isNewlyCreatedUser/userActions from useUxStore inside mainNavContexts
vi.mock('@/stores/ux.js', () => ({
    useUxStore: vi.fn(() => ({
        isNewlyCreatedUser: false,
        userActions: { hasOpenedDeviceEditor: false }
    }))
}))

const TEAM_STUB = {
    slug: 'test-team',
    createdAt: new Date().toISOString(),
    memberCount: 2
}

const FEATURES_STUB = {
    isBlueprintsFeatureEnabledForPlatform: true,
    isCertifiedNodesFeatureEnabledForPlatform: false,
    isHostedInstancesEnabledForTeam: true,
    isDeviceGroupsFeatureEnabled: true,
    isDevOpsPipelinesFeatureEnabled: true,
    isBOMFeatureEnabled: true,
    isMqttBrokerFeatureEnabled: true,
    isMqttBrokerFeatureEnabledForPlatform: true,
    isInstanceResourcesFeatureEnabled: true,
    isInstanceResourcesFeatureEnabledForPlatform: true,
    isTablesFeatureEnabled: true,
    isTablesFeatureEnabledForPlatform: true,
    isSharedLibraryFeatureEnabledForPlatform: true,
    isSharedLibraryFeatureEnabledForTeam: true
}

describe('ux-navigation store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
    })

    it('initializes with team context', () => {
        const store = useUxNavigationStore()
        expect(store.mainNav.context).toBe('team')
        expect(store.mainNav.backToButton).toBeNull()
    })

    it('setMainNavContext updates the active context', () => {
        const store = useUxNavigationStore()
        store.setMainNavContext('admin')
        expect(store.mainNav.context).toBe('admin')
    })

    it('setMainNavBackButton stores the button object', () => {
        const store = useUxNavigationStore()
        const button = { label: 'Back', to: { name: 'home' } }
        store.setMainNavBackButton(button)
        expect(store.mainNav.backToButton).toEqual(button)
    })

    it('$reset restores initial state', () => {
        const store = useUxNavigationStore()
        store.setMainNavContext('admin')
        store.setMainNavBackButton({ label: 'Back' })

        store.$reset()

        expect(store.mainNav.context).toBe('team')
        expect(store.mainNav.backToButton).toBeNull()
    })

    describe('mainNavContext getter', () => {
        it('returns [] when no team and context is team', () => {
            // bridge mock returns team: null by default
            const store = useUxNavigationStore()
            expect(store.mainNavContext).toEqual([])
        })

        it('returns [] for the none context', () => {
            const store = useUxNavigationStore()
            store.setMainNavContext('none')
            expect(store.mainNavContext).toEqual([])
        })

        it('returns admin entries for admin context without requiring a team', () => {
            const store = useUxNavigationStore()
            store.setMainNavContext('admin')
            const allTags = store.mainNavContext.flatMap(g => g.entries.map(e => e.tag))
            expect(allTags).toContain('admin-overview')
            expect(allTags).toContain('admin-users')
        })

        it('returns user settings entries for user context', () => {
            const store = useUxNavigationStore()
            store.setMainNavContext('user')
            const allTags = store.mainNavContext.flatMap(g => g.entries.map(e => e.tag))
            expect(allTags).toContain('account-settings')
            expect(allTags).toContain('account-security')
        })

        it('returns team entries when bridge provides a team', async () => {
            const { useContextStore } = await import('@/stores/context.js')
            const { useAccountSettingsStore } = await import('@/stores/account-settings.js')
            vi.mocked(useContextStore).mockReturnValue({
                team: TEAM_STUB,
                teamMembership: { role: 50 }, // Owner
                isTrialAccountExpired: false
            })
            vi.mocked(useAccountSettingsStore).mockReturnValue({
                features: {},
                featuresCheck: FEATURES_STUB,
                requiresBilling: false
            })

            const store = useUxNavigationStore()
            store.setMainNavContext('team')
            const allTags = store.mainNavContext.flatMap(g => g.entries.map(e => e.tag))
            expect(allTags).toContain('team-home')
            expect(allTags).toContain('team-instances')
            expect(allTags).toContain('team-members')
        })

        describe('Schemas entry', () => {
            async function schemasEntry (isJsonSchemasFeatureEnabled) {
                const { useContextStore } = await import('@/stores/context.js')
                const { useAccountSettingsStore } = await import('@/stores/account-settings.js')
                vi.mocked(useContextStore).mockReturnValue({
                    team: TEAM_STUB,
                    teamMembership: { role: 50 },
                    isTrialAccountExpired: false
                })
                vi.mocked(useAccountSettingsStore).mockReturnValue({
                    features: {},
                    featuresCheck: { ...FEATURES_STUB, isJsonSchemasFeatureEnabled },
                    requiresBilling: false
                })

                const store = useUxNavigationStore()
                store.setMainNavContext('team')
                const operations = store.mainNavContext.find(g => g.title === 'Operations')
                return { operations, entry: operations.entries.find(e => e.tag === 'team-schemas') }
            }

            it('shows directly after Tables and links to the schemas route when the feature is on', async () => {
                const { operations, entry } = await schemasEntry(true)
                const tags = operations.entries.map(e => e.tag)
                expect(tags.indexOf('team-schemas')).toBe(tags.indexOf('team-tables') + 1)
                expect(entry.label).toBe('Schemas')
                expect(entry.to).toEqual({ name: 'team-schemas', params: { team_slug: 'test-team' } })
            })

            it('is not shown when the feature is off', async () => {
                const { entry } = await schemasEntry(false)
                expect(entry).toBeUndefined()
            })
        })

        describe('Time-Series entry', () => {
            async function timeseriesEntry (isTimeseriesFeatureEnabled, role = 50, features = {}) {
                const { useContextStore } = await import('@/stores/context.js')
                const { useAccountSettingsStore } = await import('@/stores/account-settings.js')
                vi.mocked(useContextStore).mockReturnValue({
                    team: TEAM_STUB,
                    teamMembership: { role },
                    isTrialAccountExpired: false
                })
                vi.mocked(useAccountSettingsStore).mockReturnValue({
                    features: {},
                    featuresCheck: { ...FEATURES_STUB, isJsonSchemasFeatureEnabled: true, isTimeseriesFeatureEnabled, isTimeseriesFeatureEnabledForPlatform: true, isTimeseriesFeatureEnabledForTeam: true, ...features },
                    requiresBilling: false
                })

                const store = useUxNavigationStore()
                store.setMainNavContext('team')
                const operations = store.mainNavContext.find(g => g.title === 'Operations')
                return { operations, entry: operations.entries.find(e => e.tag === 'team-timeseries') }
            }

            it('shows its own entry after Schemas and links to the time-series route when the feature is on', async () => {
                const { operations, entry } = await timeseriesEntry(true)
                const tags = operations.entries.map(e => e.tag)
                expect(tags.indexOf('team-timeseries')).toBe(tags.indexOf('team-schemas') + 1)
                expect(entry.label).toBe('Time-Series')
                expect(entry.to).toEqual({ name: 'team-timeseries', params: { team_slug: 'test-team' } })
            })

            it('is not shown when the feature is off', async () => {
                const { entry } = await timeseriesEntry(false)
                expect(entry).toBeUndefined()
            })

            it('is not shown to team viewers', async () => {
                const { entry } = await timeseriesEntry(true, 10)
                expect(entry).toBeUndefined()
            })

            it('is a normal link when the platform and team have the feature', async () => {
                const { entry } = await timeseriesEntry(true)
                expect(entry.featureUnavailable).toBe(false)
            })

            it('is marked unavailable when the team type does not have the feature', async () => {
                const { entry } = await timeseriesEntry(true, 50, { isTimeseriesFeatureEnabledForTeam: false })
                expect(entry.featureUnavailable).toBe(true)
            })

            it('is marked unavailable when the platform does not have the feature', async () => {
                const { entry } = await timeseriesEntry(true, 50, { isTimeseriesFeatureEnabledForPlatform: false })
                expect(entry.featureUnavailable).toBe(true)
            })
        })
    })
})
