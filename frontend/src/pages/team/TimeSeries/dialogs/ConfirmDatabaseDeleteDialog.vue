<template>
    <form class="space-y-4" data-el="delete-database-dialog" @submit.prevent>
        <p>Are you sure you want to delete this database and all of its data? Once deleted, there is no going back.</p>
        <p>Name: <span class="font-bold" data-el="database-name">{{ name }}</span></p>
        <p>Please type in the database name to confirm.</p>
        <FormRow v-model="typed" placeholder="Database Name" data-form="confirm-database-name" />
    </form>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

import FormRow from '@/components/FormRow.vue'
import { useUxDialogStore } from '@/stores/ux-dialog.js'

defineOptions({ name: 'ConfirmDatabaseDeleteDialog' })

const props = defineProps<{ name: string }>()

const dialogStore = useUxDialogStore()
const typed = ref('')

watch(typed, (value) => dialogStore.setDisablePrimary(value !== props.name), { immediate: true })
</script>
