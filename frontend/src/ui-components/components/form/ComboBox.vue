<template>
    <Combobox v-slot="{ open }"
              v-model="value"
              class="ff-combobox"
              data-el="combobox"
              :by="compareOptions"
              :disabled="disabled" nullable
              as="div"
    >
        <span v-if="syncOpenState(open)" class="hidden" />
        <div class="relative">
            <ComboboxInput
                ref="trigger"
                class="w-full bg-white ff-combobox-input"
                :class="[disabled ? 'cursor-not-allowed bg-gray-200 text-gray-500' : '']"
                :display-value="displayValue"
                :placeholder="placeholder"
                @input="query = $event.target.value"
                @focus="() => { $nextTick(() => { updateItemsPosition()}) }"
            />

            <ComboboxButton v-if="!disabled" class="absolute inset-y-0 right-0 flex items-center pr-2">
                <ChevronDownIcon class="h-5 w-5 text-gray-700 ff-icon" aria-hidden="true" />
            </ComboboxButton>

            <teleport to="body">
                <transition
                    leave-active-class="transition duration-100 ease-in"
                    leave-from-class="opacity-100"
                    leave-to-class="opacity-0"
                >
                    <ComboboxOptions
                        v-if="open && (filteredOptions.length || hasCustomValue)"
                        ref="menu-items"
                        class="fixed ff-options"
                        data-el="options"
                        :style="{
                            top: position.top + 'px',
                            left: position.left + 'px',
                            width: position.width + 'px'
                        }"
                    >
                        <ComboboxOption
                            v-if="hasCustomValue && customValue"
                            v-slot="{ active, selected }"
                            :value="customValue"
                            class="ff-option"
                        >
                            <slot name="option" :option="customValue" :selected="selected" :active="active">
                                <div class="ff-option-content" :class="{ selected, active }" data-click-exclude="right-drawer">
                                    {{ customValuePreLabel }} "{{ query }}"
                                </div>
                            </slot>
                        </ComboboxOption>
                        <ComboboxOption
                            v-for="option in filteredOptions"
                            v-slot="{ active, selected }"
                            :key="option[valueKey]"
                            :value="option"
                            :data-option="option[labelKey]"
                            class="ff-option"
                        >
                            <slot name="option" :option="option" :selected="selected" :active="active">
                                <div class="ff-option-content" :class="{ selected, active }" data-click-exclude="right-drawer">
                                    {{ option[labelKey] }}
                                </div>
                            </slot>
                        </ComboboxOption>
                    </ComboboxOptions>
                </transition>
            </teleport>
        </div>
    </Combobox>
</template>

<script>
import {
    Combobox,
    ComboboxButton,
    ComboboxInput,
    ComboboxOption,
    ComboboxOptions
} from '@headlessui/vue'
import { ChevronDownIcon } from '@heroicons/vue/20/solid'

import TeleportedMenuMixin from '../../../mixins/TeleportedMenuMixin.js'
import { debounce } from '../../../utils/eventHandling.js'

export default {
    name: 'ff-combobox',
    components: {
        Combobox,
        ComboboxInput,
        ComboboxButton,
        ComboboxOptions,
        ComboboxOption,
        ChevronDownIcon
    },
    mixins: [TeleportedMenuMixin],
    props: {
        modelValue: {
            required: false,
            default: null,
            type: [Boolean, Number, Object, String, null]
        },
        options: {
            type: Array,
            default: () => []
        },
        disabled: {
            type: Boolean,
            default: false
        },
        placeholder: {
            type: String,
            default: 'Please Select'
        },
        labelKey: {
            type: String,
            default: 'label'
        },
        valueKey: {
            type: String,
            default: 'value'
        },
        returnModel: {
            type: Boolean,
            default: false
        },
        extendSearchKeys: {
            // Additional keys to search through in the provided options, e.g. ['otherKey', 'other.nested.key'].
            // By default, the search is performed on the value of `this.labelKey`, which defaults to 'label'.
            type: Array,
            default: () => ([]),
            required: false
        },
        hasCustomValue: {
            required: false,
            type: Boolean,
            default: false
        },
        customValuePreLabel: {
            required: false,
            type: String,
            default: 'Create'
        },
        fetchRemoteOptions: {
            required: false,
            type: Function,
            default: null
        }
    },
    emits: ['update:modelValue'],
    data () {
        return {
            query: '',
            remoteOptions: []
        }
    },
    computed: {
        value: {
            get () {
                const option = this.localOptions.find(opt => {
                    if (Object.prototype.hasOwnProperty.call(opt, this.valueKey)) {
                        return opt[this.valueKey] === this.modelValue
                    }

                    return opt === this.modelValue
                })
                if (option) return option

                // a value that was typed in is none of the options, and is shown as it is
                if (this.hasCustomValue && this.modelValue !== null && this.modelValue !== undefined && this.modelValue !== '') {
                    return { [this.valueKey]: this.modelValue, [this.labelKey]: this.modelValue }
                }
                return undefined
            },
            set (val) {
                let payload = val?.[this.valueKey] ?? val

                if (this.returnModel) {
                    payload = { ...val }
                    delete payload.unavailable
                }

                this.$emit('update:modelValue', payload ?? null)
                // What was typed to find it is done with: left in place, it would be shown instead of what was picked.
                // Options fetched for what was typed stay as they are, as the one picked is among them.
                if (!this.fetchRemoteOptions) this.query = ''
            }
        },
        displayValue () {
            return (option) => option?.[this.labelKey] ?? option
        },
        filteredOptions () {
            // Convert primitive or mixed options into a consistent object format
            const normalize = opt => ({
                ...opt,
                [this.labelKey]: opt?.[this.labelKey] ?? opt,
                [this.valueKey]: opt?.[this.valueKey] ?? opt,
                unavailable: opt.unavailable || opt.disabled || false
            })

            const query = this.query?.toLowerCase()
            if (!query) return this.localOptions.map(normalize)

            // Helper function to retrieve a nested value from an object using a dot-separated path.
            // Parameters:
            // - obj: The object to traverse.
            // - path: A string representing the dot-separated keys (e.g., "key1.key2.key3").
            // Returns: The value at the specified path, or undefined if any key in the path is missing.
            const getNestedValue = (obj, path) => {
                return path.split('.').reduce((acc, key) => acc?.[key], obj)
            }

            return this.localOptions
                .filter(opt => {
                    const label = opt?.[this.labelKey]?.toString().toLowerCase() ?? opt.toString().toLowerCase()
                    if (label.includes(query)) return true

                    return this.extendSearchKeys.some(key => {
                        const val = getNestedValue(opt, key)
                        return typeof val === 'string' && val.toLowerCase().includes(query)
                    })
                })
                .map(normalize)
        },
        customValue () {
            // nothing to create when an option already goes by what was typed
            const noMatchingOptions = !this.filteredOptions.some(option => option[this.valueKey] === this.query || option[this.labelKey] === this.query)
            const hasQuery = this.query !== ''

            return (hasQuery && noMatchingOptions)
                ? { [this.valueKey]: this.query, [this.labelKey]: this.query }
                : null
        },
        localOptions () {
            return [...this.options, ...this.remoteOptions]
        }
    },
    watch: {
        query () {
            if (this.fetchRemoteOptions) {
                this.debouncedFetchRemoteOptions()
            }
        }
    },
    created () {
        this.debouncedFetchRemoteOptions = debounce(() => this.fetchRemoteOptions(this.query)
            .then(res => {
                this.remoteOptions = res
            })
            .catch(err => err),
        700)
    },
    methods: {
        compareOptions (modelValue, optionValue) {
            if (modelValue == null) return

            modelValue = modelValue?.[this.valueKey] ?? modelValue
            optionValue = optionValue?.[this.valueKey] ?? optionValue

            return modelValue === optionValue
        }
    }
}
</script>

<style lang="scss">
.ff-combobox {
    min-width: 200px;

    &[data-headlessui-state="open"] {
        input {
            border-bottom-left-radius: 0;
            border-bottom-right-radius: 0;
        }
    }

    .ff-combobox-input {
        padding: 5px 2.5rem 5px 10px;
        border: 1px solid var(--ff-color-border-strong);
        font-size: $ff-funit-md;
        line-height: 1.5;
        &:focus {
            border-color: var(--ff-color-border-strong);
            outline: none;
        }
    }

    .ff-options {
        background: var(--ff-color-bg-surface);
        box-shadow: 0 6px 9px 0 rgba(0, 0, 0, 0.22);
        max-height: 14rem;
        z-index: 100;
        overflow-y: auto;
        padding: 0;
        border-left: 1px solid var(--ff-color-border);
        border-right: 1px solid var(--ff-color-border);
        border-bottom: 1px solid var(--ff-color-border);
    }

    .ff-option {
        cursor: pointer;
        border-bottom: 1px solid var(--ff-color-border);

        &:last-of-type {
            border-bottom: none;
        }

        .ff-option-content {
            padding: $ff-unit-sm $ff-unit-md;
            border: 1px solid transparent;

            &.selected {
                background-color: var(--ff-color-bg-emphasis);
            }

            &.active {
                border: 1px solid var(--ff-color-accent-light);
            }

            &.selected.active {
                border-color: transparent;
            }
        }

        &:hover {
            background-color: var(--ff-color-bg-emphasis);
            .ff-option-content.active {
                border-color: transparent;
            }
        }
    }
}
</style>
