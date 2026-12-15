<template>
    <Teleport to="body">
        <div
            ref="container"
            class="ff-dialog-container"
            :class="'ff-dialog-container--' + (open ? 'open' : 'closed')"
            data-click-exclude="right-drawer"
            v-bind="$attrs"
        >
            <div class="ff-dialog-box" :class="boxClass">
                <div class="ff-dialog-header" :class="{ 'ff-dialog-header--light': headerVariant === 'light' }">
                    <slot name="header">
                        {{ header }}
                        <span v-if="subHeader" class="ff-dialog-subheader">{{ subHeader }}</span>
                    </slot>
                </div>
                <div ref="content" class="ff-dialog-content" :class="[contentClass, { 'ff-dialog-content--loading': loading }]">
                    <!-- the content stays mounted under the loader, so a form keeps what was typed -->
                    <ff-loader v-if="loading" :message="loadingMessage" />
                    <slot></slot>
                </div>
                <div v-if="showActions" class="ff-dialog-actions">
                    <slot name="actions">
                        <ff-button v-if="canBeCanceled" kind="secondary" data-action="dialog-cancel" @click="cancel()">{{ cancelLabel }}</ff-button>
                        <ff-button :kind="kind" data-action="dialog-confirm" :disabled="disablePrimary || loading" @click="confirm()">{{ confirmLabel }}</ff-button>
                    </slot>
                </div>
            </div>
        </div>
    </Teleport>
</template>

<script>
export default {
    name: 'ff-dialog',
    inheritAttrs: false,
    props: {
        header: {
            type: String,
            default: 'Dialog Box'
        },
        subHeader: {
            type: String,
            default: ''
        },
        confirmLabel: {
            type: String,
            default: 'Confirm'
        },
        cancelLabel: {
            type: String,
            default: 'Cancel'
        },
        disablePrimary: {
            type: Boolean,
            default: false
        },
        // replaces the body with a loader while the dialog prepares or carries out its work
        loading: {
            type: Boolean,
            default: false
        },
        loadingMessage: {
            type: String,
            default: null
        },
        kind: {
            type: String,
            default: 'primary'
        },
        closeOnConfirm: {
            type: Boolean,
            default: true
        },
        boxClass: {
            type: String,
            default: ''
        },
        contentClass: {
            type: String,
            default: ''
        },
        canBeCanceled: {
            type: Boolean,
            default: true
        },
        notices: {
            type: Array,
            default: () => []
        },
        headerVariant: {
            type: String,
            default: 'default',
            validator: (v) => ['default', 'light'].includes(v)
        },
        showActions: {
            type: Boolean,
            default: true
        }
    },
    emits: ['cancel', 'confirm'],
    data () {
        return {
            open: false
        }
    },
    computed: {
        isOpen () {
            return this.open
        }
    },
    watch: {
        open: function () {
            this.$refs.container.scrollTop = 0
        }
    },
    methods: {
        show () {
            this.open = true
        },
        close () {
            this.open = false
        },
        cancel () {
            this.close()
            this.$emit('cancel')
        },
        confirm () {
            if (this.closeOnConfirm) {
                this.close()
            }
            this.$emit('confirm')
        }
    }
}
</script>
