import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import ChooseDatabase from '../../../../../../frontend/src/pages/team/TimeSeries/components/ChooseDatabase.vue'

const mocks = vi.hoisted(() => ({
    contextStore: { teamMembership: { role: 50 } },
    router: { replace: vi.fn() }
}))

vi.mock('@/stores/context.js', () => ({ useContextStore: () => mocks.contextStore }))
vi.mock('vue-router', () => ({ useRouter: () => mocks.router }))

function mountPage () {
    return mount(ChooseDatabase, {
        global: { stubs: { DatabaseChooser: { name: 'DatabaseChooser', props: ['options'], template: '<div data-el="chooser" />' } } }
    })
}

const options = wrapper => wrapper.findComponent({ name: 'DatabaseChooser' }).props('options')

describe('Time-Series ChooseDatabase', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.contextStore.teamMembership = { role: 50 }
    })

    test('offers a managed database that goes to the create form', () => {
        const [option] = options(mountPage())
        expect(option.title).toBe('Managed Time-Series')
        expect(option.to).toEqual({ name: 'team-timeseries-create' })
    })

    test('sends members back to the Time-Series page', () => {
        mocks.contextStore.teamMembership = { role: 30 }
        mountPage()
        expect(mocks.router.replace).toHaveBeenCalledWith({ name: 'team-timeseries' })
    })
})
