import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { Roles } from '../../../../../../../forge/lib/roles.js'
import SchemaSettings from '../../../../../../../frontend/src/pages/team/Schemas/Schema/Settings.vue'
import Alerts from '../../../../../../../frontend/src/services/alerts.js'
import Dialog from '../../../../../../../frontend/src/services/dialog.js'
import { useContextStore } from '../../../../../../../frontend/src/stores/context.js'
import { useDataFarmSchemasStore } from '../../../../../../../frontend/src/stores/data-farm-schemas.ts'

const router = vi.hoisted(() => ({ push: vi.fn() }))

vi.mock('vue-router', () => ({ useRouter: () => router }))

vi.mock('../../../../../../../frontend/src/services/alerts.js', () => ({
    default: { emit: vi.fn() }
}))

vi.mock('../../../../../../../frontend/src/services/dialog.js', () => ({
    default: { show: vi.fn() }
}))

const SCHEMA = { id: 'abc', name: 'Temperature', description: 'Room temperature', group: { id: 'g1', name: 'Energy' } }
const apiError = (error, code) => Object.assign(new Error(error), { response: { data: { error, code } } })

const FormRowStub = {
    props: ['modelValue', 'type', 'error', 'options', 'valueEmptyText'],
    emits: ['update:modelValue'],
    template: `<div>
        <span v-if="type === 'uneditable'" data-test="value">{{ modelValue || valueEmptyText }}</span>
        <slot v-else-if="$slots.input" name="input" />
        <input v-else :value="modelValue" @input="$emit('update:modelValue', $event.target.value)">
        <span v-if="error" data-test="error">{{ error }}</span>
    </div>`
}

async function mountSettings (role, { groups = [{ id: 'g1', name: 'Energy' }, { id: 'g2', name: 'Water' }] } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    const context = useContextStore(pinia)
    context.team = { slug: 'team' }
    context.teamMembership = { role }
    const schemas = useDataFarmSchemasStore(pinia)
    schemas.activeSchema = SCHEMA
    schemas.fetchGroups.mockResolvedValue(groups)
    const settings = mount(SchemaSettings, {
        global: {
            plugins: [pinia],
            stubs: {
                FormRow: FormRowStub,
                FormHeading: { template: '<h1><slot /></h1>' },
                'ff-button': { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
                'ff-combobox': { name: 'ff-combobox', props: ['modelValue', 'options'], template: '<div data-el="group-picker" />' }
            }
        }
    })
    await flushPromises()
    return { settings, schemas }
}

const row = (settings, name) => settings.find(`[data-form="schema-${name}"]`)
const values = (settings) => settings.findAll('[data-test="value"]').map(value => value.text())
const button = (settings, action) => settings.find(`[data-action="${action}-schema-settings"]`)
async function edit (settings) {
    await button(settings, 'edit').trigger('click')
    await flushPromises()
}

describe('Schema settings tab', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows the details read-only until Edit is clicked', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        expect(values(settings)).toEqual(['Temperature', 'Room temperature', 'Energy'])
        expect(button(settings, 'save').exists()).toBe(false)
        expect(schemas.fetchGroups).not.toHaveBeenCalled()
    })

    test('Edit fills the form with the schema\'s details and the team\'s groups', async () => {
        const { settings } = await mountSettings(Roles.Member)
        await edit(settings)
        expect(row(settings, 'name').find('input').element.value).toBe('Temperature')
        expect(row(settings, 'description').find('textarea').element.value).toBe('Room temperature')
        // a picker that can be searched, as a team can have many groups
        const group = row(settings, 'group').findComponent({ name: 'ff-combobox' })
        expect(group.props('modelValue')).toBe('g1')
        expect(group.props('options').map(option => option.label)).toEqual(['No group', 'Energy', 'Water'])
    })

    test('enables Save only once something has changed', async () => {
        const { settings } = await mountSettings(Roles.Member)
        await edit(settings)
        expect(button(settings, 'save').attributes('disabled')).toBeDefined()
        await row(settings, 'name').find('input').setValue('Temp')
        expect(button(settings, 'save').attributes('disabled')).toBeUndefined()
        await row(settings, 'name').find('input').setValue('  ')
        expect(button(settings, 'save').attributes('disabled')).toBeDefined()
    })

    test('Cancel drops the changes and goes back to read-only', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        await edit(settings)
        await row(settings, 'name').find('input').setValue('Temp')
        await button(settings, 'cancel').trigger('click')
        expect(values(settings)).toEqual(['Temperature', 'Room temperature', 'Energy'])
        expect(schemas.updateSchema).not.toHaveBeenCalled()
    })

    test('saves the changes and goes back to read-only', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        schemas.updateSchema.mockResolvedValue({ name: 'Temp' })
        await edit(settings)
        await row(settings, 'name').find('input').setValue('Temp ')
        await row(settings, 'description').find('textarea').setValue('')
        await button(settings, 'save').trigger('click')
        await flushPromises()
        expect(schemas.updateSchema).toHaveBeenCalledWith(SCHEMA, { name: 'Temp', description: '', groupId: 'g1' })
        expect(Alerts.emit).toHaveBeenCalledWith('Schema Temp updated.', 'confirmation')
        expect(button(settings, 'edit').exists()).toBe(true)
    })

    test('shows a name error under the name and stays editing, and clears it once the name changes', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        schemas.updateSchema.mockRejectedValue(apiError('A schema with this name already exists', 'name_conflict'))
        await edit(settings)
        await row(settings, 'name').find('input').setValue('Pressure')
        await button(settings, 'save').trigger('click')
        await flushPromises()
        expect(row(settings, 'name').find('[data-test="error"]').text()).toBe('A schema with this name already exists')
        expect(Alerts.emit).not.toHaveBeenCalled()
        await row(settings, 'name').find('input').setValue('Pressure 2')
        expect(row(settings, 'name').find('[data-test="error"]').exists()).toBe(false)
    })

    test('shows any other error as a toast', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        schemas.updateSchema.mockRejectedValue(apiError('Group not found', 'not_found'))
        await edit(settings)
        await row(settings, 'name').find('input').setValue('Temp')
        await button(settings, 'save').trigger('click')
        await flushPromises()
        expect(Alerts.emit).toHaveBeenCalledWith('Group not found', 'warning')
        expect(row(settings, 'name').find('[data-test="error"]').exists()).toBe(false)
    })

    test('stays read-only and says so when the groups can\'t be loaded', async () => {
        const { settings, schemas } = await mountSettings(Roles.Member)
        schemas.fetchGroups.mockRejectedValue(apiError('Not Found'))
        await edit(settings)
        expect(Alerts.emit).toHaveBeenCalledWith('Not Found', 'warning')
        expect(button(settings, 'save').exists()).toBe(false)
    })

    test('offers a Viewer no Edit', async () => {
        const { settings } = await mountSettings(Roles.Viewer)
        expect(values(settings)).toEqual(['Temperature', 'Room temperature', 'Energy'])
        expect(button(settings, 'edit').exists()).toBe(false)
    })

    describe('deleting the schema', () => {
        async function confirmDelete (settings) {
            await settings.find('[data-action="delete-schema"]').trigger('click')
            const [options, onConfirm] = Dialog.show.mock.calls.at(-1)
            return { options, onConfirm }
        }

        test('asks for the schema\'s name before deleting it', async () => {
            const { settings } = await mountSettings(Roles.Member)
            const { options } = await confirmDelete(settings)
            expect(options).toMatchObject({ header: 'Delete schema: \'Temperature\'', kind: 'danger', confirmLabel: 'Delete', disablePrimary: true })
            expect(options.is.payload).toEqual({ name: 'Temperature' })
        })

        test('deletes the schema and goes back to the list', async () => {
            const { settings, schemas } = await mountSettings(Roles.Member)
            schemas.deleteSchema.mockResolvedValue()
            const { onConfirm } = await confirmDelete(settings)
            await onConfirm()
            expect(schemas.deleteSchema).toHaveBeenCalledWith('abc')
            expect(Alerts.emit).toHaveBeenCalledWith('Schema Temperature deleted.', 'confirmation')
            expect(router.push).toHaveBeenCalledWith({ name: 'team-schemas', params: { team_slug: 'team' } })
        })

        test('says why, and stays, when the schema can\'t be deleted', async () => {
            const { settings, schemas } = await mountSettings(Roles.Member)
            schemas.deleteSchema.mockRejectedValue(apiError('The schema is in use', 'invalid_request'))
            const { onConfirm } = await confirmDelete(settings)
            await onConfirm()
            expect(Alerts.emit).toHaveBeenCalledWith('The schema is in use', 'warning')
            expect(router.push).not.toHaveBeenCalled()
        })

        test('goes back to the list when someone else deleted the schema first', async () => {
            const { settings, schemas } = await mountSettings(Roles.Member)
            schemas.deleteSchema.mockRejectedValue(apiError('Not Found', 'not_found'))
            const { onConfirm } = await confirmDelete(settings)
            await onConfirm()
            expect(Alerts.emit).toHaveBeenCalledWith('Schema Temperature was already deleted.', 'warning')
            // dropping the schema drops its unsaved draft edits too, so leaving doesn't ask about them
            expect(schemas.reset).toHaveBeenCalled()
            expect(router.push).toHaveBeenCalledWith({ name: 'team-schemas', params: { team_slug: 'team' } })
        })

        test('is not offered to a Viewer', async () => {
            const { settings } = await mountSettings(Roles.Viewer)
            expect(settings.find('[data-el="schema-delete"]').exists()).toBe(false)
        })
    })
})
