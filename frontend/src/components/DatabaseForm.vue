<template>
    <section class="database-form" data-form="database-form">
        <div class="max-w-lg">
            <form class="flex gap-9 flex-wrap" @submit.prevent="onSubmit">
                <section class="database space-y-3 max-w-lg min-w-min flex-1">
                    <h6 class="mb-5 pb-2 title">Database</h6>
                    <FormRow
                        v-model="name"
                        :error="nameError"
                        type="input"
                        name="name"
                        class="name"
                        container-class="max-w"
                        data-input="name"
                        maxlength="100"
                    >
                        Name
                    </FormRow>
                </section>
            </form>
            <p v-if="error" class="mt-6 text-red-400 text-sm" data-el="form-error">{{ error }}</p>
            <div class="my-6 flex gap-3 justify-end max-w-full lg:max-w-3xl">
                <ff-button kind="tertiary" data-action="back" @click="$router.back()">
                    Cancel
                </ff-button>
                <ff-button kind="secondary" data-action="submit" :disabled="!canSubmit" @click="onSubmit">
                    Submit
                </ff-button>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import FormRow from '@/components/FormRow.vue'

const props = defineProps<{
    nameRequired?: boolean
    error?: string
    submitting?: boolean
}>()

const emit = defineEmits<{
    submit: [payload: { name: string }]
}>()

const name = ref('')

const nameError = computed(() => props.nameRequired && !name.value ? 'Name is mandatory' : '')
const canSubmit = computed(() => !nameError.value && !props.submitting)

function onSubmit () {
    if (canSubmit.value) emit('submit', { name: name.value })
}
</script>

<style scoped lang="scss">
.database-form .database .title {
    border-bottom: 1px solid var(--ff-color-border);
}
</style>
