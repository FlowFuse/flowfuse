import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { Roles } from '../../../../../../../forge/lib/roles.js'
import TeamSchema from '../../../../../../../frontend/src/pages/team/Schemas/Schema/index.vue'
import Alerts from '../../../../../../../frontend/src/services/alerts.js'
import Dialog from '../../../../../../../frontend/src/services/dialog.js'
import { useAccountSettingsStore } from '../../../../../../../frontend/src/stores/account-settings.js'
import { useContextStore } from '../../../../../../../frontend/src/stores/context.js'
import { useDataFarmSchemasStore } from '../../../../../../../frontend/src/stores/data-farm-schemas.ts'
import { useUxDialogStore } from '../../../../../../../frontend/src/stores/ux-dialog.js'

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
const edit = vi.hoisted(() => ({ text: '', notes: '' }))
const routeGuard = vi.hoisted(() => ({ leave: null, update: null }))
const route = vi.hoisted(() => ({ params: {} }))

const EditorStub = {
    props: ['schemaText', 'notes', 'editorProblems', 'markers', 'draft', 'latestPublished', 'readOnly'],
    emits: ['update:schemaText', 'update:notes', 'update:editorProblems'],
    template: '<div><button data-test="set-text" @click="$emit(\'update:schemaText\', edit.text)" /><button data-test="set-notes" @click="$emit(\'update:notes\', edit.notes)" /><span data-test="markers">{{ markers.length }}</span></div>',
    data: () => ({ edit })
}

vi.mock('vue-router', () => ({
    useRoute: () => route,
    useRouter: () => router,
    onBeforeRouteLeave: (guard) => { routeGuard.leave = guard },
    onBeforeRouteUpdate: (guard) => { routeGuard.update = guard }
}))

vi.mock('../../../../../../../frontend/src/services/dialog.js', () => ({
    default: { show: vi.fn(), showAsync: vi.fn(), close: vi.fn() }
}))

vi.mock('../../../../../../../frontend/src/services/alerts.js', () => ({
    default: { emit: vi.fn() }
}))

const DRAFT = { status: 'draft', schema: { type: 'object' }, notes: '', problems: [] }
const PUBLISHED = { version: '1.2.0', status: 'published', schema: { type: 'object' }, notes: '', publishedAt: '2026-11-01T00:00:00Z', publishedBy: null }
const apiError = (error, code) => Object.assign(new Error(error), { response: { data: { error, code } } })

function mountPage (role, { draft = null, latestPublished = null, loadError = null, hydrated = false } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useAccountSettingsStore(pinia).featuresCheck = { isJsonSchemasFeatureEnabled: true }
    const context = useContextStore(pinia)
    context.team = { slug: 'team' }
    context.teamMembership = { role }
    const schemas = useDataFarmSchemasStore(pinia)
    schemas.activeSchema = { id: 'abc', name: 'Temperature', group: null }
    schemas.activeDraft = draft
    schemas.activeLatestPublished = latestPublished
    schemas.schemaHydrated = hydrated
    if (loadError) schemas.loadActiveSchema.mockRejectedValue(loadError)
    const page = mount(TeamSchema, {
        global: {
            plugins: [pinia],
            stubs: {
                'ff-page': { template: '<div><slot name="header" /><slot /></div>' },
                'ff-page-header': { template: '<div><slot name="status" /><slot name="context" /><slot name="tools" /></div>' },
                'ff-button': { props: ['disabled', 'to'], template: '<button :disabled="disabled" :data-to="to && JSON.stringify(to)"><slot /></button>' },
                'router-view': { setup: (_, { slots }) => () => slots.default({ Component: EditorStub }) },
                StatusBadge: { props: ['text'], template: '<span data-el="schema-status">{{ text }}</span>' }
            }
        }
    })
    return { page, schemas, dialogStore: useUxDialogStore(pinia) }
}

const setText = async (page, text) => {
    edit.text = text
    await page.find('[data-test="set-text"]').trigger('click')
}

// opens the publish dialog, types a version and returns what the confirm button runs
async function openPublishDialog (page, form = { version: '1.3.0', notes: '' }) {
    await page.find('[data-action="publish"]').trigger('click')
    const [options, onConfirm, onCancel] = Dialog.show.mock.calls.at(-1)
    options.is.on.change(form)
    return { options, onConfirm, onCancel }
}

// opens the publish dialog and confirms it
async function publishFrom (page, form) {
    const { onConfirm } = await openPublishDialog(page, form)
    await onConfirm()
}

describe('Team Schema page', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        route.params = { team_slug: 'team', schemaId: 'abc' }
        route.name = 'team-schema-draft'
        route.redirectedFrom = undefined
    })

    test('shows the draft badge and draft actions to a Member', () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        expect(page.find('[data-el="schema-status"]').text()).toBe('Draft')
        expect(page.find('[data-action="discard-draft"]').exists()).toBe(true)
        expect(page.find('[data-action="save-draft"]').exists()).toBe(true)
        expect(page.find('[data-action="publish"]').exists()).toBe(true)
    })

    test('hides draft actions from a Viewer', () => {
        const { page } = mountPage(Roles.Viewer, { draft: DRAFT })
        expect(page.find('[data-action="discard-draft"]').exists()).toBe(false)
        expect(page.find('[data-action="save-draft"]').exists()).toBe(false)
        expect(page.find('[data-action="publish"]').exists()).toBe(false)
        expect(page.find('[data-action="create-draft"]').exists()).toBe(false)
    })

    test('offers a draft from the latest published version on the Published tab', () => {
        route.name = 'team-schema-published'
        const { page } = mountPage(Roles.Member, { latestPublished: PUBLISHED })
        expect(page.find('[data-el="schema-status"]').text()).toBe('Published 1.2.0')
        expect(page.find('[data-action="publish"]').exists()).toBe(false)
        expect(page.find('[data-action="create-draft"]').text()).toBe('Create draft from 1.2.0')
    })

    test('leaves creating a draft to the Draft tab\'s empty state when on that tab', () => {
        const { page } = mountPage(Roles.Member, { latestPublished: PUBLISHED })
        expect(page.find('[data-action="create-draft"]').exists()).toBe(false)
    })

    test('opens the Draft tab when the schema is opened and has a draft', () => {
        route.name = 'team-schema-published'
        route.redirectedFrom = { name: 'team-schema' }
        mountPage(Roles.Member, { draft: DRAFT, hydrated: true })
        expect(router.replace).toHaveBeenCalledWith({ name: 'team-schema-draft' })
    })

    test('stays on the Published tab when the schema has no draft', () => {
        route.name = 'team-schema-published'
        route.redirectedFrom = { name: 'team-schema' }
        mountPage(Roles.Member, { latestPublished: PUBLISHED, hydrated: true })
        expect(router.replace).not.toHaveBeenCalled()
    })

    test('stays on the Published tab when it was asked for directly', () => {
        route.name = 'team-schema-published'
        mountPage(Roles.Member, { draft: DRAFT, hydrated: true })
        expect(router.replace).not.toHaveBeenCalled()
    })

    test('enables Publish but not Save for an unchanged valid draft', () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeDefined()
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeUndefined()
    })

    test('enables Save once the draft has unsaved edits', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        edit.notes = 'new notes'
        await page.find('[data-test="set-notes"]').trigger('click')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeUndefined()
    })

    test('disables Save and Publish when the draft uses a reference', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        edit.text = JSON.stringify({ properties: { a: { $ref: '#' } } })
        await page.find('[data-test="set-text"]').trigger('click')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeDefined()
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeDefined()
    })

    test('blocks Publish but not Save while the saved draft has problems from the backend', async () => {
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, problems: [{ path: '/type', message: 'must be equal to one of the allowed values' }] } })
        edit.notes = 'new notes'
        await page.find('[data-test="set-notes"]').trigger('click')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeUndefined()
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeDefined()
    })

    test('ignores a root $id the backend strips when deciding whether to save before publishing', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        edit.text = JSON.stringify({ $id: 'urn:x', ...DRAFT.schema })
        await page.find('[data-test="set-text"]').trigger('click')
        await publishFrom(page)
        expect(schemas.saveDraft).not.toHaveBeenCalled()
        expect(schemas.publishDraft).toHaveBeenCalled()
    })

    test('keeps showing backend problems when only the notes change', async () => {
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, problems: [{ path: '/type', message: 'bad type' }] } })
        edit.notes = 'new notes'
        await page.find('[data-test="set-notes"]').trigger('click')
        expect(page.find('[data-test="markers"]').text()).toBe('1')
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeDefined()
    })

    test('hides backend problems while the document has unsaved edits', async () => {
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, problems: [{ path: '/type', message: 'bad type' }] } })
        edit.text = JSON.stringify({ type: 'string' })
        await page.find('[data-test="set-text"]').trigger('click')
        expect(page.find('[data-test="markers"]').text()).toBe('0')
    })

    test('closes the dialog and shows a toast when the saved draft has problems', async () => {
        const { page, schemas, dialogStore } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.publishDraft.mockRejectedValue(Object.assign(new Error('problems'), { response: { data: { code: 'schema_has_problems', error: 'The draft has problems and cannot be published' } } }))
        await publishFrom(page)
        expect(Dialog.close).toHaveBeenCalled()
        expect(Alerts.emit).toHaveBeenCalledWith('The draft has problems and cannot be published', 'warning')
        expect(dialogStore.updateDialogPayload).not.toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/./) }))
    })

    test('disables Save when the draft is not a JSON object', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        edit.text = '[]'
        await page.find('[data-test="set-text"]').trigger('click')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeDefined()
    })

    test('saves unsaved edits before publishing', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: { ...DRAFT, schema: { type: 'object' } } })
        schemas.activeDraft.schema = { type: 'object', title: 'saved elsewhere' }
        await publishFrom(page, { version: '1.0.0', notes: '' })
        expect(schemas.saveDraft).toHaveBeenCalledWith({ schema: { type: 'object' }, notes: '' })
        expect(schemas.publishDraft).toHaveBeenCalledWith({ version: '1.0.0', notes: '' })
        expect(schemas.saveDraft.mock.invocationCallOrder[0]).toBeLessThan(schemas.publishDraft.mock.invocationCallOrder[0])
    })

    test('publishes without saving when nothing changed', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        await publishFrom(page, { version: '1.0.0', notes: '' })
        expect(schemas.saveDraft).not.toHaveBeenCalled()
        expect(schemas.publishDraft).toHaveBeenCalled()
    })

    test('shows a deprecated latest version', () => {
        const { page } = mountPage(Roles.Member, { latestPublished: { ...PUBLISHED, status: 'deprecated' } })
        expect(page.find('[data-el="schema-status"]').text()).toBe('Deprecated 1.2.0')
    })

    test('goes back to the schema list when the schema fails to load', async () => {
        mountPage(Roles.Member, { loadError: apiError('Not Found') })
        await flushPromises()
        expect(Alerts.emit).toHaveBeenCalledWith('Not Found', 'warning')
        expect(router.push).toHaveBeenCalledWith({ name: 'team-schemas', params: { team_slug: 'team' } })
    })

    test('opens the publish dialog with the versions it checks against, and keeps it open on confirm', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: { ...DRAFT, notes: 'draft notes' }, latestPublished: PUBLISHED })
        schemas.existingVersions = ['1.2.0']
        const { options } = await openPublishDialog(page)
        expect(options.header).toBe('Publish Temperature')
        expect(options.closeOnConfirm).toBe(false)
        expect(options.is.payload).toMatchObject({ latestVersion: '1.2.0', existingVersions: ['1.2.0'], draftNotes: 'draft notes' })
    })

    test('publishes what was typed and closes the dialog', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.publishDraft.mockResolvedValue()
        const { onConfirm } = await openPublishDialog(page)
        await onConfirm()
        expect(schemas.publishDraft).toHaveBeenCalledWith({ version: '1.3.0', notes: '' })
        expect(Dialog.close).toHaveBeenCalled()
        expect(Alerts.emit).toHaveBeenCalledWith('Version 1.3.0 published.', 'confirmation')
        expect(router.push).toHaveBeenCalledWith({ name: 'team-schema-published' })
    })

    test('shows a version error in the dialog while the draft still exists', async () => {
        const { page, schemas, dialogStore } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.publishDraft.mockRejectedValue(apiError('Version 1.3.0 already exists', 'version_exists'))
        await publishFrom(page)
        expect(dialogStore.updateDialogPayload).toHaveBeenCalledWith(expect.objectContaining({ error: 'Version 1.3.0 already exists' }))
        expect(Dialog.close).not.toHaveBeenCalled()
    })

    test('closes the dialog and shows a toast when saving before publishing fails', async () => {
        const { page, schemas, dialogStore } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockRejectedValue(apiError('Schema document is too large', 'document_too_large'))
        edit.text = JSON.stringify({ type: 'string' })
        await page.find('[data-test="set-text"]').trigger('click')
        await publishFrom(page)
        expect(schemas.publishDraft).not.toHaveBeenCalled()
        expect(Dialog.close).toHaveBeenCalled()
        expect(Alerts.emit).toHaveBeenCalledWith('Schema document is too large', 'warning')
        expect(dialogStore.updateDialogPayload).not.toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/./) }))
    })

    test('ignores a second publish while one is running', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.publishDraft.mockReturnValue(new Promise(() => {}))
        const { onConfirm } = await openPublishDialog(page)
        onConfirm()
        onConfirm()
        await flushPromises()
        expect(schemas.publishDraft).toHaveBeenCalledTimes(1)
    })

    test('closes the dialog when the draft was published or discarded elsewhere', async () => {
        const { page, schemas, dialogStore } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.publishDraft.mockImplementation(async () => {
            schemas.activeDraft = null
            throw apiError('The draft was published or discarded by another request')
        })
        const { onConfirm } = await openPublishDialog(page)
        await onConfirm()
        expect(Dialog.close).toHaveBeenCalled()
        expect(Alerts.emit).toHaveBeenCalledWith('The draft was published or discarded by another request', 'warning')
        expect(dialogStore.updateDialogPayload).not.toHaveBeenCalledWith(expect.objectContaining({ error: 'The draft was published or discarded by another request' }))
    })

    test('keeps unsaved notes when the same draft is reloaded', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: { ...DRAFT, notes: 'saved' } })
        page.vm.notes = 'typed, not saved'
        schemas.activeDraft = { ...DRAFT, notes: 'saved' }
        await flushPromises()
        expect(page.vm.notes).toBe('typed, not saved')
    })

    test('shows an unsaved changes badge until the edits match the saved draft', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: { ...DRAFT, notes: 'saved' } })
        await flushPromises()
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(false)
        edit.notes = 'new notes'
        await page.find('[data-test="set-notes"]').trigger('click')
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(true)
        schemas.activeDraft = { ...DRAFT, notes: 'new notes' }
        await flushPromises()
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(false)
    })

    test('clears the notes when the draft goes away', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: { ...DRAFT, notes: 'saved' } })
        page.vm.notes = 'typed, not saved'
        schemas.activeDraft = null
        await flushPromises()
        expect(page.vm.notes).toBe('')
    })

    test('goes back to the schema list when an action finds the schema gone', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockImplementation(async () => {
            schemas.activeSchema = null
            throw apiError('Not Found', 'not_found')
        })
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Alerts.emit).toHaveBeenCalledWith('Not Found', 'warning')
        expect(router.push).toHaveBeenCalledWith({ name: 'team-schemas', params: { team_slug: 'team' } })
        expect(Dialog.showAsync).not.toHaveBeenCalled()
    })

    test('does not redirect when an action fails after the page was left', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockImplementation(async () => {
            route.params = { team_slug: 'team' }
            schemas.activeSchema = null
            throw apiError('Internal Server Error')
        })
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Alerts.emit).toHaveBeenCalledWith('Internal Server Error', 'warning')
        expect(router.push).not.toHaveBeenCalled()
    })

    test('stays on the page when an action fails but the schema is still there', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockRejectedValue(apiError('Schema document is too large', 'document_too_large'))
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Alerts.emit).toHaveBeenCalledWith('Schema document is too large', 'warning')
        expect(router.push).not.toHaveBeenCalled()
    })

    test('shows a failed publish as an alert when the dialog was cancelled meanwhile', async () => {
        const { page, schemas, dialogStore } = mountPage(Roles.Member, { draft: DRAFT })
        let fail
        schemas.publishDraft.mockReturnValue(new Promise((resolve, reject) => { fail = reject }))
        const { onConfirm, onCancel } = await openPublishDialog(page)
        const publishing = onConfirm()
        onCancel()
        fail(apiError('The draft has problems and cannot be published'))
        await publishing
        expect(Alerts.emit).toHaveBeenCalledWith('The draft has problems and cannot be published', 'warning')
        expect(dialogStore.updateDialogPayload).not.toHaveBeenCalledWith(expect.objectContaining({ error: 'The draft has problems and cannot be published' }))
        expect(Dialog.close).not.toHaveBeenCalled()
    })

    test('leaves the dialog alone when a publish succeeds after it was cancelled', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        let finish
        schemas.publishDraft.mockReturnValue(new Promise(resolve => { finish = resolve }))
        const { onConfirm, onCancel } = await openPublishDialog(page)
        const publishing = onConfirm()
        onCancel()
        finish()
        await publishing
        expect(Dialog.close).not.toHaveBeenCalled()
        expect(Alerts.emit).toHaveBeenCalledWith('Version 1.3.0 published.', 'confirmation')
    })

    test('keeps the edited text when a save replaces the draft', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        const compact = '{"type": "object", "title": "compact"}'
        schemas.saveDraft.mockImplementation(async ({ schema }) => { schemas.activeDraft = { ...DRAFT, schema } })
        await setText(page, compact)
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(page.findComponent(EditorStub).props('schemaText')).toBe(compact)
    })

    test('ignores key order when checking for unsaved edits', async () => {
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, schema: { type: 'object', title: 'a' }, problems: [{ path: '/title', message: 'bad title' }] } })
        await setText(page, JSON.stringify({ title: 'a', type: 'object' }))
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeDefined()
        expect(page.find('[data-test="markers"]').text()).toBe('1')
    })

    test('counts a moved field as an unsaved edit, but not a reordered required list or keywords', async () => {
        const schema = { type: 'object', required: ['a', 'b'], properties: { a: { type: 'string' }, b: { type: 'string' } } }
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, schema } })
        await setText(page, JSON.stringify({ properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['b', 'a'], type: 'object' }))
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(false)
        await setText(page, JSON.stringify({ type: 'object', required: ['a', 'b'], properties: { b: { type: 'string' }, a: { type: 'string' } } }))
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(true)
    })

    test('counts a moved field named properties as an unsaved edit, and reordered keywords inside it as none', async () => {
        const schema = { type: 'object', properties: { properties: { type: 'object', properties: { x: { type: 'string' }, y: { type: 'string' } } }, other: { type: 'string' } } }
        const { page } = mountPage(Roles.Member, { draft: { ...DRAFT, schema } })
        await setText(page, JSON.stringify({ properties: { properties: { properties: { x: { type: 'string' }, y: { type: 'string' } }, type: 'object' }, other: { type: 'string' } }, type: 'object' }))
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(false)
        await setText(page, JSON.stringify({ type: 'object', properties: { other: { type: 'string' }, properties: { type: 'object', properties: { x: { type: 'string' }, y: { type: 'string' } } } } }))
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(true)
        await setText(page, JSON.stringify({ type: 'object', properties: { properties: { type: 'object', properties: { y: { type: 'string' }, x: { type: 'string' } } }, other: { type: 'string' } } }))
        expect(page.find('[data-el="schema-unsaved"]').exists()).toBe(true)
    })

    test('marks a schema that is not an object and numbers that would change when saved', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        await setText(page, '[]')
        expect(page.find('[data-test="markers"]').text()).toBe('1')
        await setText(page, '{"type": "number", "maximum": 1e400}')
        expect(page.find('[data-test="markers"]').text()).toBe('1')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeDefined()
    })

    test('offers a new draft with the edits when the draft is gone on save', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
        schemas.saveDraft.mockRejectedValue(apiError('The draft was published or discarded by another request', 'draft_changed'))
        schemas.createDraft.mockResolvedValue(true)
        Dialog.showAsync.mockResolvedValue('confirm')
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(schemas.createDraft).toHaveBeenCalledWith('1.2.0', { schema: { type: 'string' }, notes: '' })
        expect(Alerts.emit).toHaveBeenCalledWith('New draft started with your changes.', 'confirmation')
    })

    test('leaves the schema alone when the new draft offer is declined', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockRejectedValue(apiError('This schema has no draft', 'not_found'))
        Dialog.showAsync.mockResolvedValue('cancel')
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(schemas.createDraft).not.toHaveBeenCalled()
    })

    test('offers a new draft when the draft is gone while saving before publish', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
        schemas.saveDraft.mockRejectedValue(apiError('This schema has no draft', 'not_found'))
        Dialog.showAsync.mockResolvedValue('cancel')
        await setText(page, '{"type": "string"}')
        await publishFrom(page)
        expect(Dialog.close).toHaveBeenCalled()
        expect(Dialog.showAsync).toHaveBeenCalled()
        expect(schemas.publishDraft).not.toHaveBeenCalled()
    })

    test('asks before leaving with unsaved edits', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        expect(await routeGuard.leave()).toBe(true)
        expect(Dialog.showAsync).not.toHaveBeenCalled()
        await setText(page, '{"type": "string"}')
        Dialog.showAsync.mockResolvedValue('cancel')
        expect(await routeGuard.leave()).toBe(false)
        Dialog.showAsync.mockResolvedValue('confirm')
        expect(await routeGuard.leave()).toBe(true)
    })

    test('forgets the editor\'s problem count when the draft is replaced', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
        await page.findComponent(EditorStub).vm.$emit('update:editorProblems', 1)
        await flushPromises()
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeDefined()
        // discarded and started again while the editor is not on screen to count the new text
        schemas.activeDraft = null
        await flushPromises()
        schemas.activeDraft = { ...DRAFT }
        await flushPromises()
        expect(page.find('[data-action="publish"]').attributes('disabled')).toBeUndefined()
    })

    test('puts the edits back in the editor when someone else already started the new draft', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
        schemas.saveDraft.mockRejectedValue(apiError('The draft was published or discarded by another request', 'draft_changed'))
        // the store finds a draft already there and loads it instead of creating one
        schemas.createDraft.mockImplementation(async () => {
            schemas.activeDraft = null
            await flushPromises()
            schemas.activeDraft = { ...DRAFT, schema: { type: 'object', title: 'theirs' }, notes: 'their notes' }
            return false
        })
        Dialog.showAsync.mockResolvedValue('confirm')
        edit.notes = 'my notes'
        await page.find('[data-test="set-notes"]').trigger('click')
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Alerts.emit).not.toHaveBeenCalledWith('New draft started with your changes.', 'confirmation')
        expect(Alerts.emit).toHaveBeenCalledWith('Someone else already started a new draft. Your changes are in the editor but are not saved.', 'warning')
        expect(JSON.parse(page.findComponent(EditorStub).props('schemaText'))).toEqual({ type: 'string' })
        expect(page.findComponent(EditorStub).props('notes')).toBe('my notes')
        expect(page.find('[data-action="save-draft"]').attributes('disabled')).toBeUndefined()
    })

    test('offers the new draft again when starting it fails, and keeps the edits for the next try', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
        schemas.saveDraft.mockRejectedValue(apiError('The draft was published or discarded by another request', 'draft_changed'))
        schemas.createDraft.mockRejectedValueOnce(apiError('Schema document is too large', 'document_too_large'))
        schemas.createDraft.mockResolvedValueOnce(true)
        Dialog.showAsync.mockResolvedValue('confirm')
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Dialog.showAsync).toHaveBeenCalledTimes(2)
        expect(Dialog.showAsync.mock.calls[1][0]).toMatchObject({ confirmLabel: 'Try again' })
        expect(Dialog.showAsync.mock.calls[1][0].text).toContain('Schema document is too large')
        expect(schemas.createDraft).toHaveBeenCalledTimes(2)
        expect(schemas.createDraft).toHaveBeenLastCalledWith('1.2.0', { schema: { type: 'string' }, notes: '' })
        expect(Alerts.emit).toHaveBeenCalledWith('New draft started with your changes.', 'confirmation')
    })

    test('stops offering the new draft once it is declined', async () => {
        const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
        schemas.saveDraft.mockRejectedValue(apiError('The draft was published or discarded by another request', 'draft_changed'))
        schemas.createDraft.mockRejectedValue(apiError('Schema document is too large', 'document_too_large'))
        Dialog.showAsync.mockResolvedValueOnce('confirm').mockResolvedValueOnce('cancel')
        await setText(page, '{"type": "string"}')
        await page.find('[data-action="save-draft"]').trigger('click')
        await flushPromises()
        expect(Dialog.showAsync).toHaveBeenCalledTimes(2)
        expect(schemas.createDraft).toHaveBeenCalledTimes(1)
    })

    describe('the new draft offer, once the page has moved on', () => {
        const OTHER = { id: 'xyz', name: 'Pressure', group: null }

        // Saves with unsaved edits on a draft that is gone, which opens the offer
        async function openOffer (schemas, page) {
            schemas.saveDraft.mockRejectedValue(apiError('The draft was published or discarded by another request', 'draft_changed'))
            await setText(page, '{"type": "string"}')
            await page.find('[data-action="save-draft"]').trigger('click')
            await flushPromises()
        }

        test('does not start the draft on another schema that was opened while the offer was up', async () => {
            const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            Dialog.showAsync.mockImplementation(async () => {
                schemas.activeSchema = OTHER
                return 'confirm'
            })
            await openOffer(schemas, page)
            expect(schemas.createDraft).not.toHaveBeenCalled()
        })

        test('does not offer again when the draft fails after the page was left', async () => {
            const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            Dialog.showAsync.mockResolvedValue('confirm')
            schemas.createDraft.mockImplementation(async () => {
                schemas.activeSchema = null
                throw apiError('Schema document is too large', 'document_too_large')
            })
            await openOffer(schemas, page)
            expect(Dialog.showAsync).toHaveBeenCalledTimes(1)
        })

        test('does not put the edits in another schema\'s editor', async () => {
            const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            Dialog.showAsync.mockResolvedValue('confirm')
            schemas.createDraft.mockImplementation(async () => {
                schemas.activeSchema = OTHER
                schemas.activeDraft = { ...DRAFT, schema: { type: 'object', title: 'other schema' } }
                return false
            })
            await openOffer(schemas, page)
            expect(JSON.parse(page.findComponent(EditorStub).props('schemaText'))).toEqual({ type: 'object', title: 'other schema' })
            expect(Alerts.emit).not.toHaveBeenCalledWith('Someone else already started a new draft. Your changes are in the editor but are not saved.', 'warning')
        })
    })

    test('asks before going straight to another schema with unsaved edits, but not when switching tabs', async () => {
        const { page } = mountPage(Roles.Member, { draft: DRAFT })
        const here = { params: { schemaId: 'abc' } }
        const other = { params: { schemaId: 'xyz' } }
        await setText(page, '{"type": "string"}')
        expect(await routeGuard.update(here, here)).toBe(true)
        expect(Dialog.showAsync).not.toHaveBeenCalled()
        Dialog.showAsync.mockResolvedValue('cancel')
        expect(await routeGuard.update(other, here)).toBe(false)
        Dialog.showAsync.mockResolvedValue('confirm')
        expect(await routeGuard.update(other, here)).toBe(true)
    })

    test('goes straight to another schema when nothing is unsaved', async () => {
        mountPage(Roles.Member, { draft: DRAFT })
        expect(await routeGuard.update({ params: { schemaId: 'xyz' } }, { params: { schemaId: 'abc' } })).toBe(true)
        expect(Dialog.showAsync).not.toHaveBeenCalled()
    })

    describe('with one version\'s page open', () => {
        beforeEach(() => {
            route.params = { team_slug: 'team', schemaId: 'abc', version: '1.0.0' }
            route.name = 'team-schema-version'
        })

        test('leaves out Edit details, which is about the schema and not the version', () => {
            const { page } = mountPage(Roles.Member, { latestPublished: PUBLISHED })
            expect(page.find('[data-action="edit-schema-details"]').exists()).toBe(false)
        })

        test('starts a draft from the open version, not the newest, and opens the editor', async () => {
            const { page, schemas } = mountPage(Roles.Member, { latestPublished: PUBLISHED })
            schemas.createDraft.mockResolvedValue(true)
            const button = page.find('[data-action="create-draft"]')
            expect(button.text()).toBe('Create draft from 1.0.0')
            await button.trigger('click')
            await flushPromises()
            expect(schemas.createDraft).toHaveBeenCalledWith('1.0.0')
            expect(router.push).toHaveBeenCalledWith({ name: 'team-schema-draft' })
        })

        test('still names the version to start a draft from while there is a draft, but does not offer it', () => {
            const { page } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            const button = page.find('[data-action="create-draft"]')
            expect(button.text()).toBe('Create draft from 1.0.0')
            expect(button.attributes('disabled')).toBeDefined()
        })

        test('shows the newest published version as the status, not the draft', () => {
            const { page } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            expect(page.find('[data-el="schema-status"]').text()).toBe('Published 1.2.0')
        })

        test('offers to validate a message against the open version', () => {
            const { page } = mountPage(Roles.Member, { latestPublished: PUBLISHED })
            const button = page.find('[data-action="validate-message"]')
            expect(button.text()).toBe('Validate a message against 1.0.0')
            expect(JSON.parse(button.attributes('data-to'))).toEqual({ name: 'team-schema-validate', query: { against: '1.0.0' } })
        })

        test('offers a Viewer no draft', () => {
            const { page } = mountPage(Roles.Viewer, { latestPublished: PUBLISHED })
            expect(page.find('[data-action="create-draft"]').exists()).toBe(false)
        })
    })

    describe('the actions each page gets', () => {
        const actions = (page) => page.findAll('[data-action]').map(button => button.attributes('data-action'))

        test('the Draft tab has the draft buttons', () => {
            expect(actions(mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED }).page)).toEqual(['edit-schema-details', 'discard-draft', 'validate-message', 'save-draft', 'publish'])
        })

        test('the Published tab has no draft buttons, even when there is a draft', () => {
            route.name = 'team-schema-published'
            expect(actions(mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED }).page)).toEqual(['edit-schema-details', 'validate-message'])
        })

        test('the Versions list has no draft buttons', () => {
            route.name = 'team-schema-versions'
            expect(actions(mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED }).page)).toEqual(['edit-schema-details'])
            expect(actions(mountPage(Roles.Member, { latestPublished: PUBLISHED }).page)).toEqual(['edit-schema-details', 'create-draft'])
        })

        test('a version\'s page has the ones about that version', () => {
            route.name = 'team-schema-version'
            route.params.version = '1.0.0'
            expect(actions(mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED }).page)).toEqual(['validate-message', 'create-draft'])
        })

        test.each(['team-schema-compare', 'team-schema-validate'])('%s has none, and still shows the schema\'s status', (name) => {
            route.name = name
            const { page } = mountPage(Roles.Member, { draft: DRAFT, latestPublished: PUBLISHED })
            expect(actions(page)).toEqual([])
            expect(page.find('[data-el="schema-status"]').exists()).toBe(true)
        })
    })

    describe('editing the details', () => {
        test('opens the schema\'s details with the team\'s groups, and saves the changes', async () => {
            const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
            schemas.fetchGroups.mockResolvedValue([{ id: 'g1', name: 'Energy' }])
            schemas.updateSchema.mockResolvedValue({ name: 'Temp' })
            await page.find('[data-action="edit-schema-details"]').trigger('click')
            await flushPromises()
            const [options, onConfirm] = Dialog.show.mock.calls.at(-1)
            expect(options.header).toBe('Edit details')
            expect(options.is.payload).toMatchObject({ schema: { id: 'abc', name: 'Temperature' }, groups: [{ id: 'g1', name: 'Energy' }] })
            options.is.on.change({ name: 'Temp', description: '', groupId: 'g1' })
            await onConfirm()
            expect(schemas.updateSchema).toHaveBeenCalledWith(expect.objectContaining({ id: 'abc' }), { name: 'Temp', description: '', groupId: 'g1' })
            expect(Alerts.emit).toHaveBeenCalledWith('Schema Temp updated.', 'confirmation')
        })

        test('says so, and opens nothing, when the groups can\'t be loaded', async () => {
            const { page, schemas } = mountPage(Roles.Member, { draft: DRAFT })
            schemas.fetchGroups.mockRejectedValue({ response: { data: { error: 'Not Found' } } })
            await page.find('[data-action="edit-schema-details"]').trigger('click')
            await flushPromises()
            expect(Dialog.show).not.toHaveBeenCalled()
            expect(Alerts.emit).toHaveBeenCalledWith('Not Found', 'warning')
        })

        test('is not offered to a Viewer', () => {
            expect(mountPage(Roles.Viewer, { draft: DRAFT }).page.find('[data-action="edit-schema-details"]').exists()).toBe(false)
        })
    })
})
