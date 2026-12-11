import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'vue'

import { Roles } from '../../../../../forge/lib/roles.js'
import TeamTimeSeries from '../../../../../frontend/src/pages/team/TimeSeries/index.vue'
import { useAccountSettingsStore } from '../../../../../frontend/src/stores/account-settings.js'
import { useContextStore } from '../../../../../frontend/src/stores/context.js'
import { useDataFarmTimeseriesStore } from '../../../../../frontend/src/stores/data-farm-timeseries.ts'
import { useLiveStatusStore } from '../../../../../frontend/src/stores/live-status.ts'
import { useUxLoadingStore } from '../../../../../frontend/src/stores/ux-loading.js'

const showDialog = vi.fn()

const enabled = { isTimeseriesFeatureEnabled: true, isTimeseriesFeatureEnabledForPlatform: true, isTimeseriesFeatureEnabledForTeam: true }

async function mountPage ({ features = {}, role = Roles.Owner, database = null, loadError, pending = false, teamId = 'team-1', hydrated = false, live = false } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useAccountSettingsStore(pinia).featuresCheck = { ...enabled, ...features }
    const context = useContextStore(pinia)
    context.team = teamId ? { id: teamId, slug: 'team' } : null
    context.teamMembership = { role }
    useLiveStatusStore(pinia).live = live
    const store = useDataFarmTimeseriesStore(pinia)
    store.hydrated = hydrated
    store.database = hydrated ? database : null
    store.loadDatabase.mockImplementation(async () => {
        if (pending) return new Promise(() => {})
        if (loadError) throw loadError
        store.database = database
        store.hydrated = true
    })
    const page = mount(TeamTimeSeries, {
        global: {
            plugins: [pinia],
            stubs: {
                'ff-page': { template: '<div data-el="timeseries-page"><slot name="header" /><slot /></div>' },
                'ff-page-header': { name: 'ff-page-header', props: ['tabs'], template: '<div data-el="page-header"><slot name="status" /></div>' },
                'router-view': { template: '<div data-el="router-view" />' },
                DatabaseStatusPolling: { template: '<div data-el="status-polling" />' },
                StatusBadge: { props: ['status', 'text'], template: '<span data-el="timeseries-status" :data-status="status">{{ text }}</span>' },
                'ff-loading': { props: ['message'], template: '<div data-el="loading">{{ message }}</div>' },
                'ff-button': { emits: ['click'], template: '<button @click="$emit(\'click\')"><slot /></button>' },
                FeatureUnavailable: { template: '<div data-el="platform-unavailable" />' },
                FeatureUnavailableToTeam: { template: '<div data-el="team-unavailable" />' },
                CreateDatabaseDialog: {
                    name: 'CreateDatabaseDialog',
                    setup (_, { expose }) {
                        expose({ show: showDialog })
                        return () => h('div', { 'data-el': 'create-dialog' })
                    }
                }
            }
        }
    })
    await flushPromises()
    return { page, store, context, settings: useAccountSettingsStore(pinia), uxLoading: useUxLoadingStore(pinia) }
}

describe('Team Time-Series page', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows the not available state without a banner and loads nothing when the feature flag is off', async () => {
        const { page, store, uxLoading } = await mountPage({ features: { isTimeseriesFeatureEnabled: false } })
        expect(page.find('[data-el="timeseries-page"]').exists()).toBe(true)
        expect(page.text()).toContain('Time-Series is not available!')
        expect(page.find('[data-el="platform-unavailable"]').exists()).toBe(false)
        expect(page.find('[data-el="team-unavailable"]').exists()).toBe(false)
        expect(store.loadDatabase).not.toHaveBeenCalled()
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(false, 'Loading Time-Series...')
    })

    test('shows the platform banner and loads nothing when the platform does not have the feature', async () => {
        const { page, store, uxLoading } = await mountPage({ features: { isTimeseriesFeatureEnabledForPlatform: false } })
        expect(page.find('[data-el="platform-unavailable"]').exists()).toBe(true)
        expect(page.text()).toContain('Time-Series is not available!')
        expect(store.loadDatabase).not.toHaveBeenCalled()
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(false, 'Loading Time-Series...')
    })

    test('shows the team banner and loads nothing when the team type does not have the feature', async () => {
        const { page, store } = await mountPage({ features: { isTimeseriesFeatureEnabledForTeam: false } })
        expect(page.find('[data-el="team-unavailable"]').exists()).toBe(true)
        expect(page.find('[data-el="platform-unavailable"]').exists()).toBe(false)
        expect(store.loadDatabase).not.toHaveBeenCalled()
    })

    test('loads the team database once', async () => {
        const { store } = await mountPage()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('waits for the team before loading', async () => {
        const { store, context } = await mountPage({ teamId: null })
        expect(store.loadDatabase).not.toHaveBeenCalled()
        context.team = { id: 'team-1', slug: 'team' }
        await flushPromises()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('loads once the feature flag resolves after the team', async () => {
        const { store, settings } = await mountPage({ features: { isTimeseriesFeatureEnabled: false } })
        settings.featuresCheck = { ...enabled }
        await flushPromises()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('does not reload a database the store already holds', async () => {
        const { page, store } = await mountPage({ hydrated: true, database: { id: 'db-1', state: 'provisioning' } })
        expect(store.loadDatabase).not.toHaveBeenCalled()
        expect(page.find('[data-el="router-view"]').exists()).toBe(true)
    })

    test('reloads after switching team', async () => {
        const { store, context } = await mountPage()
        store.hydrated = false
        context.team = { id: 'team-2', slug: 'other' }
        await flushPromises()
        expect(store.loadDatabase).toHaveBeenCalledTimes(2)
    })

    test('shows the page loader until the database has loaded', async () => {
        const { page, uxLoading } = await mountPage({ pending: true })
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(true, 'Loading Time-Series...')
        expect(page.find('[data-el="no-database"]').exists()).toBe(false)
    })

    test('hides the page loader once the database has loaded', async () => {
        const { uxLoading } = await mountPage()
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(false, 'Loading Time-Series...')
    })

    test('shows an error with a way to try again when the load fails', async () => {
        const { page, store, uxLoading } = await mountPage({ loadError: new Error('forbidden') })
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(false, 'Loading Time-Series...')
        expect(page.find('[data-el="timeseries-load-failed"]').text()).toContain('The time-series database could not be loaded.')
        expect(page.find('[data-el="no-database"]').exists()).toBe(false)
        store.loadDatabase.mockImplementation(async () => {
            store.database = null
            store.hydrated = true
        })
        await page.find('[data-action="retry-load-timeseries"]').trigger('click')
        await flushPromises()
        expect(store.loadDatabase).toHaveBeenCalledTimes(2)
        expect(page.find('[data-el="timeseries-load-failed"]').exists()).toBe(false)
        expect(page.find('[data-el="no-database"]').exists()).toBe(true)
    })

    test('hides the page loader when leaving the page', async () => {
        const { page, uxLoading } = await mountPage({ pending: true })
        page.unmount()
        expect(uxLoading.setPageLoader).toHaveBeenLastCalledWith(false)
    })

    describe('when the team has no database', () => {
        test('offers an owner a button that opens the create dialog', async () => {
            const { page } = await mountPage()
            await page.find('[data-el="no-database"] [data-action="create-database"]').trigger('click')
            expect(showDialog).toHaveBeenCalledOnce()
        })

        test('tells a member an owner needs to set it up, with no button', async () => {
            const { page } = await mountPage({ role: Roles.Member })
            const emptyState = page.find('[data-el="no-database"]')
            expect(emptyState.text()).toContain('Once a team owner sets one up')
            expect(emptyState.find('[data-action="create-database"]').exists()).toBe(false)
            expect(page.find('[data-el="create-dialog"]').exists()).toBe(false)
        })
    })

    describe('with a database', () => {
        test('shows the Overview, Connection and Settings tabs and the tab content', async () => {
            const { page } = await mountPage({ database: { id: 'db-1', state: 'ready' } })
            const tabs = page.findComponent({ name: 'ff-page-header' }).props('tabs')
            expect(tabs.map(t => t.label)).toEqual(['Overview', 'Connection', 'Settings'])
            expect(tabs.map(t => t.to.name)).toEqual(['team-timeseries-overview', 'team-timeseries-connection', 'team-timeseries-settings'])
            expect(page.find('[data-el="router-view"]').exists()).toBe(true)
            expect(page.find('[data-el="no-database"]').exists()).toBe(false)
        })

        test.each([
            [{ state: 'provisioning' }, 'info', 'Provisioning'],
            [{ state: 'provisioning', stateDetail: 'Resuming' }, 'info', 'Resuming'],
            [{ state: 'provisioning', stateDetail: 'Recreating after restart' }, 'info', 'Restarting'],
            [{ state: 'provisioning', stateDetail: 'Rotating credentials' }, 'info', 'Rotating'],
            [{ state: 'ready' }, 'success', 'Ready'],
            [{ state: 'suspended', stateDetail: 'trial_ended' }, 'suspended', 'Suspended'],
            [{ state: 'error', stateDetail: 'boom' }, 'error', 'Error'],
            [{ state: 'deleting' }, 'stopping', 'Deleting'],
            [{ state: 'ready', status: 'running' }, 'success', 'Ready'],
            [{ state: 'ready', status: 'unknown' }, 'success', 'Ready'],
            [{ state: 'ready', status: 'starting' }, 'starting', 'Starting'],
            [{ state: 'ready', status: 'stopped' }, 'stopped', 'Stopped'],
            [{ state: 'ready', status: 'error' }, 'error', 'Not running']
        ])('shows a %o database as a %s badge reading %s', async (database, status, text) => {
            const { page } = await mountPage({ database: { id: 'db-1', ...database } })
            const badge = page.find('[data-el="timeseries-status"]')
            expect(badge.attributes('data-status')).toBe(status)
            expect(badge.text()).toBe(text)
        })
    })

    test('shows no tabs or badge without a database', async () => {
        const { page } = await mountPage()
        expect(page.findComponent({ name: 'ff-page-header' }).props('tabs')).toBeFalsy()
        expect(page.find('[data-el="timeseries-status"]').exists()).toBe(false)
        expect(page.find('[data-el="router-view"]').exists()).toBe(false)
    })

    test('adds status polling when live updates are off', async () => {
        const { page } = await mountPage({ hydrated: true, database: { id: 'db-1', state: 'provisioning' } })
        expect(page.find('[data-el="status-polling"]').exists()).toBe(true)
    })

    test('leaves status polling out when live updates are on', async () => {
        const { page } = await mountPage({ hydrated: true, database: { id: 'db-1', state: 'provisioning' }, live: true })
        expect(page.find('[data-el="status-polling"]').exists()).toBe(false)
    })

    test('leaves status polling out without a database', async () => {
        const { page } = await mountPage()
        expect(page.find('[data-el="status-polling"]').exists()).toBe(false)
    })
})
