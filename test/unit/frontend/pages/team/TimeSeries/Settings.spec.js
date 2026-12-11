import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { Roles } from '../../../../../../forge/lib/roles.js'
import Settings from '../../../../../../frontend/src/pages/team/TimeSeries/Settings.vue'
import ConfirmDatabaseDeleteDialog from '../../../../../../frontend/src/pages/team/TimeSeries/dialogs/ConfirmDatabaseDeleteDialog.vue'
import { useContextStore } from '../../../../../../frontend/src/stores/context.js'
import { useDataFarmTimeseriesStore } from '../../../../../../frontend/src/stores/data-farm-timeseries.ts'
import ForgeUIComponents from '../../../../../../frontend/src/ui-components/index.js'

const mocks = vi.hoisted(() => ({ alerts: { emit: vi.fn() }, dialog: { show: vi.fn() }, router: { push: vi.fn() } }))
vi.mock('@/services/alerts.js', () => ({ default: mocks.alerts }))
vi.mock('@/services/dialog.js', () => ({ default: mocks.dialog }))
vi.mock('vue-router', () => ({ useRouter: () => mocks.router }))

function mountSettings ({ role = Roles.Owner, state = 'ready' } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useContextStore(pinia).teamMembership = { role }
    const store = useDataFarmTimeseriesStore(pinia)
    store.database = { id: 'db-1', name: 'Factory data', state, stateDetail: null }
    const page = mount(Settings, { global: { plugins: [pinia, ForgeUIComponents] } })
    return { page, store }
}

const nameInput = page => page.find('[data-form="database-name"] input')
const saveButton = page => page.find('[data-action="save-database-settings"]')

describe('Time-Series Settings', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows the database name read-only', () => {
        const { page } = mountSettings()
        expect(page.find('[data-el="timeseries-settings"]').text()).toContain('Database details')
        expect(page.find('[data-form="database-name"]').text()).toContain('Factory data')
        expect(nameInput(page).exists()).toBe(false)
    })

    describe('renaming', () => {
        async function startEditing (page) {
            await page.find('[data-action="edit-database-settings"]').trigger('click')
        }

        test('renames the database and leaves edit mode', async () => {
            const { page, store } = mountSettings()
            store.renameDatabase.mockResolvedValue()
            await startEditing(page)
            await nameInput(page).setValue('Line 2')
            await saveButton(page).trigger('click')
            await flushPromises()
            expect(store.renameDatabase).toHaveBeenCalledWith('Line 2')
            expect(mocks.alerts.emit).toHaveBeenCalledWith('Database Line 2 updated.', 'confirmation')
            expect(nameInput(page).exists()).toBe(false)
        })

        test('restores the name on Cancel', async () => {
            const { page, store } = mountSettings()
            await startEditing(page)
            await nameInput(page).setValue('Line 2')
            await page.find('[data-action="cancel-database-settings"]').trigger('click')
            await startEditing(page)
            expect(nameInput(page).element.value).toBe('Factory data')
            expect(store.renameDatabase).not.toHaveBeenCalled()
        })

        test.each([['', 'empty'], ['   ', 'blank'], ['Factory data', 'unchanged']])('disables Save when the name is %j (%s)', async (value) => {
            const { page } = mountSettings()
            await startEditing(page)
            await nameInput(page).setValue(value)
            expect(saveButton(page).attributes('disabled')).toBeDefined()
        })

        test('disables Save while saving', async () => {
            const { page, store } = mountSettings()
            store.renameDatabase.mockReturnValue(new Promise(() => {}))
            await startEditing(page)
            await nameInput(page).setValue('Line 2')
            await saveButton(page).trigger('click')
            expect(saveButton(page).attributes('disabled')).toBeDefined()
        })

        test('shows the server error on the name and stays editing', async () => {
            const { page, store } = mountSettings()
            store.renameDatabase.mockRejectedValue({ response: { data: { error: 'Name too long' } } })
            await startEditing(page)
            await nameInput(page).setValue('Line 2')
            await saveButton(page).trigger('click')
            await flushPromises()
            expect(page.find('[data-form="database-name"]').text()).toContain('Name too long')
            expect(nameInput(page).exists()).toBe(true)
        })
    })

    test('shows owners the delete section', () => {
        const { page } = mountSettings()
        const section = page.find('[data-el="timeseries-delete"]')
        expect(section.text()).toContain('Deleting the database removes it and all of its data. This cannot be undone.')
        expect(section.find('[data-action="delete-database"]').exists()).toBe(true)
    })

    describe('deleting', () => {
        async function confirmDelete (page) {
            await page.find('[data-action="delete-database"]').trigger('click')
            const [options, onConfirm] = mocks.dialog.show.mock.calls.at(-1)
            return { options, onConfirm }
        }

        test('asks for the name before deleting', async () => {
            const { page } = mountSettings()
            const { options } = await confirmDelete(page)
            expect(options).toMatchObject({ header: "Delete database: 'Factory data'", kind: 'danger', confirmLabel: 'Delete', disablePrimary: true, is: { payload: { name: 'Factory data' } } })
            expect(options.is.component).toBe(ConfirmDatabaseDeleteDialog)
        })

        test('deletes the database and goes to the Overview tab', async () => {
            const { page, store } = mountSettings()
            store.deleteDatabase.mockResolvedValue()
            const { onConfirm } = await confirmDelete(page)
            await onConfirm()
            expect(store.deleteDatabase).toHaveBeenCalledOnce()
            expect(mocks.router.push).toHaveBeenCalledWith({ name: 'team-timeseries-overview' })
        })

        test('warns and stays when deleting fails', async () => {
            const { page, store } = mountSettings()
            store.deleteDatabase.mockRejectedValue({ response: { data: { error: 'Nope' } } })
            const { onConfirm } = await confirmDelete(page)
            await onConfirm()
            expect(mocks.alerts.emit).toHaveBeenCalledWith('Nope', 'warning')
            expect(mocks.router.push).not.toHaveBeenCalled()
        })
    })

    test('gives members no Edit and no delete section', () => {
        const { page } = mountSettings({ role: Roles.Member })
        expect(page.find('[data-action="edit-database-settings"]').exists()).toBe(false)
        expect(page.find('[data-el="timeseries-delete"]').exists()).toBe(false)
    })

    test('hides Edit and delete while the database is being deleted', () => {
        const { page } = mountSettings({ state: 'deleting' })
        expect(page.find('[data-action="edit-database-settings"]').exists()).toBe(false)
        expect(page.find('[data-el="timeseries-delete"]').exists()).toBe(false)
    })
})
