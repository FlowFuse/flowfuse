<template>
    <FfAccordion v-if="details?.length" class="schema-tree-node" variant="bare" :data-column="name">
        <template #label>
            <span class="column" :title="`${name} (${type})`">
                <component :is="icon" class="ff-icon ff-icon-sm" />
                <span class="name truncate">{{ name }}</span>
                <span class="type">({{ type }})</span>
            </span>
        </template>
        <template #content>
            <SchemaTreeDetails :details="details" />
        </template>
    </FfAccordion>
    <div v-else class="column leaf" :title="`${name} (${type})`" :data-column="name">
        <component :is="icon" class="ff-icon ff-icon-sm" />
        <span class="name truncate">{{ name }}</span>
        <span class="type">({{ type }})</span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import SchemaTreeDetails, { type SchemaTreeDetail } from './SchemaTreeDetails.vue'
import { columnKindIcons } from './columnKindIcons'

import FfAccordion from '@/components/Accordion.vue'
import type { ColumnKind } from '@/utils/tables/columnTypes'

/** One column of a table in the schema tree. A column with details opens to show them */
const props = withDefaults(defineProps<{
    name: string
    // the type as it is shown, such as "Whole Number"
    type: string
    kind: ColumnKind
    details?: SchemaTreeDetail[] | null
}>(), {
    details: null
})

const icon = computed(() => columnKindIcons[props.kind])
</script>

<style scoped lang="scss">
.column {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    line-height: 2;
    font-size: 0.875rem;
    color: var(--ff-color-text);

    .ff-icon {
        flex-shrink: 0;
        margin-left: 0;
    }

    // the name keeps its width while it fits, and the type takes what is left and is cut short there,
    // the full type shows on hover
    .type {
        flex: 1 1 0;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--ff-color-text-subtle);
    }
}

.leaf {
    // leaves room for the chevron the columns with details have, so every column icon lines up
    padding: 0 12px 0 32px;
}
</style>
