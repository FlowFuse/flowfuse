<template>
    <ff-dialog
        ref="dialog"
        header="Create Time-Series Database"
        confirm-label="Create"
        :close-on-confirm="false"
        :disable-primary="submitting"
        @confirm="confirm"
    >
        <form class="space-y-6 mt-2" @submit.prevent="confirm">
            <FormRow
                v-model="name"
                :error="error"
                data-form="database-name"
                container-class="max-w-full"
                placeholder="Time-series"
                maxlength="100"
            >
                Name
            </FormRow>
        </form>
    </ff-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'

import FormRow from '@/components/FormRow.vue'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

const timeseriesStore = useDataFarmTimeseriesStore()

const dialog = ref<{ show: () => void, close: () => void } | null>(null)
const name = ref('')
const error = ref('')
const submitting = ref(false)

function show () {
    name.value = ''
    error.value = ''
    dialog.value?.show()
}

async function confirm () {
    if (submitting.value) return
    submitting.value = true
    error.value = ''
    try {
        await timeseriesStore.createDatabase(name.value || undefined)
        dialog.value?.close()
    } catch (err) {
        error.value = (err as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Failed to create the database'
    } finally {
        submitting.value = false
    }
}

defineExpose({ show })
</script>
