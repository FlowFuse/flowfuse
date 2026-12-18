import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import ConfirmDatabaseDeleteDialog from '../../../../../../../frontend/src/pages/team/TimeSeries/dialogs/ConfirmDatabaseDeleteDialog.vue'
import { useUxDialogStore } from '../../../../../../../frontend/src/stores/ux-dialog.js'

function mountDialog () {
    const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
    const dialog = mount(ConfirmDatabaseDeleteDialog, {
        props: { name: 'Factory data' },
        global: {
            plugins: [pinia],
            stubs: { FormRow: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">' } }
        }
    })
    return { dialog, store: useUxDialogStore(pinia) }
}

describe('Confirm time-series database delete dialog', () => {
    test('warns that the data is gone for good and shows the name to type', () => {
        const { dialog } = mountDialog()
        expect(dialog.text()).toContain('Are you sure you want to delete this database and all of its data? Once deleted, there is no going back.')
        expect(dialog.find('[data-el="database-name"]').text()).toBe('Factory data')
        expect(dialog.text()).toContain('Please type in the database name to confirm.')
    })

    test('enables Delete only once the name is typed exactly', async () => {
        const { dialog, store } = mountDialog()
        expect(store.dialog.disablePrimary).toBe(true)
        await dialog.find('input').setValue('factory data')
        expect(store.dialog.disablePrimary).toBe(true)
        await dialog.find('input').setValue('Factory data')
        expect(store.dialog.disablePrimary).toBe(false)
    })
})
