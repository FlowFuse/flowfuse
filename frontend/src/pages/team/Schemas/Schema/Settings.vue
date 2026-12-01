<template>
    <div v-if="schema" class="max-w-2xl space-y-6">
        <form class="space-y-4" data-el="schema-settings" @submit.prevent>
            <FormHeading class="mt-0.5">Schema details</FormHeading>
            <FormRow v-model="name" data-form="schema-name" :type="editing ? 'text' : 'uneditable'" :error="error">Name</FormRow>
            <FormRow v-if="editing" id="schema-description" data-form="schema-description">
                Description
                <template #description>Optional. Shown under the name in the list of schemas.</template>
                <template #input>
                    <textarea id="schema-description" v-model="description" class="ff-input ff-text-input w-full" style="height: auto" rows="3" />
                </template>
            </FormRow>
            <FormRow v-else :model-value="schema.description" data-form="schema-description" type="uneditable" value-empty-text="No description">Description</FormRow>
            <FormRow v-if="editing" data-form="schema-group">
                Group
                <template #input>
                    <ff-combobox v-model="groupId" class="w-full" :options="groupOptions" />
                </template>
            </FormRow>
            <FormRow v-else :model-value="schema.group?.name" data-form="schema-group" type="uneditable" value-empty-text="No group">Group</FormRow>
            <div v-if="canEdit" class="flex gap-x-3" data-el="schema-settings-actions">
                <ff-button v-if="!editing" data-action="edit-schema-settings" @click="startEditing">Edit</ff-button>
                <template v-else>
                    <ff-button kind="secondary" data-action="cancel-schema-settings" :disabled="saving" @click="stopEditing">Cancel</ff-button>
                    <ff-button data-action="save-schema-settings" :disabled="!values.name || unchanged || saving" @click="save">Save</ff-button>
                </template>
            </div>
        </form>
        <section v-if="canDelete" data-el="schema-delete">
            <FormHeading class="text-red-700">Delete schema</FormHeading>
            <div class="flex flex-col space-y-4 lg:flex-row lg:items-center lg:space-y-0">
                <div class="grow">
                    <div class="max-w-sm pr-2">Deleting the schema removes it and all of its versions. This cannot be undone.</div>
                </div>
                <div class="min-w-fit shrink-0">
                    <ff-button kind="danger" data-action="delete-schema" @click="confirmDelete">Delete schema</ff-button>
                </div>
            </div>
        </section>
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, markRaw, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import ConfirmSchemaDeleteDialog from './dialogs/ConfirmSchemaDeleteDialog.vue'

import FormHeading from '@/components/FormHeading.vue'
import FormRow from '@/components/FormRow.vue'
import usePermissions from '@/composables/Permissions.js'
import { NAME_ERRORS } from '@/pages/team/Schemas/composables/schemaDialogs'
import Alerts from '@/services/alerts.js'
import Dialog from '@/services/dialog.js'
import { useContextStore } from '@/stores/context.js'
import { UNGROUPED, useDataFarmSchemasStore } from '@/stores/data-farm-schemas'
import type { DataSchemaGroup } from '@/types'

defineOptions({ name: 'SchemaSettings', inheritAttrs: false })

const schemasStore = useDataFarmSchemasStore()
const { activeSchema: schema } = storeToRefs(schemasStore)
const { hasPermission } = usePermissions()
const canEdit = computed(() => hasPermission('team:schema:edit'))
const canDelete = computed(() => hasPermission('team:schema:delete'))
const router = useRouter()
const { team } = storeToRefs(useContextStore())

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

function confirmDelete () {
    const current = schema.value!
    Dialog.show({
        header: `Delete schema: '${current.name}'`,
        kind: 'danger',
        confirmLabel: 'Delete',
        disablePrimary: true,
        is: {
            component: markRaw(ConfirmSchemaDeleteDialog),
            payload: { name: current.name }
        }
    }, async () => {
        try {
            await schemasStore.deleteSchema(current.id)
            Alerts.emit(`Schema ${current.name} deleted.`, 'confirmation')
            router.push({ name: 'team-schemas', params: { team_slug: team.value?.slug } })
        } catch (err) {
            if (err.response?.data?.code === 'not_found') {
                Alerts.emit(`Schema ${current.name} does not exist.`, 'warning')
                schemasStore.reset()
                router.push({ name: 'team-schemas', params: { team_slug: team.value?.slug } })
                return
            }
            Alerts.emit(err.response?.data?.error || 'Failed to delete the schema.', 'warning')
        }
    })
}
</script>
