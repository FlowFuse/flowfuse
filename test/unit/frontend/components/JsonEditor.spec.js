import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import JsonEditor from '../../../../frontend/src/components/JsonEditor.vue'

const monaco = vi.hoisted(() => {
    let modelCount = 0
    const setDiagnosticsOptions = vi.fn()
    const createEditor = () => {
        const id = `inmemory://model/${++modelCount}`
        const uri = { toString: () => id }
        const model = { uri, dispose: vi.fn(), getPositionAt: () => ({ lineNumber: 1, column: 1 }) }
        return {
            getModel: () => model,
            getValue: () => '',
            setValue: vi.fn(),
            getContentHeight: () => 100,
            onDidContentSizeChange: vi.fn(),
            onDidChangeModelContent: vi.fn(),
            updateOptions: vi.fn(),
            dispose: vi.fn()
        }
    }
    return {
        setDiagnosticsOptions,
        api: {
            editor: {
                create: vi.fn(createEditor),
                defineTheme: vi.fn(),
                setTheme: vi.fn(),
                setModelMarkers: vi.fn(),
                getModelMarkers: () => [],
                onDidChangeMarkers: () => ({ dispose: vi.fn() })
            },
            MarkerSeverity: { Error: 8 }
        }
    }
})

vi.mock('@/stores/theme', () => ({ useThemeStore: () => ({ effective: 'light' }) }))
vi.mock('monaco-editor/editor', () => monaco.api)
vi.mock('monaco-editor/features/register.all', () => ({}))
vi.mock('monaco-editor/languages/features/json/register', () => ({ jsonDefaults: { setDiagnosticsOptions: monaco.setDiagnosticsOptions } }))

const lastOptions = () => monaco.setDiagnosticsOptions.mock.calls.at(-1)[0]
const lastModelUri = () => monaco.api.editor.create.mock.results.at(-1).value.getModel().uri.toString()

async function mountEditor (props) {
    const editor = mount(JsonEditor, { props: { modelValue: '{}', readOnly: false, ...props } })
    await flushPromises()
    return editor
}

describe('JsonEditor', () => {
    enableAutoUnmount(afterEach)

    beforeEach(() => {
        monaco.setDiagnosticsOptions.mockClear()
    })

    test('checks the text against a schema it is given, for its own model only', async () => {
        const schema = { type: 'object', required: ['value'] }
        await mountEditor({ schema })
        const options = lastOptions()
        expect(options).toMatchObject({ validate: true, enableSchemaRequest: false, schemaRequest: 'ignore' })
        expect(options.schemas).toHaveLength(1)
        expect(options.schemas[0].schema).toEqual(schema)
        expect(options.schemas[0].fileMatch).toEqual([lastModelUri()])
        expect(options.schemas[0].uri).toBe(`${lastModelUri()}.schema.json`)
    })

    test('gives the editor the label it is given, for screen readers', async () => {
        await mountEditor({ ariaLabel: 'Message payload' })
        expect(monaco.api.editor.create.mock.calls.at(-1)[1].ariaLabel).toBe('Message payload')
    })

    test('checks no schema when none is given', async () => {
        await mountEditor()
        expect(lastOptions().schemas ?? []).toEqual([])
    })

    test('checks against the new schema when it changes, and stops when it is unmounted', async () => {
        const editor = await mountEditor({ schema: { type: 'object' } })
        await editor.setProps({ schema: { type: 'array' } })
        expect(lastOptions().schemas.map(entry => entry.schema)).toEqual([{ type: 'array' }])
        editor.unmount()
        expect(lastOptions().schemas).toEqual([])
    })

    test('leaves the schemas of other editors in place', async () => {
        const checked = await mountEditor({ schema: { type: 'object' } })
        const checkedUri = lastModelUri()
        await mountEditor()
        expect(lastOptions().schemas.map(entry => entry.fileMatch[0])).toEqual([checkedUri])
        checked.unmount()
        expect(lastOptions().schemas).toEqual([])
    })
})
