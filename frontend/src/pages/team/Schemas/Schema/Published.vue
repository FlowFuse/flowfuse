<template>
    <VersionView v-if="latestPublished" :version="latestPublished" data-el="schema-published" />
    <EmptyState v-else data-el="published-empty">
        <template #img>
            <SchemasEmptyIllustration />
        </template>
        <template #header>Nothing published yet</template>
        <template #message>
            <p>Publish a draft to make this schema available to your flows.</p>
        </template>
        <template v-if="draft" #actions>
            <ff-button data-action="open-draft" :to="{ name: 'team-schema-draft' }">Open draft</ff-button>
        </template>
        <template v-else-if="!readOnly" #actions>
            <ff-button data-action="create-draft" @click="emit('create-draft')">
                <template #icon-left><PlusIcon /></template>
                Create draft
            </ff-button>
        </template>
    </EmptyState>
</template>

<script setup lang="ts">
import { PlusIcon } from '@heroicons/vue/24/outline'

import VersionView from './components/VersionView.vue'

import EmptyState from '@/components/EmptyState.vue'
import SchemasEmptyIllustration from '@/pages/team/Schemas/components/SchemasEmptyIllustration.vue'
import type { DataSchemaDraft, DataSchemaVersion } from '@/types'

defineOptions({ name: 'SchemaPublished', inheritAttrs: false })

defineProps<{
    draft: DataSchemaDraft | null
    latestPublished: DataSchemaVersion | null
    readOnly: boolean
}>()

const emit = defineEmits<{ 'create-draft': [] }>()
</script>
