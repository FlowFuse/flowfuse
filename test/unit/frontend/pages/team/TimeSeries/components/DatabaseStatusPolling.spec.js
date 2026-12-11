import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import DatabaseStatusPolling from '../../../../../../../frontend/src/pages/team/TimeSeries/components/DatabaseStatusPolling.vue'
import { useDataFarmTimeseriesStore } from '../../../../../../../frontend/src/stores/data-farm-timeseries.ts'

function mountPolling (state) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    const store = useDataFarmTimeseriesStore(pinia)
    store.database = { id: 'db-1', state }
    store.loadDatabase.mockResolvedValue()
    const polling = mount(DatabaseStatusPolling, { global: { plugins: [pinia] } })
    return { polling, store }
}

async function tick () {
    vi.advanceTimersByTime(10000)
    await flushPromises()
}

describe('Time-Series DatabaseStatusPolling', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    test.each(['provisioning', 'deleting'])('reloads the database while it is %s', async (state) => {
        const { store } = mountPolling(state)
        await tick()
        await tick()
        expect(store.loadDatabase).toHaveBeenCalledTimes(2)
    })

    test.each(['ready', 'suspended', 'error'])('does not reload a %s database', async (state) => {
        const { store } = mountPolling(state)
        await tick()
        expect(store.loadDatabase).not.toHaveBeenCalled()
    })

    test('stops once the database settles', async () => {
        const { store } = mountPolling('provisioning')
        store.loadDatabase.mockImplementation(async () => {
            store.database = { id: 'db-1', state: 'ready' }
        })
        await tick()
        await tick()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('stops once the database is gone', async () => {
        const { store } = mountPolling('deleting')
        store.loadDatabase.mockImplementation(async () => {
            store.database = null
        })
        await tick()
        await tick()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('starts polling when a resume moves the database back to provisioning', async () => {
        const { store } = mountPolling('suspended')
        store.database = { id: 'db-1', state: 'provisioning', stateDetail: 'Resuming' }
        await flushPromises()
        await tick()
        expect(store.loadDatabase).toHaveBeenCalledOnce()
    })

    test('keeps polling after a failed reload', async () => {
        const { store } = mountPolling('provisioning')
        store.loadDatabase.mockRejectedValueOnce(new Error('offline'))
        await tick()
        await tick()
        expect(store.loadDatabase).toHaveBeenCalledTimes(2)
    })

    test('stops when removed', async () => {
        const { polling, store } = mountPolling('provisioning')
        polling.unmount()
        await tick()
        expect(store.loadDatabase).not.toHaveBeenCalled()
    })
})
