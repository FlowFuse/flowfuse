<template>
    <div class="flex min-h-0 flex-1 flex-col gap-6" data-el="schema-version-view">
        <TabToolbar>
            <slot />
            <span class="font-medium" data-el="version-number">{{ version.version }}</span>
            <StatusBadge :status="status.status" :text="status.text" data-el="version-status" />
            <span class="version-view__published" data-el="version-published">{{ published }}</span>
            <template #tools>
                <ToggleButtonGroup v-model="view" :buttons="views" :uses-links="false" title="View" visually-hide-title data-el="version-view-toggle" />
                <ff-button v-if="clipboardSupported" kind="secondary" data-action="copy-json" @click="copy">Copy</ff-button>
            </template>
        </TabToolbar>
        <KeepAlive>
            <SchemaBuilder v-if="view === 'builder'" class="min-h-0" :schema="schema" :read-only="true" @edit-json="view = 'json'" />
        </KeepAlive>
        <JsonEditor v-if="view === 'json'" v-model="schemaText" :read-only="true" fit />
        <div v-if="version.notes" class="flex max-h-1/2 min-h-0 shrink-0 flex-col" data-el="version-notes">
            <p class="version-view__label shrink-0">
                <DocumentTextIcon class="ff-icon" />
                Version notes
            </p>
            <ff-well class="version-view__notes min-h-0 overflow-y-auto">{{ version.notes }}</ff-well>
        </div>
    </div>
</template>

<script setup lang="ts">
import { DocumentTextIcon } from '@heroicons/vue/24/outline'
import { computed, ref } from 'vue'

import SchemaBuilder from './SchemaBuilder.vue'
import TabToolbar from './TabToolbar.vue'
import { parseSchema } from './builder'

import JsonEditor from '@/components/JsonEditor.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import ToggleButtonGroup from '@/components/elements/ToggleButtonGroup.vue'
import Alerts from '@/services/alerts.js'
import type { DataSchemaVersion } from '@/types'
import daysSince from '@/utils/daysSince'

defineOptions({ name: 'VersionView' })

const props = defineProps<{ version: DataSchemaVersion }>()

const views = [
    { title: 'Builder', value: 'builder' },
    { title: 'JSON', value: 'json' }
]
const view = ref('builder')

const schemaText = computed({
    get: () => JSON.stringify(props.version.schema ?? {}, null, 2),
    set: () => {}
})
const schema = computed(() => parseSchema(schemaText.value))

const status = computed(() => props.version.status === 'deprecated'
    ? { status: 'warning', text: 'Deprecated' }
    : { status: 'success', text: 'Published' })

const published = computed(() => {
    const by = props.version.publishedBy ? ` by ${props.version.publishedBy.name}` : ''
    return `Published ${daysSince(props.version.publishedAt)}${by}`
})

const clipboardSupported = !!navigator.clipboard?.writeText

async function copy () {
    try {
        await navigator.clipboard.writeText(schemaText.value)
        Alerts.emit('Copied to Clipboard.', 'confirmation')
    } catch {
        Alerts.emit('Failed to copy to the clipboard.', 'warning')
    }
}
</script>

<style scoped lang="scss">
.version-view {
    &__published {
        color: var(--ff-color-text-subtle);
    }

    &__label {
        display: flex;
        align-items: center;
        gap: 0.375rem;
        margin: 0 0 0.5rem;
        font-size: 0.875rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--ff-color-text-subtle);

        .ff-icon {
            margin-left: 0;
        }
    }

    &__notes {
        white-space: pre-line;
    }
}
</style>
