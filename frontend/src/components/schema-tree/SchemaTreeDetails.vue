<template>
    <dl class="schema-tree-details">
        <template v-for="detail in details" :key="detail.label">
            <dt>{{ detail.label }}</dt>
            <dd :title="detail.title ?? detail.value">{{ detail.value }}</dd>
        </template>
    </dl>
</template>

<script setup lang="ts">
/** Label and value pairs under a table or a column in the schema tree */

export interface SchemaTreeDetail {
    label: string
    value: string
    // shown on hover in place of the value, such as the full expression a value shortens
    title?: string
}

defineProps<{ details: SchemaTreeDetail[] }>()
</script>

<style scoped lang="scss">
.schema-tree-details {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 12px;
    padding: 4px 12px 8px 36px;
    font-size: 0.8125rem;

    dt {
        color: var(--ff-color-text-subtle);
    }

    dd {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
}
</style>
