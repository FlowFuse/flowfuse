import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import DatabaseChooser from '../../../../frontend/src/components/DatabaseChooser.vue'

function mountChooser (props) {
    return mount(DatabaseChooser, {
        props,
        global: {
            mocks: { $router: { back: vi.fn() } },
            stubs: {
                'ff-loading': { template: '<div data-el="loading" />' },
                'ff-button': {
                    props: ['to', 'kind'],
                    emits: ['click'],
                    template: '<button :data-to="to ? JSON.stringify(to) : null" :data-kind="kind" @click="$emit(\'click\')"><slot /></button>'
                }
            }
        }
    })
}

const option = (extra = {}) => ({ title: 'Managed PostgreSQL', content: ['Production-ready PostgreSQL included in your plan'], ...extra })

describe('DatabaseChooser', () => {
    test('renders a tile per option with its title and lines', () => {
        const wrapper = mountChooser({ options: [option(), option({ title: 'Managed Time-Series', content: ['One', 'Two'] })] })
        const tiles = wrapper.findAll('[data-el="medium-tile"]')
        expect(tiles).toHaveLength(2)
        expect(tiles[0].text()).toContain('Managed PostgreSQL')
        expect(tiles[0].text()).toContain('Production-ready PostgreSQL included in your plan')
        expect(tiles[1].findAll('li')).toHaveLength(2)
    })

    test('calls the option handler on Select', async () => {
        const handler = vi.fn()
        const wrapper = mountChooser({ options: [option({ handler })] })
        await wrapper.find('[data-el="select"]').trigger('click')
        expect(handler).toHaveBeenCalledOnce()
    })

    test('links Select to the option route', () => {
        const wrapper = mountChooser({ options: [option({ to: { name: 'team-timeseries-create' } })] })
        expect(wrapper.find('[data-el="select"]').attributes('data-to')).toBe(JSON.stringify({ name: 'team-timeseries-create' }))
    })

    test('makes Select primary for a single option', () => {
        const wrapper = mountChooser({ options: [option({ handler: vi.fn() })] })
        expect(wrapper.find('[data-el="select"]').attributes('data-kind')).toBe('primary')
    })

    test('shows a loader instead of the tiles while loading', () => {
        const wrapper = mountChooser({ options: [option()], loading: true })
        expect(wrapper.find('[data-el="loading"]').exists()).toBe(true)
        expect(wrapper.find('[data-el="medium-tile"]').exists()).toBe(false)
    })
})
