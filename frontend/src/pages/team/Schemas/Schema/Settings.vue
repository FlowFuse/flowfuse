<template>
    <form v-if="schema" class="max-w-2xl space-y-4" data-el="schema-settings" @submit.prevent>
        <FormHeading class="mt-0.5">Schema details</FormHeading>
        <FormRow v-model="name" data-form="schema-name" :type="editing ? 'text' : 'uneditable'" :error="error">Name</FormRow>
        <FormRow v-if="editing" data-form="schema-description">
            Description
            <template #description>Optional. Shown under the name in the list of schemas.</template>
            <template #input>
                <textarea v-model="description" class="ff-input ff-text-input w-full" style="height: auto" rows="3" />
            </template>
        </FormRow>
        <FormRow v-else :model-value="schema.description" data-form="schema-description" type="uneditable" value-empty-text="No description">Description</FormRow>
        <FormRow v-if="editing" v-model="groupId" data-form="schema-group" :options="groupOptions">Group</FormRow>
        <FormRow v-else :model-value="schema.group?.name" data-form="schema-group" type="uneditable" value-empty-text="No group">Group</FormRow>
        <div v-if="canEdit" class="flex gap-x-3" data-el="schema-settings-actions">
            <ff-button v-if="!editing" data-action="edit-schema-settings" @click="startEditing">Edit</ff-button>
            <template v-else>
                <ff-button kind="secondary" data-action="cancel-schema-settings" :disabled="saving" @click="stopEditing">Cancel</ff-button>
                <ff-button data-action="save-schema-settings" :disabled="!values.name || unchanged || saving" @click="save">Save</ff-button>
            </template>
        </div>
    </form>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'

import FormHeading from '@/components/FormHeading.vue'
import FormRow from '@/components/FormRow.vue'
import usePermissions from '@/composables/Permissions.js'
import { NAME_ERRORS } from '@/pages/team/Schemas/composables/schemaDialogs'
import Alerts from '@/services/alerts.js'
import { UNGROUPED, useDataFarmSchemasStore } from '@/stores/data-farm-schemas'
import type { DataSchemaGroup } from '@/types'

defineOptions({ name: 'SchemaSettings', inheritAttrs: false })

const schemasStore = useDataFarmSchemasStore()
const { activeSchema: schema } = storeToRefs(schemasStore)
const { hasPermission } = usePermissions()
const canEdit = computed(() => hasPermission('team:schema:edit'))

const editing = ref(false)
const name = ref('')
const description = ref('')
const groupId = ref(UNGROUPED)
const groups = ref<DataSchemaGroup[]>([])
const error = ref('')
const saving = ref(false)

function resetForm () {
    name.value = schema.value?.name ?? ''
    description.value = schema.value?.description ?? ''
    groupId.value = schema.value?.group?.id ?? UNGROUPED
    error.value = ''
}
watch(schema, resetForm, { immediate: true })
watch(name, () => { error.value = '' })

async function startEditing () {
    try {
        groups.value = await schemasStore.fetchGroups()
        editing.value = true
    } catch (err) {
        Alerts.emit(err.response?.data?.error || 'Failed to load the groups.', 'warning')
    }
}

function stopEditing () {
    editing.value = false
    resetForm()
}

const groupOptions = computed(() => [{ label: 'No group', value: UNGROUPED }, ...groups.value.map(group => ({ label: group.name, value: group.id }))])

const values = computed(() => ({ name: name.value.trim(), description: description.value.trim(), groupId: groupId.value === UNGROUPED ? '' : groupId.value }))
const unchanged = computed(() => !schema.value || (values.value.name === schema.value.name && values.value.description === (schema.value.description ?? '') && values.value.groupId === (schema.value.group?.id ?? '')))

async function save () {
    if (!schema.value) return
    saving.value = true
    try {
        const updated = await schemasStore.updateSchema(schema.value, values.value)
        editing.value = false
        Alerts.emit(`Schema ${updated.name} updated.`, 'confirmation')
    } catch (err) {
        const message = err.response?.data?.error || 'Failed to update the schema.'
        if (NAME_ERRORS.includes(err.response?.data?.code)) error.value = message
        else Alerts.emit(message, 'warning')
    } finally {
        saving.value = false
    }
}
</script>
