import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import CreateDatabaseDialog from '../../../../../../../frontend/src/pages/team/TimeSeries/dialogs/CreateDatabaseDialog.vue'
import ForgeUIComponents from '../../../../../../../frontend/src/ui-components/index.js'

const mocks = vi.hoisted(() => ({
    timeseriesStore: { createDatabase: vi.fn() }
}))

vi.mock('@/stores/data-farm-timeseries', () => ({ useDataFarmTimeseriesStore: () => mocks.timeseriesStore }))

async function openDialog () {
    const wrapper = mount(CreateDatabaseDialog, {
        global: { plugins: [ForgeUIComponents], stubs: { teleport: true } }
    })
    wrapper.vm.show()
    await wrapper.vm.$nextTick()
    return wrapper
}

const isOpen = wrapper => wrapper.find('.ff-dialog-container--open').exists()
const confirmButton = wrapper => wrapper.find('[data-action="dialog-confirm"]')

async function create (wrapper, name) {
    if (name) await wrapper.find('[data-form="database-name"] input').setValue(name)
    await confirmButton(wrapper).trigger('click')
    await flushPromises()
}

describe('Time-Series CreateDatabaseDialog', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.timeseriesStore.createDatabase.mockResolvedValue()
    })

    test('creates the database with the typed name and closes', async () => {
        const wrapper = await openDialog()
        await create(wrapper, 'Factory data')
        expect(mocks.timeseriesStore.createDatabase).toHaveBeenCalledWith('Factory data')
        expect(isOpen(wrapper)).toBe(false)
    })

    test('leaves the name to the server when none is typed', async () => {
        await create(await openDialog())
        expect(mocks.timeseriesStore.createDatabase).toHaveBeenCalledWith(undefined)
    })

    test('shows the server error and stays open', async () => {
        mocks.timeseriesStore.createDatabase.mockRejectedValue({ response: { data: { error: 'The team already has a time-series database' } } })
        const wrapper = await openDialog()
        await create(wrapper)
        expect(wrapper.text()).toContain('The team already has a time-series database')
        expect(isOpen(wrapper)).toBe(true)
        expect(confirmButton(wrapper).attributes('disabled')).toBeUndefined()
    })

    test('disables Create while the request is in flight', async () => {
        mocks.timeseriesStore.createDatabase.mockReturnValue(new Promise(() => {}))
        const wrapper = await openDialog()
        await create(wrapper)
        expect(confirmButton(wrapper).attributes('disabled')).toBeDefined()
    })

    test('clears the previous name and error when reopened', async () => {
        mocks.timeseriesStore.createDatabase.mockRejectedValue({ response: { data: { error: 'Nope' } } })
        const wrapper = await openDialog()
        await create(wrapper, 'Factory data')
        wrapper.vm.show()
        await wrapper.vm.$nextTick()
        expect(wrapper.text()).not.toContain('Nope')
        expect(wrapper.find('[data-form="database-name"] input').element.value).toBe('')
    })
})
