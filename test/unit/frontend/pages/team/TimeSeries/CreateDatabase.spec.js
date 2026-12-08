import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import CreateDatabase from '../../../../../../frontend/src/pages/team/TimeSeries/components/CreateDatabase.vue'

const mocks = vi.hoisted(() => ({
    timeseriesStore: { createDatabase: vi.fn() },
    contextStore: { teamMembership: { role: 50 } },
    router: { push: vi.fn(), replace: vi.fn() }
}))

vi.mock('@/stores/data-farm-timeseries', () => ({ useDataFarmTimeseriesStore: () => mocks.timeseriesStore }))
vi.mock('@/stores/context.js', () => ({ useContextStore: () => mocks.contextStore }))
vi.mock('vue-router', () => ({ useRouter: () => mocks.router }))

function mountPage () {
    return mount(CreateDatabase, {
        global: { stubs: { DatabaseForm: { name: 'DatabaseForm', props: ['nameRequired', 'error', 'submitting'], emits: ['submit'], template: '<div />' } } }
    })
}

const form = wrapper => wrapper.findComponent({ name: 'DatabaseForm' })

async function submit (wrapper, name) {
    form(wrapper).vm.$emit('submit', { name })
    await flushPromises()
}

describe('Time-Series CreateDatabase', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.contextStore.teamMembership = { role: 50 }
        mocks.timeseriesStore.createDatabase.mockResolvedValue()
    })

    test('creates the database with the typed name and goes back to the Time-Series page', async () => {
        const wrapper = mountPage()
        expect(form(wrapper).props('nameRequired')).toBeFalsy()
        await submit(wrapper, 'Factory data')
        expect(mocks.timeseriesStore.createDatabase).toHaveBeenCalledWith('Factory data')
        expect(mocks.router.push).toHaveBeenCalledWith({ name: 'team-timeseries' })
    })

    test('leaves the name to the server when none is typed', async () => {
        await submit(mountPage(), '')
        expect(mocks.timeseriesStore.createDatabase).toHaveBeenCalledWith(undefined)
    })

    test('shows the server error on the form and stays on the page', async () => {
        mocks.timeseriesStore.createDatabase.mockRejectedValue({ response: { data: { error: 'The team already has a time-series database' } } })
        const wrapper = mountPage()
        await submit(wrapper, '')
        expect(form(wrapper).props('error')).toBe('The team already has a time-series database')
        expect(form(wrapper).props('submitting')).toBe(false)
        expect(mocks.router.push).not.toHaveBeenCalled()
    })

    test('marks the form as submitting while the request is in flight', async () => {
        mocks.timeseriesStore.createDatabase.mockReturnValue(new Promise(() => {}))
        const wrapper = mountPage()
        form(wrapper).vm.$emit('submit', { name: '' })
        await wrapper.vm.$nextTick()
        expect(form(wrapper).props('submitting')).toBe(true)
    })

    test('sends members back to the Time-Series page', () => {
        mocks.contextStore.teamMembership = { role: 30 }
        mountPage()
        expect(mocks.router.replace).toHaveBeenCalledWith({ name: 'team-timeseries' })
    })
})
