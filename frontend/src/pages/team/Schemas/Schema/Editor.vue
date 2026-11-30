<template>
    <EmptyState v-if="!draft" data-el="draft-empty">
        <template #img>
            <SchemasEmptyIllustration />
        </template>
        <template #header>No draft</template>
        <template #message>
            <p v-if="latestPublished">Published versions can't be changed.<template v-if="!readOnly"> Create a draft from {{ latestPublished.version }} to make changes.</template></p>
            <p v-else-if="!readOnly">Create a draft to start writing this schema.</p>
            <p v-else>This schema has no versions yet.</p>
        </template>
        <template v-if="!readOnly" #actions>
            <ff-button data-action="create-draft" @click="emit('create-draft')">
                <template #icon-left><PlusIcon /></template>
                {{ latestPublished ? `Create draft from ${latestPublished.version}` : 'Create draft' }}
            </ff-button>
        </template>
    </EmptyState>
    <!-- fills the page and no more: the schema and the version notes share its height and each scrolls within itself -->
    <div v-else class="flex min-h-0 flex-1 flex-col gap-6" data-el="schema-editor">
        <TabToolbar>
            <ToggleButtonGroup v-model="view" :buttons="views" :uses-links="false" title="View" visually-hide-title />
            <template #tools>
                <span v-if="problemCount" class="flex items-center gap-1 text-sm text-red-500" data-el="schema-problems">
                    <ExclamationCircleIcon class="ff-icon-sm" />
                    {{ problemCount }} {{ problemCount === 1 ? 'problem' : 'problems' }}
                </span>
                <span v-if="view === 'builder' && rootType" class="schema-root-type" data-el="builder-root-type">Root type <span class="font-mono">{{ rootType }}</span></span>
                <template v-if="view === 'json'">
                    <ff-button v-if="canChangeText" kind="secondary" data-action="format-json" @click="jsonEditor?.format()">Format</ff-button>
                    <ff-button v-if="clipboardSupported" kind="secondary" data-action="copy-json" @click="copy">Copy</ff-button>
                    <template v-if="canChangeText">
                        <ff-button kind="secondary" data-action="import-json" @click="fileInput?.click()">Import .json</ff-button>
                        <input ref="fileInput" type="file" accept=".json,application/json" class="hidden" @change="importFile">
                    </template>
                </template>
            </template>
        </TabToolbar>
        <!-- kept while the JSON is on screen, so what was expanded or opened in the builder is still so on coming back -->
        <KeepAlive>
            <SchemaBuilder
                v-if="view === 'builder'"
                class="min-h-0"
                :schema="schema"
                :read-only="readOnly"
                :published="published"
                :published-version="latestPublished?.version"
                @edit-json="view = 'json'"
                @update:schema-text="schemaText = $event"
            />
        </KeepAlive>
        <JsonEditor v-show="view === 'json'" ref="jsonEditor" v-model="schemaText" v-model:problems="editorProblems" fit :markers="markers" :read-only="readOnly" />
        <!-- the notes take what they need, up to half the height, and the schema above has the rest -->
        <div class="schema-notes max-h-1/2 shrink-0" data-el="schema-notes">
            <label for="schema-version-notes" class="schema-notes__label">
                <DocumentTextIcon class="ff-icon" />
                Version notes
            </label>
            <textarea id="schema-version-notes" v-model="notes" class="schema-notes__input mt-2 w-full" rows="3" :disabled="readOnly" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { DocumentTextIcon, ExclamationCircleIcon, PlusIcon } from '@heroicons/vue/24/outline'
import { computed, ref, toRaw } from 'vue'

import SchemasEmptyIllustration from '../components/SchemasEmptyIllustration.vue'

import SchemaBuilder from './components/SchemaBuilder.vue'
import TabToolbar from './components/TabToolbar.vue'
import { parseSchema } from './components/builder'
import type { ReferenceProblem } from './components/referenceProblems'
import { type Schema, typeLabel } from './components/schemaTypes'

import EmptyState from '@/components/EmptyState.vue'
import JsonEditor from '@/components/JsonEditor.vue'
import ToggleButtonGroup from '@/components/elements/ToggleButtonGroup.vue'
import Alerts from '@/services/alerts.js'

import type { DataSchemaDraft, DataSchemaVersion } from '@/types'

defineOptions({ name: 'SchemaEditor' })

const props = defineProps<{
    draft: DataSchemaDraft | null
    latestPublished: DataSchemaVersion | null
    readOnly: boolean
    markers: ReferenceProblem[]
    problemCount: number
}>()

const emit = defineEmits<{ 'create-draft': [] }>()

const notes = defineModel<string>('notes', { required: true })
const schemaText = defineModel<string>('schemaText', { required: true })
const editorProblems = defineModel<number>('editorProblems', { required: true })

const views = [
    { title: 'Builder', value: 'builder' },
    { title: 'JSON', value: 'json' }
]
const view = ref('builder')
const jsonEditor = ref<InstanceType<typeof JsonEditor> | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const schema = computed(() => parseSchema(schemaText.value))
const published = computed(() => props.latestPublished ? toRaw(props.latestPublished.schema) as Schema : null)
const rootType = computed(() => schema.value ? typeLabel(schema.value) : '')

// Format and Import work through the editor, so they are no use when it failed to load
const canChangeText = computed(() => !props.readOnly && !jsonEditor.value?.loadFailed)

// navigator.clipboard only exists on HTTPS or localhost
const clipboardSupported = !!navigator.clipboard?.writeText

async function copy () {
    try {
        await navigator.clipboard.writeText(schemaText.value)
        Alerts.emit('Copied to Clipboard.', 'confirmation')
    } catch {
        Alerts.emit('Failed to copy to the clipboard.', 'warning')
    }
}

async function importFile (event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) jsonEditor.value?.replace(await file.text())
    input.value = ''
}
</script>

<style scoped lang="scss">
.schema-root-type {
    font-size: 0.875rem;
    color: var(--ff-color-text-subtle);

    .font-mono {
        color: var(--ff-color-text);
    }
}

.schema-notes {
    // a column that can be shorter than the notes, which then scroll under their label
    display: flex;
    flex-direction: column;
    min-height: 0;

    &__label {
        display: flex;
        align-items: center;
        gap: 0.375rem;
        margin: 0;
        font-size: 0.875rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--ff-color-text-subtle);

        .ff-icon {
            margin-left: 0;
        }
    }

    // a bare textarea has no background of its own and would take the page's: this is the one the platform's inputs have
    &__input {
        background-color: var(--ff-color-bg-app);
    }
}
</style>
