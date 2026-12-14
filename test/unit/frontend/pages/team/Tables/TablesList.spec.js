import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import TablesList from '../../../../../../frontend/src/pages/team/Tables/Table/TableExplorer/components/TablesList.vue'
import ForgeUIComponents from '../../../../../../frontend/src/ui-components/index.js'

const mocks = vi.hoisted(() => ({
    tablesStore: { tables: {}, tableSelection: null, updateTableSelection: vi.fn(), getTableSchema: vi.fn(() => Promise.resolve()) },
    contextStore: { team: { id: 'team1' }, teamMembership: { role: 50 } },
    drawersStore: { rightDrawer: {}, openRightDrawer: vi.fn(), closeRightDrawer: vi.fn() }
}))

vi.mock('@/stores/product-tables.js', () => ({ useProductTablesStore: () => mocks.tablesStore }))
vi.mock('@/stores/context.js', () => ({ useContextStore: () => mocks.contextStore }))
vi.mock('@/stores/ux-drawers.js', () => ({ useUxDrawersStore: () => mocks.drawersStore }))

// in the order the store hands them over: by schema, then by name
const allTables = [
    { name: 'batches', dbSchema: 'public' },
    { name: 'shifts', dbSchema: 'public' },
    { name: 'batches', dbSchema: 'reporting' },
    { name: 'daily_totals', dbSchema: 'reporting' }
]

async function mountTablesList (tables = allTables) {
    const wrapper = mount(TablesList, {
        global: {
            plugins: [ForgeUIComponents],
            mocks: { $route: { params: { id: 'db1' } } }
        }
    })
    await wrapper.setData({ tables })
    return wrapper
}

// the chevron that opens or closes a table
function toggleOf (wrapper, schema) {
    return wrapper.find(`[data-schema="${schema}"] .tree-item > button`)
}

function groupsOf (wrapper) {
    return wrapper.findAll('.schema-group').map(group => ({
        schema: group.find('.schema-name').text(),
        tables: group.findAll('.item').map(item => item.text())
    }))
}

describe('TablesList', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.tablesStore.tableSelection = null
    })

    test('lists the tables under the schema they belong to', async () => {
        const wrapper = await mountTablesList()

        expect(groupsOf(wrapper)).toEqual([
            { schema: 'public', tables: ['batches', 'shifts'] },
            { schema: 'reporting', tables: ['batches', 'daily_totals'] }
        ])
    })

    test('selects a table together with its schema, without opening it', async () => {
        const wrapper = await mountTablesList()

        await wrapper.find('[data-schema="reporting"] .item').trigger('click')

        expect(mocks.tablesStore.updateTableSelection).toHaveBeenCalledWith({ name: 'batches', dbSchema: 'reporting' })
        expect(wrapper.find('[data-schema="reporting"] .item-content').exists()).toBe(false)
    })

    test('opens a table from its chevron and reads its columns', async () => {
        const wrapper = await mountTablesList()

        await toggleOf(wrapper, 'reporting').trigger('click')

        expect(mocks.tablesStore.getTableSchema).toHaveBeenCalledWith({ databaseId: 'db1', tableName: 'batches', teamId: 'team1', schemaName: 'reporting' })
        expect(wrapper.find('[data-schema="reporting"] .item-content').text()).toContain('Loading columns')
    })

    test('says when the columns could not be read, and reads them again when the table is opened again', async () => {
        mocks.tablesStore.getTableSchema.mockReturnValueOnce(Promise.reject(new Error('nope')))
        const wrapper = await mountTablesList()

        await toggleOf(wrapper, 'reporting').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-schema="reporting"] .item-content').text()).toContain('could not be loaded')

        await toggleOf(wrapper, 'reporting').trigger('click')
        await toggleOf(wrapper, 'reporting').trigger('click')
        expect(mocks.tablesStore.getTableSchema).toHaveBeenCalledTimes(2)
        expect(wrapper.find('[data-schema="reporting"] .item-content').text()).toContain('Loading columns')
    })

    test('does not read the columns of an open table that failed again when another table is selected', async () => {
        mocks.tablesStore.getTableSchema.mockReturnValueOnce(Promise.reject(new Error('nope')))
        const wrapper = await mountTablesList()
        await toggleOf(wrapper, 'reporting').trigger('click')
        await flushPromises()

        mocks.tablesStore.tableSelection = { name: 'shifts', dbSchema: 'public' }
        await wrapper.setData({ tables: allTables.map(table => ({ ...table })) })

        expect(mocks.tablesStore.getTableSchema).toHaveBeenCalledTimes(1)
        expect(wrapper.find('[data-schema="reporting"] .item-content').text()).toContain('could not be loaded')
    })

    test('reads the columns of an open table again when the tables are read again', async () => {
        const wrapper = await mountTablesList()
        await toggleOf(wrapper, 'reporting').trigger('click')

        await wrapper.setData({ tables: allTables.map(table => ({ ...table })) })

        expect(mocks.tablesStore.getTableSchema).toHaveBeenCalledTimes(2)
    })

    test('keeps a table open while searching', async () => {
        const wrapper = await mountTablesList()
        await toggleOf(wrapper, 'reporting').trigger('click')

        await wrapper.find('[data-form="search"] input').setValue('bat')
        expect(wrapper.find('[data-schema="reporting"] .item-content').exists()).toBe(true)

        await wrapper.find('[data-form="search"] input').setValue('')
        expect(wrapper.find('[data-schema="reporting"] .item-content').exists()).toBe(true)
        expect(wrapper.find('[data-schema="public"] .item-content').exists()).toBe(false)
    })

    test('lists the columns of an open table with their friendly type, without reading them again', async () => {
        const tables = allTables.map(table => ({ ...table }))
        tables[0].schema = [
            { name: 'id', type: 'int4', nullable: false, default: "nextval('batches_id_seq'::regclass)" },
            { name: 'label', type: 'text', nullable: true, default: null, generated: true }
        ]
        const wrapper = await mountTablesList(tables)

        await toggleOf(wrapper, 'public').trigger('click')

        expect(mocks.tablesStore.getTableSchema).not.toHaveBeenCalled()
        const columns = wrapper.findAll('[data-schema="public"] [data-column]')
        expect(columns.map(column => column.attributes('data-column'))).toEqual(['id', 'label'])
        expect(columns[0].text()).toContain('(Whole Number)')

        await columns[1].find('button').trigger('click')
        expect(columns[1].text()).toMatch(/Generated\s*yes/)
    })

    test('marks only the selected table as active when two schemas share a table name', async () => {
        mocks.tablesStore.tableSelection = { name: 'batches', dbSchema: 'reporting' }
        const wrapper = await mountTablesList()

        expect(wrapper.findAll('.item.active')).toHaveLength(1)
        expect(wrapper.find('[data-schema="reporting"] .item.active').text()).toBe('batches')
    })

    test('hides and shows the tables of a schema when its name is clicked', async () => {
        const wrapper = await mountTablesList()
        const group = wrapper.find('[data-schema="public"]')

        await group.find('button').trigger('click')
        expect(group.findAll('.item')).toHaveLength(0)
        expect(wrapper.findAll('[data-schema="reporting"] .item')).toHaveLength(2)

        await group.find('button').trigger('click')
        expect(group.findAll('.item')).toHaveLength(2)
    })

    test('searching leaves out the schemas with no matching table', async () => {
        const wrapper = await mountTablesList()

        await wrapper.find('[data-form="search"] input').setValue('daily')

        expect(groupsOf(wrapper)).toEqual([{ schema: 'reporting', tables: ['daily_totals'] }])
    })

    test('searching shows the matches of a schema that was closed, and ending the search opens every schema', async () => {
        const wrapper = await mountTablesList()
        await wrapper.find('[data-schema="reporting"] button').trigger('click')
        expect(wrapper.findAll('[data-schema="reporting"] .item')).toHaveLength(0)

        await wrapper.find('[data-form="search"] input').setValue('daily')
        expect(groupsOf(wrapper)).toEqual([{ schema: 'reporting', tables: ['daily_totals'] }])

        await wrapper.find('[data-form="search"] input').setValue('')
        expect(groupsOf(wrapper).map(group => group.tables.length)).toEqual([2, 2])
    })

    test('keeps a schema closed while the search is only being typed further', async () => {
        const wrapper = await mountTablesList()
        await wrapper.find('[data-form="search"] input').setValue('b')
        await wrapper.find('[data-schema="public"] button').trigger('click')

        await wrapper.find('[data-form="search"] input').setValue('ba')

        expect(wrapper.findAll('[data-schema="public"] .item')).toHaveLength(0)
        expect(wrapper.findAll('[data-schema="reporting"] .item')).toHaveLength(1)
    })

    describe('with a single schema', () => {
        const onlyPublic = allTables.filter(table => table.dbSchema === 'public')

        test('lists the tables without a heading over them', async () => {
            const wrapper = await mountTablesList(onlyPublic)

            expect(wrapper.find('.schema-group').classes()).toContain('schema-group--only')
            expect(wrapper.findAll('.item').map(item => item.text())).toEqual(['batches', 'shifts'])
        })

        test('keeps the headings when a search leaves only one of several schemas', async () => {
            const wrapper = await mountTablesList()

            await wrapper.find('[data-form="search"] input').setValue('daily')

            expect(wrapper.find('.schema-group').classes()).not.toContain('schema-group--only')
        })

        test('opens a closed schema when it becomes the only one', async () => {
            const wrapper = await mountTablesList()
            await wrapper.find('[data-schema="public"] button').trigger('click')

            await wrapper.setData({ tables: onlyPublic })

            expect(wrapper.findAll('.item')).toHaveLength(2)
        })
    })

    describe('for a team owner', () => {
        beforeEach(() => {
            mocks.contextStore.teamMembership = { role: 50 }
        })

        test('offers to create a table, from the button and from the empty list', async () => {
            const wrapper = await mountTablesList([])

            expect(wrapper.find('.empty-state .cta').exists()).toBe(true)
            await wrapper.find('[data-action="create-table"]').trigger('click')
            expect(mocks.drawersStore.openRightDrawer).toHaveBeenCalledTimes(1)
        })
    })

    describe('for a team member', () => {
        beforeEach(() => {
            mocks.contextStore.teamMembership = { role: 30 }
        })

        test('does not offer to create a table', async () => {
            const wrapper = await mountTablesList([])

            expect(wrapper.find('[data-action="create-table"]').exists()).toBe(false)
            expect(wrapper.find('.empty-state .cta').exists()).toBe(false)
        })

        test('still explains how tables get created from Node-RED', async () => {
            expect((await mountTablesList([])).find('.empty-state').text()).toContain('@flowfuse/nr-tables-nodes')
        })
    })
})
