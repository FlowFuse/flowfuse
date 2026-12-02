<template>
    <div class="ff-tag-input" :class="{'ff-tag-input--disabled': disabled, 'ff-tag-input--error': problem}">
        <div class="ff-tag-input__field">
            <span
                v-for="(value, index) in modelValue"
                :key="value"
                class="ff-tag-input__tag"
                :class="{'ff-tag-input__tag--noted': note?.(value)}"
                :title="note?.(value) || null"
            >
                {{ value }}
                <span v-if="note?.(value)" class="sr-only">({{ note(value) }})</span>
                <button type="button" :aria-label="`Remove ${value}`" :disabled="disabled" @click="remove(index)">
                    <XMarkIcon class="ff-icon-sm" />
                </button>
            </span>
            <input
                ref="input"
                v-model="pending"
                type="text"
                :aria-label="ariaLabel"
                :aria-invalid="!!problem"
                :placeholder="placeholder"
                :disabled="disabled"
                @keydown="onKeydown"
            >
        </div>
        <p v-if="problem" class="ff-tag-input__problem" role="alert">{{ problem }}</p>
    </div>
</template>

<script>
import { XMarkIcon } from '@heroicons/vue/20/solid'

export default {
    name: 'ff-tag-input',
    components: { XMarkIcon },
    props: {
        modelValue: {
            type: Array,
            default: () => []
        },
        ariaLabel: {
            type: String,
            default: null
        },
        placeholder: {
            type: String,
            default: null
        },
        disabled: {
            type: Boolean,
            default: false
        },
        // Why a typed value can't be added, or '' when it can. Called with the value and the values already added.
        validate: {
            type: Function,
            default: null
        },
        // A note on a value that is in the list but needs attention, or ''. The tag is muted and shows it on hover.
        note: {
            type: Function,
            default: null
        }
    },
    emits: ['update:modelValue'],
    data () {
        return {
            pending: '',
            problem: ''
        }
    },
    watch: {
        pending () {
            this.problem = ''
        }
    },
    methods: {
        // Adds what is typed. Called by the parent too, so a value typed but not yet entered isn't lost. A value that
        // can't be added stays in the input with the reason under it, and false is returned.
        commit () {
            const value = this.pending.trim()
            if (!value) {
                this.pending = ''
                return true
            }
            const problem = this.modelValue.includes(value) ? 'Already added.' : this.validate?.(value, this.modelValue) ?? ''
            if (problem) {
                this.problem = problem
                return false
            }
            this.pending = ''
            this.$emit('update:modelValue', [...this.modelValue, value])
            return true
        },
        remove (index) {
            this.$emit('update:modelValue', this.modelValue.filter((_, position) => position !== index))
        },
        onKeydown (event) {
            if (event.key === 'Enter') {
                event.preventDefault()
                this.commit()
            } else if (event.key === 'Backspace' && !this.pending && this.modelValue.length) {
                this.remove(this.modelValue.length - 1)
            }
        },
        focus () {
            this.$refs.input?.focus()
        }
    }
}
</script>
