import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import ConfirmSchemaDeleteDialog from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/dialogs/ConfirmSchemaDeleteDialog.vue'
import { useUxDialogStore } from '../../../../../../../../frontend/src/stores/ux-dialog.js'

function mountDialog () {
    const pinia = createTestingPinia({ createSpy: vi.fn, stubActions: false })
    const dialog = mount(ConfirmSchemaDeleteDialog, {
        props: { name: 'Temperature' },
        global: {
            plugins: [pinia],
            stubs: { FormRow: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">' } }
        }
    })
    return { dialog, store: useUxDialogStore(pinia) }
}

describe('Confirm schema delete dialog', () => {
    test('shows the name to type', () => {
        const { dialog } = mountDialog()
        expect(dialog.find('[data-el="schema-name"]').text()).toBe('Temperature')
    })

    test('enables Delete only once the name is typed exactly', async () => {
        const { dialog, store } = mountDialog()
        expect(store.dialog.disablePrimary).toBe(true)
        await dialog.find('input').setValue('temperature')
        expect(store.dialog.disablePrimary).toBe(true)
        await dialog.find('input').setValue('Temperature')
        expect(store.dialog.disablePrimary).toBe(false)
    })
})
