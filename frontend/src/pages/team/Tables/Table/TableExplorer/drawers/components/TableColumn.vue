<template>
    <div class="column grid grid-cols-24 gap-1 mb-2">
        <div class="col-section col-span-6">
            <ff-text-input
                v-model="localColumn.name"
                placeholder="Name"
                type="text"
            />
        </div>
        <div class="col-section col-span-6">
            <ff-combobox
                v-model="localColumn.type"
                :options="typeOptions"
                option-title-key="title"
                placeholder="Select Type"
            >
                <template #option="{ option }">
                    <div :title="option.title" class="ff-option-content" data-click-exclude="right-drawer">
                        <p class="clipped-overflow flex-nowrap flex justify-between items-center">
                            <span class="clipped-overflow">
                                {{ option.label }}
                            </span>
                            <span class="italic text-sm text-gray-400 clipped-overflow">
                                ({{ option.type }})
                            </span>
                        </p>
                    </div>
                </template>
            </ff-combobox>
        </div>
        <div class="col-section flex gap-1 col-span-6">
            <ff-checkbox v-model="localColumn.hasDefault" :disabled="cantHaveDefault" />
            <ff-text-input
                v-if="!hasPreDefinedDefaultValues"
                v-model="localColumn.default"
                :disabled="!localColumn.hasDefault"
                :error="errors.default"
                placeholder="Default Value"
                type="text"
            />
            <ff-combobox
                v-else-if="hasPreDefinedDefaultValues && allowsFreeFormPreDefinedValue"
                v-model="localColumn.default"
                :disabled="!localColumn.hasDefault"
                :options="predefinedDefaultValues[localColumn.type].values"
                :hasCustomValue="true"
                placeholder="Default Value"
                option-title-key="title"
            />
            <ff-listbox
                v-else
                v-model="localColumn.default"
                :disabled="!localColumn.hasDefault"
                :options="predefinedDefaultValues[localColumn.type].values"
                placeholder="Default Value"
                option-title-key="title"
            />
        </div>
        <div class="col-section col-span-3">
            <ff-checkbox v-model="localColumn.primaryKey" data-el="primary-key" />
        </div>
        <div class="col-section col-span-2">
            <ff-checkbox v-model="localColumn.nullable" :disabled="cantBeNull" data-el="nullable" />
        </div>
        <div class="col-section col-span-1 flex items-center justify-end">
            <span v-ff-tooltip:left="'Remove'" @click="$emit('remove')">
                <XMarkIcon class="ff-icon ff-icon-sm cursor-pointer text-gray-600" />
            </span>
        </div>
        <div v-if="primaryKeyDefaultWarning" class="col-span-full text-xs text-yellow-600" data-el="primary-key-default-warning">
            {{ primaryKeyDefaultWarning }}
        </div>
    </div>
</template>

<script>
import { XMarkIcon } from '@heroicons/vue/20/solid'
import { defineComponent } from 'vue'

import { getColumnTypeLabel } from '@/utils/tables/columnTypes.ts'

export default defineComponent({
    name: 'TableColumn',
    components: { XMarkIcon },
    props: {
        column: {
            type: Object,
            required: true
        }
    },
    emits: ['update:column', 'remove', 'primary-key'],
    data () {
        return {
            typeOptions: [
                {
                    label: getColumnTypeLabel('int8'),
                    type: 'int8',
                    value: 'bigint',
                    title: '[int8] signed eight-byte integer'
                },
                {
                    label: `Auto-increment ${getColumnTypeLabel('int8')}`,
                    type: 'serial8',
                    value: 'bigserial',
                    title: '[serial8] autoincrementing eight-byte integer'
                },
                {
                    label: getColumnTypeLabel('bool'),
                    type: 'boolean',
                    value: 'boolean',
                    title: 'logical Boolean (true/false)'
                },
                {
                    label: getColumnTypeLabel('date'),
                    type: 'date',
                    value: 'date',
                    title: 'calendar date (year, month, day)'
                },
                {
                    label: getColumnTypeLabel('timestamptz'),
                    type: 'timestamptz',
                    value: 'timestamptz',
                    title: 'date and time, including time zone'
                },
                {
                    label: getColumnTypeLabel('float4'),
                    type: 'float4',
                    value: 'real',
                    title: '[float4] single precision floating-point number (4 bytes)'
                },
                {
                    label: getColumnTypeLabel('float8'),
                    type: 'float8',
                    value: 'double precision',
                    title: '[double precision] double precision floating-point number (8 bytes)'
                },
                {
                    label: getColumnTypeLabel('text'),
                    type: 'text',
                    value: 'text',
                    title: 'variable-length character string'
                }
            ],
            typeOptionsMap: {
                varchar: {
                    placeholder: 'Max Length',
                    key: 'maxLength',
                    type: 'number'
                }
            },
            typeRestrictions: {
                bigserial: {
                    nullable: false,
                    default: false
                }
            },
            predefinedDefaultValues: {
                date: {
                    // Pick Today, or type a specific date
                    allowFreeForm: true,
                    values: [
                        {
                            label: 'CURRENT_DATE',
                            value: 'CURRENT_DATE',
                            title: 'Today'
                        }
                    ]
                },
                timestamptz: {
                    allowFreeForm: false,
                    values: [
                        {
                            label: 'NOW()',
                            value: 'NOW()',
                            title: 'Now'
                        }
                    ]
                }
            }
        }
    },
    computed: {
        localColumn: {
            get () {
                return this.column
            },
            set (value) {
                this.$emit('update:column', value)
            }
        },
        isNumericType () {
            return ['int', 'bigint', 'bigserial', 'real', 'float8'].includes(this.localColumn.type)
        },
        hasTypeOption () {
            return Object.prototype.hasOwnProperty.call(this.typeOptionsMap, this.localColumn.type)
        },
        errors () {
            const errors = {}

            if (this.hasTypeOption) {
                const optionValue = this.localColumn[this.typeOptionsMap[this.localColumn.type].key]
                const isValueNumeric = !isNaN(optionValue) && !isNaN(parseFloat(optionValue))
                const requiredType = this.typeOptionsMap[this.localColumn.type].type
                if (optionValue !== undefined) {
                    if (requiredType === 'number' && !isValueNumeric) {
                        errors[this.typeOptionsMap[this.localColumn.type].key] = 'Value must be numeric'
                    }
                    if (requiredType === 'string' && optionValue.length && isValueNumeric) {
                        errors[this.typeOptionsMap[this.localColumn.type].key] = 'Value must be a string'
                    }
                }
            }

            if (this.localColumn.hasDefault) {
                const value = this.localColumn.default
                const isEmptyString = typeof value === 'string' && value.length === 0

                if (!isEmptyString) {
                    const isValueNumeric = !isNaN(value) && !isNaN(parseFloat(value))
                    if (this.isNumericType && !isValueNumeric) {
                        errors.default = 'Value must be numeric'
                    }
                }
            }

            return errors
        },
        cantBeNull () {
            // a primary key column always holds a value
            if (this.localColumn.primaryKey) {
                return true
            }
            return Object.prototype.hasOwnProperty.call(this.typeRestrictions, this.localColumn.type) &&
                Object.prototype.hasOwnProperty.call(this.typeRestrictions[this.localColumn.type], 'nullable')
        },
        cantHaveDefault () {
            return Object.prototype.hasOwnProperty.call(this.typeRestrictions, this.localColumn.type) &&
                Object.prototype.hasOwnProperty.call(this.typeRestrictions[this.localColumn.type], 'default')
        },
        // a key column whose default repeats: fine for one row, a duplicate key for the next.
        // A typed value is the same every time and today's date is the same all day. Only the current time is left alone
        primaryKeyDefaultWarning () {
            const { primaryKey, hasDefault, default: value, type } = this.localColumn
            if (!primaryKey || !hasDefault || !value) {
                return null
            }
            const isPredefined = this.predefinedDefaultValues[type]?.values.some(option => option.value === value)
            if (!isPredefined) {
                return 'Every row needs its own primary key, so only one row will be able to use this default value.'
            }
            if (type === 'date') {
                return 'Every row needs its own primary key, so only one row a day will be able to use this default value.'
            }
            return null
        },
        hasPreDefinedDefaultValues () {
            return Object.prototype.hasOwnProperty.call(this.predefinedDefaultValues, this.localColumn.type)
        },
        allowsFreeFormPreDefinedValue () {
            return this.hasPreDefinedDefaultValues && this.predefinedDefaultValues[this.localColumn.type].allowFreeForm
        }
    },
    watch: {
        'localColumn.hasDefault' (newValue) {
            if (newValue === false) {
                this.localColumn.default = null
            }
        },
        'localColumn.primaryKey' (newValue) {
            if (newValue) {
                this.localColumn.nullable = false
                // lets the form take the key away from the column that had it
                this.$emit('primary-key')
            }
        },
        'localColumn.type' () {
            if (!this.isNumericType) {
                this.localColumn.unsigned = false
            }
            this.localColumn.default = null
            this.localColumn.hasDefault = false
            this.localColumn.nullable = false
        },
        errors: {
            deep: true,
            handler (newVal) {
                this.localColumn._errors_ = !!Object.keys(newVal).length
            }
        }
    },
    methods: {
        propertyHasError (name) {
            return Object.prototype.hasOwnProperty.call(this.errors, name)
        }
    }
})
</script>

<style lang="scss">
.column {
    .col-section {

        .ff-combobox, .ff-listbox {
            min-width: 10px; // resetting min-width
            max-width: 100%;
            width: 100%;
        }

        .ff-input {
            min-width: 10px;
        }

        .ff-checkbox {
            span {
                top: 8px;
            }
        }
    }
}
</style>
