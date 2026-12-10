<template>
    <form class="space-y-4" data-el="schema-details-dialog" @submit.prevent>
        <FormRow v-model="name" data-form="schema-name" :error="error">Name</FormRow>
        <FormRow data-form="schema-description">
            Description
            <template #description>Optional. Shown under the name in the list of schemas.</template>
            <template #input>
                <textarea v-model="description" class="w-full" rows="3" />
            </template>
        </FormRow>
        <FormRow v-if="groups.length || canCreateGroup" data-form="schema-group">
            Group
            <template v-if="canCreateGroup" #description>Optional. Pick a group, or type a name to create one.</template>
            <template #input>
                <ff-combobox v-model="groupId" class="w-full" :options="groupOptions" :has-custom-value="canCreateGroup" custom-value-pre-label="Create group" />
            </template>
        </FormRow>
    </form>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import FormRow from '@/components/FormRow.vue'
import { UNGROUPED } from '@/stores/data-farm-schemas'
import { useUxDialogStore } from '@/stores/ux-dialog.js'
import type { DataSchemaGroup, DataSchemaSummary } from '@/types'

defineOptions({ name: 'SchemaDetailsDialog' })

// The name, description and group of a new schema, or of an existing one when `schema` is given.
// Shown inside the platform dialog, which owns the header and the buttons
const props = defineProps<{
    error: string
    busy: boolean
    groups: DataSchemaGroup[]
    schema?: Pick<DataSchemaSummary, 'name' | 'description' | 'group'>
    // lets a name that is not one of `groups` be typed in, to have that group created with the schema
    canCreateGroup?: boolean
}>()

const emit = defineEmits<{
    change: [{ name: string, description: string, groupId: string, groupName?: string }]
}>()

const dialogStore = useUxDialogStore()
const name = ref(props.schema?.name ?? '')
const description = ref(props.schema?.description ?? '')
const groupId = ref(props.schema?.group?.id ?? UNGROUPED)
const groupOptions = computed(() => [{ label: 'No group', value: UNGROUPED }, ...props.groups.map(group => ({ label: group.name, value: group.id }))])

// What was picked is one of the groups, no group, or a name typed in for a new one. A typed name that a group
// already has is that group.
const group = computed<{ groupId: string, groupName?: string }>(() => {
    const picked = groupId.value
    if (!picked || picked === UNGROUPED) return { groupId: '' }
    if (props.groups.some(entry => entry.id === picked)) return { groupId: picked }
    const typed = picked.trim()
    const existing = props.groups.find(entry => entry.name === typed)
    if (existing) return { groupId: existing.id }
    return typed ? { groupId: '', groupName: typed } : { groupId: '' }
})

const values = computed(() => ({ name: name.value.trim(), description: description.value.trim(), ...group.value }))
// an existing schema can only be saved once something about it has changed
const unchanged = computed(() => !!props.schema && values.value.name === props.schema.name && values.value.description === props.schema.description && values.value.groupId === (props.schema.group?.id ?? ''))

watch(values, (value) => emit('change', value))
watch(() => !values.value.name || unchanged.value || props.busy, (disabled) => dialogStore.setDisablePrimary(disabled), { immediate: true })
</script>
