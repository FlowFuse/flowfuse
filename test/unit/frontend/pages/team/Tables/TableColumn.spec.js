import { mount } from '@vue/test-utils'
import { describe, expect, test } from 'vitest'
import { reactive } from 'vue'

import TableColumn from '../../../../../../frontend/src/pages/team/Tables/Table/TableExplorer/drawers/components/TableColumn.vue'

function mountColumn (column) {
    const reactiveColumn = reactive({ name: 'id', type: 'bigint', nullable: false, default: '', hasDefault: false, primaryKey: false, ...column })
    const wrapper = mount(TableColumn, {
        props: { column: reactiveColumn },
        global: {
            stubs: { 'ff-text-input': true, 'ff-combobox': true, 'ff-listbox': true, 'ff-checkbox': true },
            directives: { 'ff-tooltip': {} }
        }
    })
    return { wrapper, column: reactiveColumn }
}

describe('TableColumn', () => {
    test('a column made the primary key stops allowing null and tells the form', async () => {
        const { wrapper, column } = mountColumn({ nullable: true })
        column.primaryKey = true
        await wrapper.vm.$nextTick()
        expect(column.nullable).toBe(false)
        expect(wrapper.vm.cantBeNull).toBe(true)
        expect(wrapper.emitted('primary-key')).toHaveLength(1)
    })

    test('a column that loses the primary key can allow null again', async () => {
        const { wrapper, column } = mountColumn({ primaryKey: true })
        column.primaryKey = false
        await wrapper.vm.$nextTick()
        expect(wrapper.vm.cantBeNull).toBe(false)
        expect(wrapper.emitted('primary-key')).toBeUndefined()
    })

    test('warns that a fixed default on the primary key only works for one row', async () => {
        const warning = wrapper => wrapper.find('[data-el="primary-key-default-warning"]').exists()

        expect(warning(mountColumn({ primaryKey: true, hasDefault: true, default: '5' }).wrapper)).toBe(true)
        expect(warning(mountColumn({ type: 'date', primaryKey: true, hasDefault: true, default: '2026-01-01' }).wrapper)).toBe(true)
        // a default that changes from one insert to the next
        expect(warning(mountColumn({ type: 'date', primaryKey: true, hasDefault: true, default: 'CURRENT_DATE' }).wrapper)).toBe(false)
        expect(warning(mountColumn({ type: 'timestamptz', primaryKey: true, hasDefault: true, default: 'NOW()' }).wrapper)).toBe(false)
        // no default, or not the key
        expect(warning(mountColumn({ primaryKey: true }).wrapper)).toBe(false)
        expect(warning(mountColumn({ hasDefault: true, default: '5' }).wrapper)).toBe(false)
    })
})
