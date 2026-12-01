<template>
    <p v-if="loadFailed" class="json-editor json-editor--failed" data-el="json-editor-error">The editor failed to load. Reload the page to try again.</p>
    <div v-else ref="container" class="json-editor" :class="{ 'json-editor--fit': fit }" :style="{ height: `${contentHeight}px` }" data-el="json-editor" />
</template>

<script setup lang="ts">
import type * as Monaco from 'monaco-editor/editor'
import { onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'

import { useThemeStore } from '@/stores/theme'
import { loadMonaco, setModelSchema, setMonacoTheme } from '@/utils/monaco'

defineOptions({ name: 'JsonEditor' })

const props = withDefaults(defineProps<{
    readOnly: boolean
    markers?: { offset: number, length: number, message: string }[]
    fit?: boolean
    schema?: Record<string, unknown> | null
    ariaLabel?: string
}>(), {
    markers: () => [],
    fit: false,
    schema: null,
    ariaLabel: undefined
})

const text = defineModel<string>({ required: true })
const problems = defineModel<number>('problems', { default: 0 })

const container = ref<HTMLElement | null>(null)
const contentHeight = ref(0)
const loadFailed = ref(false)
const themeStore = useThemeStore()

let monaco: typeof Monaco | null = null
let editor: Monaco.editor.IStandaloneCodeEditor | null = null
let markersListener: Monaco.IDisposable | null = null
let heightFrame = 0

function applyTheme () {
    if (monaco) setMonacoTheme(monaco, themeStore.effective === 'dark')
}

function applyMarkers () {
    const model = editor?.getModel()
    if (!monaco || !model) return
    monaco.editor.setModelMarkers(model, 'json-editor', props.markers.map(marker => {
        const start = model.getPositionAt(marker.offset)
        const end = model.getPositionAt(marker.offset + marker.length)
        return {
            startLineNumber: start.lineNumber,
            startColumn: start.column,
            endLineNumber: end.lineNumber,
            endColumn: end.column,
            message: marker.message,
            severity: monaco!.MarkerSeverity.Error
        }
    }))
}

function applySchema () {
    const uri = editor?.getModel()?.uri.toString()
    if (uri) setModelSchema(uri, toRaw(props.schema))
}

function countProblems () {
    const model = editor?.getModel()
    if (!monaco || !model) return
    // Warnings such as duplicate keys don't stop a save or publish
    problems.value = monaco.editor.getModelMarkers({ resource: model.uri })
        .filter(marker => marker.severity === monaco!.MarkerSeverity.Error).length
}

onMounted(async () => {
    try {
        monaco = await loadMonaco()
    } catch (err) {
        console.error(err)
        loadFailed.value = true
        return
    }
    if (!container.value) return
    applyTheme()
    editor = monaco.editor.create(container.value, {
        value: text.value,
        language: 'json',
        theme: 'flowfuse',
        readOnly: props.readOnly,
        ariaLabel: props.ariaLabel,
        automaticLayout: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        fixedOverflowWidgets: true,
        useShadowDOM: false,
        scrollbar: { alwaysConsumeMouseWheel: false }
    })
    contentHeight.value = editor.getContentHeight()
    // Monaco reports a new content height while it is handling a resize of this container. Changing the container's
    // height there and then makes the browser raise a "ResizeObserver loop" error, so it waits for the next frame.
    editor.onDidContentSizeChange(({ contentHeight: height }) => {
        cancelAnimationFrame(heightFrame)
        heightFrame = requestAnimationFrame(() => { contentHeight.value = height })
    })
    markersListener = monaco.editor.onDidChangeMarkers(countProblems)
    editor.onDidChangeModelContent(() => { text.value = editor!.getValue() })
    applyMarkers()
    applySchema()
    countProblems()
})

watch(text, (value) => {
    if (editor && value !== editor.getValue()) editor.setValue(value)
})
watch(() => props.markers, applyMarkers, { flush: 'post' })
watch(() => props.schema, applySchema)
watch(() => props.readOnly, (readOnly) => editor?.updateOptions({ readOnly }))
watch(() => themeStore.effective, applyTheme, { flush: 'post' })

onBeforeUnmount(() => {
    cancelAnimationFrame(heightFrame)
    markersListener?.dispose()
    const model = editor?.getModel()
    if (model) setModelSchema(model.uri.toString(), null)
    editor?.dispose()
    model?.dispose()
})

function format () {
    return editor?.getAction('editor.action.formatDocument')?.run()
}

function replace (value: string) {
    const model = editor?.getModel()
    // asked for before the editor has loaded: it takes the text as its own once it has
    if (!editor || !model) {
        text.value = value
        return
    }
    editor.pushUndoStop()
    editor.executeEdits('import', [{ range: model.getFullModelRange(), text: value }])
    editor.pushUndoStop()
}

defineExpose({ format, replace, loadFailed })
</script>

<style scoped>
.json-editor--failed {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ff-color-text-subtle);
}

.json-editor {
    min-height: 200px;
    max-height: 70vh;
    border: 1px solid var(--ff-color-border);
    border-radius: 6px;
    overflow: hidden;
}

.json-editor--fit {
    max-height: none;
}
</style>
