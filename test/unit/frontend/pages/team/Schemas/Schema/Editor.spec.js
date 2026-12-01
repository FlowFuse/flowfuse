import { mount } from '@vue/test-utils'
import { describe, expect, test } from 'vitest'
import { ref } from 'vue'

import SchemaEditor from '../../../../../../../frontend/src/pages/team/Schemas/Schema/Editor.vue'

const DRAFT = { status: 'draft', schema: { type: 'object' }, notes: '', problems: [] }

function mountEditor ({ loadFailed = false, draft = DRAFT, readOnly = false, latestPublished = null } = {}) {
    return mount(SchemaEditor, {
        props: { draft, latestPublished, readOnly, markers: [], problemCount: 0, notes: '', schemaText: '{"type": "object"}', editorProblems: 0 },
        global: {
            stubs: {
                'ff-button': { template: '<button><slot /></button>' },
                ToggleButtonGroup: { emits: ['update:modelValue'], template: '<button data-action="show-json" @click="$emit(\'update:modelValue\', \'json\')" />' },
                SchemaBuilder: { template: '<div data-el="schema-builder" />' },
                EmptyState: { template: '<div data-el="empty"><slot name="message" /><slot name="actions" /></div>' },
                JsonEditor: {
                    template: '<div data-el="json-editor" />',
                    setup: (_, { expose }) => { expose({ format () {}, replace () {}, loadFailed: ref(loadFailed) }) }
                }
            }
        }
    })
}

const showJson = (editor) => editor.find('[data-action="show-json"]').trigger('click')

describe('Schema editor tab', () => {
    test('opens on the builder, with the JSON view a click away', async () => {
        const editor = mountEditor()
        expect(editor.find('[data-el="schema-builder"]').exists()).toBe(true)
        expect(editor.find('[data-el="builder-root-type"]').text()).toBe('Root type object')
        expect(editor.find('[data-action="format-json"]').exists()).toBe(false)
        await showJson(editor)
        expect(editor.find('[data-el="schema-builder"]').exists()).toBe(false)
    })

    test('offers Import on the builder too, and Format only where the JSON is on screen', async () => {
        const editor = mountEditor()
        expect(editor.find('[data-action="import-json"]').exists()).toBe(true)
        expect(editor.find('[data-action="format-json"]').exists()).toBe(false)
    })

    test('offers Format and Import on a draft', async () => {
        const editor = mountEditor()
        await showJson(editor)
        expect(editor.find('[data-action="format-json"]').exists()).toBe(true)
        expect(editor.find('[data-action="import-json"]').exists()).toBe(true)
    })

    test('hides Format and Import when the JSON editor failed to load, as they work through it', async () => {
        const editor = mountEditor({ loadFailed: true })
        // the editor says it failed once it is mounted
        await editor.vm.$nextTick()
        expect(editor.find('[data-action="import-json"]').exists()).toBe(false)
        await showJson(editor)
        expect(editor.find('[data-action="format-json"]').exists()).toBe(false)
        expect(editor.find('[data-action="import-json"]').exists()).toBe(false)
    })

    test('hides Format and Import from someone who can\'t edit', async () => {
        const editor = mountEditor({ readOnly: true })
        expect(editor.find('[data-action="import-json"]').exists()).toBe(false)
        await showJson(editor)
        expect(editor.find('[data-action="format-json"]').exists()).toBe(false)
        expect(editor.find('[data-action="import-json"]').exists()).toBe(false)
    })

    test('offers a draft from the latest published version when there is no draft', async () => {
        const editor = mountEditor({ draft: null, latestPublished: { version: '1.2.0', schema: {} } })
        expect(editor.find('[data-el="schema-editor"]').exists()).toBe(false)
        await editor.find('[data-action="create-draft"]').trigger('click')
        expect(editor.find('[data-action="create-draft"]').text()).toBe('Create draft from 1.2.0')
        expect(editor.emitted('create-draft')).toHaveLength(1)
    })

    test('offers no draft to someone who can\'t edit', () => {
        const editor = mountEditor({ draft: null, readOnly: true, latestPublished: { version: '1.2.0', schema: {} } })
        expect(editor.find('[data-el="draft-empty"]').text()).not.toContain('Create a draft')
        expect(editor.find('[data-action="create-draft"]').exists()).toBe(false)
    })
})
