import type * as Monaco from 'monaco-editor/editor'

type JsonDefaults = typeof import('monaco-editor/languages/features/json/register').jsonDefaults

const schemasByModel = new Map<string, unknown>()
let jsonDefaults: JsonDefaults | null = null

function applyDiagnostics () {
    // The 2020-12 meta-schema isn't bundled, so a "$schema" key would otherwise raise a load warning
    jsonDefaults?.setDiagnosticsOptions({
        validate: true,
        // A message that doesn't match its schema fails, so it is underlined as an error rather than a warning
        schemaValidation: 'error',
        enableSchemaRequest: false,
        schemaRequest: 'ignore',
        schemas: [...schemasByModel].map(([uri, schema]) => ({ uri: `${uri}.schema.json`, fileMatch: [uri], schema }))
    })
}

export function setModelSchema (uri: string, schema: unknown) {
    if (schema) {
        schemasByModel.set(uri, schema)
    } else if (!schemasByModel.delete(uri)) {
        return
    }
    applyDiagnostics()
}

export async function loadMonaco (): Promise<typeof Monaco> {
    self.MonacoEnvironment = {
        getWorker: (_workerId, label) => label === 'json'
            ? new Worker(/* webpackChunkName: "monaco-json-worker" */ new URL('monaco-editor/languages/features/json/json.worker', import.meta.url))
            : new Worker(/* webpackChunkName: "monaco-editor-worker" */ new URL('monaco-editor/editor/editor.worker', import.meta.url))
    }
    const [api, , json] = await Promise.all([
        import('monaco-editor/editor'),
        import('monaco-editor/features/register.all'),
        import('monaco-editor/languages/features/json/register')
    ])
    jsonDefaults = json.jsonDefaults
    applyDiagnostics()
    return api
}

// A theme colour as Monaco takes it: hex only, so the rgba() of the dark theme's tokens becomes #rrggbbaa
function themeColor (token: string): string {
    const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim()
    const rgba = value.match(/^rgba?\(([^)]+)\)$/)
    if (!rgba) {
        return value
    }
    const [r, g, b, a = 1] = rgba[1].split(',').map(Number)
    return '#' + [r, g, b, Math.round(a * 255)].map(part => part.toString(16).padStart(2, '0')).join('')
}

export function setMonacoTheme (monaco: typeof Monaco, dark: boolean) {
    monaco.editor.defineTheme('flowfuse', {
        base: dark ? 'vs-dark' : 'vs',
        inherit: true,
        rules: [],
        colors: {
            'editor.background': themeColor('--ff-color-bg-surface'),
            // the diff in the app's own diff colours, as the snapshot diff has them
            'diffEditor.insertedLineBackground': themeColor('--ff-color-diff-added-line-bg'),
            'diffEditor.insertedTextBackground': themeColor('--ff-color-diff-added-word-bg'),
            'diffEditorGutter.insertedLineBackground': themeColor('--ff-color-diff-added-num-bg'),
            'diffEditor.removedLineBackground': themeColor('--ff-color-diff-removed-line-bg'),
            'diffEditor.removedTextBackground': themeColor('--ff-color-diff-removed-word-bg'),
            'diffEditorGutter.removedLineBackground': themeColor('--ff-color-diff-removed-num-bg')
        }
    })
    monaco.editor.setTheme('flowfuse')
}
