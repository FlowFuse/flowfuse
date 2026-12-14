import { afterEach, describe, expect, test, vi } from 'vitest'

import { setMonacoTheme } from '../../../../frontend/src/utils/monaco.ts'

describe('Monaco theme', () => {
    afterEach(() => {
        document.documentElement.removeAttribute('style')
    })

    test('colours the diff with the app\'s diff tokens, as hex since Monaco takes nothing else', () => {
        const style = document.documentElement.style
        style.setProperty('--ff-color-bg-surface', '#FAFAFA')
        style.setProperty('--ff-color-diff-added-line-bg', 'rgba(46, 160, 67, 0.15)')
        style.setProperty('--ff-color-diff-removed-word-bg', '#FFC6C6')
        const monaco = { editor: { defineTheme: vi.fn(), setTheme: vi.fn() } }
        setMonacoTheme(monaco, true)
        const [name, theme] = monaco.editor.defineTheme.mock.calls[0]
        expect(name).toBe('flowfuse')
        expect(theme.base).toBe('vs-dark')
        expect(theme.colors).toMatchObject({
            'editor.background': '#FAFAFA',
            'diffEditor.insertedLineBackground': '#2ea04326',
            'diffEditor.removedTextBackground': '#FFC6C6'
        })
        expect(monaco.editor.setTheme).toHaveBeenCalledWith('flowfuse')
    })
})
