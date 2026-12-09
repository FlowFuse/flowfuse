import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import Overview from '../../../../../../frontend/src/pages/team/TimeSeries/Overview.vue'
import { useDataFarmTimeseriesStore } from '../../../../../../frontend/src/stores/data-farm-timeseries.ts'

function mountOverview (database) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useDataFarmTimeseriesStore(pinia).database = { id: 'db-1', name: 'Factory data', stateDetail: null, ...database }
    return mount(Overview, {
        global: {
            plugins: [pinia],
            stubs: { 'ff-loading': { props: ['message'], template: '<div data-el="loading">{{ message }}</div>' } }
        }
    })
}

describe('Time-Series Overview', () => {
    test('shows the database name', () => {
        expect(mountOverview({ state: 'ready' }).find('[data-el="timeseries-overview"]').text()).toContain('Factory data')
    })

    test.each([
        [{ state: 'provisioning' }, 'Setting up your database...'],
        [{ state: 'provisioning', stateDetail: 'Resuming' }, 'Resuming your database...'],
        [{ state: 'deleting' }, 'Deleting your database...']
    ])('shows progress for a %o database', (database, message) => {
        expect(mountOverview(database).find('[data-el="loading"]').text()).toBe(message)
    })

    test('shows no progress once ready', () => {
        expect(mountOverview({ state: 'ready' }).find('[data-el="loading"]').exists()).toBe(false)
    })
})
