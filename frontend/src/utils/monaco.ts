import type * as Monaco from 'monaco-editor/editor'

type JsonDefaults = typeof import('monaco-editor/languages/features/json/register').jsonDefaults

const schemasByModel = new Map<string, unknown>()
let jsonDefaults: JsonDefaults | null = null

function applyDiagnostics () {
    // The 2020-12 meta-schema isn't bundled, so a "$schema" key would otherwise raise a load warning
    jsonDefaults?.setDiagnosticsOptions({
        validate: true,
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

export function setMonacoTheme (monaco: typeof Monaco, dark: boolean) {
    monaco.editor.defineTheme('flowfuse', {
        base: dark ? 'vs-dark' : 'vs',
        inherit: true,
        rules: [],
        colors: {
            'editor.background': getComputedStyle(document.documentElement).getPropertyValue('--ff-color-bg-surface').trim()
        }
    })
    monaco.editor.setTheme('flowfuse')
}
