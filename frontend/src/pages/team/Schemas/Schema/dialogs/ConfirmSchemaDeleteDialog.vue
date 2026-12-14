<template>
    <form class="space-y-4" data-el="delete-schema-dialog" @submit.prevent>
        <p>Are you sure you want to delete this schema and all of its versions? Once deleted, there is no going back.</p>
        <p>Name: <span class="font-bold" data-el="schema-name">{{ name }}</span></p>
        <p>Please type in the schema name to confirm.</p>
        <FormRow v-model="typed" placeholder="Schema Name" data-form="schema-name" />
    </form>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

import FormRow from '@/components/FormRow.vue'
import { useUxDialogStore } from '@/stores/ux-dialog.js'

defineOptions({ name: 'ConfirmSchemaDeleteDialog' })

const props = defineProps<{ name: string }>()

const dialogStore = useUxDialogStore()
const typed = ref('')

watch(typed, (value) => dialogStore.setDisablePrimary(value !== props.name), { immediate: true })
</script>
