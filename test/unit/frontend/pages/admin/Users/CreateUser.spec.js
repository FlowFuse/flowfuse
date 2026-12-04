import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'

import usersApi from '../../../../../../frontend/src/api/users.js'
import AdminCreateUser from '../../../../../../frontend/src/pages/admin/Users/createUser.vue'
import Alerts from '../../../../../../frontend/src/services/alerts.js'

enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

async function submitUser (data) {
    const create = vi.spyOn(usersApi, 'create').mockRejectedValue({ response: { status: 400, data } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const push = vi.fn()
    const wrapper = shallowMount(AdminCreateUser, {
        global: {
            mocks: { $router: { push } },
            stubs: {
                'router-link': true,
                'ff-page': { template: '<div><slot /></div>' },
                'ff-page-header': true,
                'ff-button': { template: '<button type="button"><slot /></button>' }
            }
        }
    })
    await wrapper.setData({ input: { username: 'new-user', email: 'new-user@example.com', createDefaultTeam: true } })
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ username: 'new-user', createDefaultTeam: true }))
    expect(push).not.toHaveBeenCalled()
    return wrapper
}

test('shows a warning when creating a user would exceed the user license limit', async () => {
    const emit = vi.spyOn(Alerts, 'emit')
    const error = 'Error: license limit reached'

    await submitUser({ code: 'unexpected_error', error })

    expect(emit).toHaveBeenCalledExactlyOnceWith(error, 'warning')
})

test('shows a warning when creating the personal team would exceed the license limit', async () => {
    const emit = vi.spyOn(Alerts, 'emit')
    const error = 'Unable to create user team: license limit reached'

    await submitUser({ code: 'team_limit_reached', error })

    expect(emit).toHaveBeenCalledExactlyOnceWith(error, 'warning')
})

test('keeps username errors on the username field', async () => {
    const emit = vi.spyOn(Alerts, 'emit')

    const wrapper = await submitUser({ code: 'invalid_username', error: 'invalid username' })

    expect(wrapper.vm.errors.username).toBe('Username unavailable')
    expect(emit).not.toHaveBeenCalled()
})
