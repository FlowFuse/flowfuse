import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import JsonDiffEditor from '../../../../frontend/src/components/JsonDiffEditor.vue'

const monaco = vi.hoisted(() => {
    const createModel = (value, language) => ({ value, language, setValue: vi.fn(function (next) { this.value = next }), dispose: vi.fn() })
    const createDiffEditor = () => ({ setModel: vi.fn(), dispose: vi.fn() })
    return {
        setDiagnosticsOptions: vi.fn(),
        api: {
            editor: {
                createModel: vi.fn(createModel),
                createDiffEditor: vi.fn(createDiffEditor),
                defineTheme: vi.fn(),
                setTheme: vi.fn()
            }
        }
    }
})

vi.mock('@/stores/theme', () => ({ useThemeStore: () => ({ effective: 'light' }) }))
vi.mock('monaco-editor/editor', () => monaco.api)
vi.mock('monaco-editor/features/register.all', () => ({}))
vi.mock('monaco-editor/languages/features/json/register', () => ({ jsonDefaults: { setDiagnosticsOptions: monaco.setDiagnosticsOptions } }))

const lastDiffEditor = () => monaco.api.editor.createDiffEditor.mock.results.at(-1)
const models = () => lastDiffEditor().value.setModel.mock.calls.at(-1)[0]

async function mountDiff (props = { original: '{"a": 1}', modified: '{"a": 2}' }) {
    const diff = mount(JsonDiffEditor, { props })
    await flushPromises()
    return diff
}

describe('JsonDiffEditor', () => {
    enableAutoUnmount(afterEach)

    beforeEach(() => vi.clearAllMocks())

    test('shows the two texts side by side as JSON, read only, folding what is unchanged', async () => {
        await mountDiff()
        const { original, modified } = models()
        expect([original.value, original.language]).toEqual(['{"a": 1}', 'json'])
        expect([modified.value, modified.language]).toEqual(['{"a": 2}', 'json'])
        expect(monaco.api.editor.createDiffEditor.mock.calls[0][1]).toMatchObject({
            readOnly: true,
            originalEditable: false,
            renderSideBySide: true,
            hideUnchangedRegions: { enabled: true }
        })
    })

    test('shows new texts when they change', async () => {
        const diff = await mountDiff()
        await diff.setProps({ original: '{"b": 1}', modified: '{"b": 2}' })
        const { original, modified } = models()
        expect([original.value, modified.value]).toEqual(['{"b": 1}', '{"b": 2}'])
    })

    test('lets go of the editor and both texts when unmounted', async () => {
        const diff = await mountDiff()
        const { original, modified } = models()
        diff.unmount()
        expect(lastDiffEditor().value.dispose).toHaveBeenCalled()
        expect(original.dispose).toHaveBeenCalled()
        expect(modified.dispose).toHaveBeenCalled()
    })

    test('says so when the editor cannot be set up', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        monaco.api.editor.createModel.mockImplementationOnce(() => { throw new Error('x') })
        const diff = await mountDiff()
        expect(diff.find('[data-el="json-diff-error"]').exists()).toBe(true)
    })
})
