<template>
    <div class="flex flex-col gap-3" data-el="delete-field-dialog">
        <template v-if="nested.length">
            <p>This removes {{ name }} and the {{ nested.length }} {{ nested.length === 1 ? 'field' : 'fields' }} inside it from the draft:</p>
            <ul class="delete-field-dialog__list font-mono text-sm">
                <li v-for="line in capped(nested)" :key="line">{{ line }}</li>
            </ul>
        </template>
        <p v-else>This removes {{ name }} from the draft.</p>
        <template v-if="references.length">
            <p>{{ references.length === 1 ? 'A $ref points' : `${references.length} $refs point` }} to it, and will point nowhere until {{ references.length === 1 ? 'it is' : 'they are' }} changed in the JSON:</p>
            <ul class="delete-field-dialog__list font-mono text-sm">
                <li v-for="line in capped(references)" :key="line">{{ line }}</li>
            </ul>
        </template>
        <p v-if="requiredIn">{{ name }} is also removed from the required list of {{ requiredIn }}.</p>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    name: string
    nested: string[]
    references: string[]
    requiredIn: string | null
}>()

const SHOWN = 10

function capped (lines: string[]): string[] {
    return lines.length > SHOWN ? [...lines.slice(0, SHOWN), `and ${lines.length - SHOWN} more`] : lines
}
</script>

<style scoped lang="scss">
.delete-field-dialog__list {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    padding-left: 0.75rem;
    border-left: 2px solid var(--ff-color-border-strong);
    color: var(--ff-color-text-subtle);
}
</style>
