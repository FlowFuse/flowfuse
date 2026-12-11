<template>
    <div v-if="database" class="max-w-2xl space-y-6" data-el="timeseries-settings">
        <form class="space-y-4" @submit.prevent>
            <FormHeading class="mt-0.5">Database details</FormHeading>
            <FormRow v-model="name" data-form="database-name" :type="editing ? 'text' : 'uneditable'" :error="error" maxlength="100">Name</FormRow>
            <div v-if="canEdit" class="flex gap-x-3">
                <ff-button v-if="!editing" data-action="edit-database-settings" @click="editing = true">Edit</ff-button>
                <template v-else>
                    <ff-button kind="secondary" data-action="cancel-database-settings" :disabled="saving" @click="stopEditing">Cancel</ff-button>
                    <ff-button data-action="save-database-settings" :disabled="!name.trim() || unchanged || saving" @click="save">Save</ff-button>
                </template>
            </div>
        </form>
        <section v-if="canDelete" data-el="timeseries-delete">
            <FormHeading class="text-red-700">Delete database</FormHeading>
            <div class="flex flex-col space-y-4 lg:flex-row lg:items-center lg:space-y-0">
                <div class="grow">
                    <div class="max-w-sm pr-2">Deleting the database removes it and all of its data. This cannot be undone.</div>
                </div>
                <div class="min-w-fit shrink-0">
                    <ff-button kind="danger" data-action="delete-database" @click="confirmDelete">Delete database</ff-button>
                </div>
            </div>
        </section>
    </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, markRaw, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import ConfirmDatabaseDeleteDialog from './dialogs/ConfirmDatabaseDeleteDialog.vue'

import FormHeading from '@/components/FormHeading.vue'
import FormRow from '@/components/FormRow.vue'
import usePermissions from '@/composables/Permissions.js'
import Alerts from '@/services/alerts.js'
import Dialog from '@/services/dialog.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

defineOptions({ name: 'TimeSeriesSettings' })

const timeseriesStore = useDataFarmTimeseriesStore()
const router = useRouter()
const { database } = storeToRefs(timeseriesStore)
const { hasPermission } = usePermissions()

const deleting = computed(() => database.value?.state === 'deleting')
const canEdit = computed(() => hasPermission('team:timeseries:edit') && !deleting.value)
const canDelete = computed(() => hasPermission('team:timeseries:delete') && !deleting.value)

const editing = ref(false)
const name = ref('')
const error = ref('')
const saving = ref(false)

function resetForm () {
    name.value = database.value?.name ?? ''
    error.value = ''
}
watch(() => database.value?.name, resetForm, { immediate: true })
watch(name, () => { error.value = '' })

const unchanged = computed(() => name.value.trim() === database.value?.name)

function stopEditing () {
    editing.value = false
    resetForm()
}

async function save () {
    const newName = name.value.trim()
    saving.value = true
    try {
        await timeseriesStore.renameDatabase(newName)
        editing.value = false
        Alerts.emit(`Database ${newName} updated.`, 'confirmation')
    } catch (err) {
        error.value = err.response?.data?.error || 'Failed to rename the database.'
    } finally {
        saving.value = false
    }
}

function confirmDelete () {
    const current = database.value!
    Dialog.show({
        header: `Delete database: '${current.name}'`,
        kind: 'danger',
        confirmLabel: 'Delete',
        disablePrimary: true,
        is: {
            component: markRaw(ConfirmDatabaseDeleteDialog),
            payload: { name: current.name }
        }
    }, async () => {
        try {
            await timeseriesStore.deleteDatabase()
            router.push({ name: 'team-timeseries-overview' })
        } catch (err) {
            Alerts.emit(err.response?.data?.error || 'Failed to delete the database.', 'warning')
        }
    })
}
</script>
