<template>
    <p v-if="loadFailed" class="json-diff-editor json-diff-editor--failed" data-el="json-diff-error">The comparison failed to load. Reload the page to try again.</p>
    <div v-else ref="container" class="json-diff-editor" data-el="json-diff" />
</template>

<script setup lang="ts">
import type * as Monaco from 'monaco-editor/editor'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { useThemeStore } from '@/stores/theme'
import { loadMonaco, setMonacoTheme } from '@/utils/monaco'

defineOptions({ name: 'JsonDiffEditor' })

const props = defineProps<{
    original: string
    modified: string
}>()

const container = ref<HTMLElement | null>(null)
const loadFailed = ref(false)
const themeStore = useThemeStore()

let monaco: typeof Monaco | null = null
let editor: Monaco.editor.IStandaloneDiffEditor | null = null
let originalModel: Monaco.editor.ITextModel | null = null
let modifiedModel: Monaco.editor.ITextModel | null = null

function applyTheme () {
    if (monaco) setMonacoTheme(monaco, themeStore.effective === 'dark')
}

onMounted(async () => {
    try {
        monaco = await loadMonaco()
        if (!container.value) return
        applyTheme()
        originalModel = monaco.editor.createModel(props.original, 'json')
        modifiedModel = monaco.editor.createModel(props.modified, 'json')
        editor = monaco.editor.createDiffEditor(container.value, {
            theme: 'flowfuse',
            readOnly: true,
            originalEditable: false,
            renderSideBySide: true,
            hideUnchangedRegions: { enabled: true },
            automaticLayout: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            fixedOverflowWidgets: true,
            useShadowDOM: false,
            scrollbar: { alwaysConsumeMouseWheel: false }
        })
        editor.setModel({ original: originalModel, modified: modifiedModel })
    } catch (err) {
        console.error(err)
        loadFailed.value = true
    }
})

watch(() => props.original, value => originalModel?.setValue(value))
watch(() => props.modified, value => modifiedModel?.setValue(value))
watch(() => themeStore.effective, applyTheme, { flush: 'post' })

onBeforeUnmount(() => {
    editor?.dispose()
    originalModel?.dispose()
    modifiedModel?.dispose()
})
</script>

<style scoped>
.json-diff-editor {
    min-height: 200px;
    border: 1px solid var(--ff-color-border);
    border-radius: 6px;
    overflow: hidden;
}

.json-diff-editor--failed {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ff-color-text-subtle);
}
</style>
