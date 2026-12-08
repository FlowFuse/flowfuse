import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { h, reactive } from 'vue'

import TeamTimeSeries from '../../../../../frontend/src/pages/team/TimeSeries/index.vue'

const enabled = { isTimeseriesFeatureEnabled: true, isTimeseriesFeatureEnabledForPlatform: true, isTimeseriesFeatureEnabledForTeam: true }

const mocks = vi.hoisted(() => ({
    settingsStore: null,
    accountStore: null,
    contextStore: null,
    timeseriesStore: null,
    showDialog: vi.fn()
}))

vi.mock('@/stores/account-settings.js', () => ({ useAccountSettingsStore: () => mocks.settingsStore }))
vi.mock('@/stores/account.js', () => ({ useAccountStore: () => mocks.accountStore }))
vi.mock('@/stores/context.js', () => ({ useContextStore: () => mocks.contextStore }))
vi.mock('@/stores/data-farm-timeseries', () => ({ useDataFarmTimeseriesStore: () => mocks.timeseriesStore }))

async function mountPage () {
    const wrapper = mount(TeamTimeSeries, {
        global: {
            stubs: {
                'ff-page': { template: '<div data-el="timeseries-page"><slot name="header" /><slot /></div>' },
                'ff-page-header': true,
                'ff-loading': { props: ['message'], template: '<div data-el="loading">{{ message }}</div>' },
                'ff-button': { emits: ['click'], template: '<button @click="$emit(\'click\')"><slot /></button>' },
                CreateDatabaseDialog: {
                    name: 'CreateDatabaseDialog',
                    setup (_, { expose }) {
                        expose({ show: mocks.showDialog })
                        return () => h('div', { 'data-el': 'create-dialog' })
                    }
                },
                FeatureUnavailable: { template: '<div data-el="platform-unavailable" />' },
                FeatureUnavailableToTeam: { template: '<div data-el="team-unavailable" />' }
            }
        }
    })
    await flushPromises()
    return wrapper
}

const loadsDatabase = database => {
    mocks.timeseriesStore.loadDatabase.mockImplementation(async () => {
        mocks.timeseriesStore.database = database
    })
}

describe('Team Time-Series page', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.settingsStore = reactive({ featuresCheck: { ...enabled } })
        mocks.accountStore = reactive({ pendingTeamChange: false })
        mocks.contextStore = reactive({ teamMembership: { role: 50 } })
        mocks.timeseriesStore = reactive({ database: null, loadDatabase: vi.fn() })
        loadsDatabase(null)
    })

    test('shows nothing when the feature is off', async () => {
        mocks.settingsStore.featuresCheck.isTimeseriesFeatureEnabled = false
        expect((await mountPage()).find('[data-el="timeseries-page"]').exists()).toBe(false)
    })

    test('shows the platform banner and loads nothing when the platform does not have the feature', async () => {
        mocks.settingsStore.featuresCheck.isTimeseriesFeatureEnabledForPlatform = false
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="platform-unavailable"]').exists()).toBe(true)
        expect(wrapper.text()).toContain('Time-Series is not available!')
        expect(mocks.timeseriesStore.loadDatabase).not.toHaveBeenCalled()
    })

    test('shows the team banner and loads nothing when the team type does not have the feature', async () => {
        mocks.settingsStore.featuresCheck.isTimeseriesFeatureEnabledForTeam = false
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="team-unavailable"]').exists()).toBe(true)
        expect(wrapper.find('[data-el="platform-unavailable"]').exists()).toBe(false)
        expect(mocks.timeseriesStore.loadDatabase).not.toHaveBeenCalled()
    })

    test('loads the team database once', async () => {
        await mountPage()
        expect(mocks.timeseriesStore.loadDatabase).toHaveBeenCalledOnce()
    })

    test('shows a loader while the database loads', async () => {
        mocks.timeseriesStore.loadDatabase.mockReturnValue(new Promise(() => {}))
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="loading"]').text()).toBe('Loading Time-Series...')
    })

    test('shows a loader and loads nothing while the team is changing', async () => {
        mocks.accountStore.pendingTeamChange = true
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="loading"]').exists()).toBe(true)
        expect(mocks.timeseriesStore.loadDatabase).not.toHaveBeenCalled()
    })

    describe('when the team has no database', () => {
        test('offers an owner a button that opens the create dialog', async () => {
            const wrapper = await mountPage()
            await wrapper.find('[data-el="no-database"] [data-action="create-database"]').trigger('click')
            expect(mocks.showDialog).toHaveBeenCalledOnce()
        })

        test('tells a member an owner needs to set it up, with no button', async () => {
            mocks.contextStore.teamMembership = { role: 30 }
            const wrapper = await mountPage()
            const emptyState = wrapper.find('[data-el="no-database"]')
            expect(emptyState.text()).toContain('Once a team owner sets one up')
            expect(emptyState.find('[data-action="create-database"]').exists()).toBe(false)
            expect(wrapper.find('[data-el="create-dialog"]').exists()).toBe(false)
        })
    })

    test('shows progress while the database is provisioning', async () => {
        loadsDatabase({ id: 'db-1', state: 'provisioning' })
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="loading"]').text()).toBe('Setting up your database...')
        expect(wrapper.find('[data-el="no-database"]').exists()).toBe(false)
    })

    test('shows neither the empty state nor progress once the database is past provisioning', async () => {
        loadsDatabase({ id: 'db-1', state: 'ready' })
        const wrapper = await mountPage()
        expect(wrapper.find('[data-el="no-database"]').exists()).toBe(false)
        expect(wrapper.find('[data-el="loading"]').exists()).toBe(false)
    })
})
