import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import DatabaseForm from '../../../../frontend/src/components/DatabaseForm.vue'
import ForgeUIComponents from '../../../../frontend/src/ui-components/index.js'

function mountForm (props = {}) {
    return mount(DatabaseForm, {
        props,
        global: {
            plugins: [ForgeUIComponents],
            mocks: { $router: { back: vi.fn() } }
        }
    })
}

const submit = wrapper => wrapper.find('[data-action="submit"]')

describe('DatabaseForm', () => {
    test('requires a name when asked to', () => {
        const wrapper = mountForm({ nameRequired: true })
        expect(submit(wrapper).attributes('disabled')).toBeDefined()
        expect(wrapper.text()).toContain('Name is mandatory')
    })

    test('submits without a name when it is optional', async () => {
        const wrapper = mountForm()
        expect(submit(wrapper).attributes('disabled')).toBeUndefined()
        expect(wrapper.text()).not.toContain('Name is mandatory')
        await submit(wrapper).trigger('click')
        expect(wrapper.emitted('submit')).toEqual([[{ name: '' }]])
    })

    test('submits the typed name', async () => {
        const wrapper = mountForm()
        await wrapper.find('[data-input="name"] input').setValue('Factory data')
        await submit(wrapper).trigger('click')
        expect(wrapper.emitted('submit')).toEqual([[{ name: 'Factory data' }]])
    })

    test('shows the server error', () => {
        const wrapper = mountForm({ error: 'The team already has a time-series database' })
        expect(wrapper.find('[data-el="form-error"]').text()).toBe('The team already has a time-series database')
    })

    test('disables Submit while submitting', async () => {
        const wrapper = mountForm({ submitting: true })
        expect(submit(wrapper).attributes('disabled')).toBeDefined()
        await submit(wrapper).trigger('click')
        expect(wrapper.emitted('submit')).toBeUndefined()
    })
})
