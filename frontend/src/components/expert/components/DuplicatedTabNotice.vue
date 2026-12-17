<template>
    <div class="duplicated-tab-notice" data-el="expert-duplicated-tab-notice">
        <DocumentDuplicateIcon class="notice-icon" />
        <h3 class="notice-title">This tab starts with a new chat</h3>
        <p class="notice-text">
            Chats can't be carried over to a new tab yet. Your conversation is still open in the tab you came from.
        </p>
        <ff-button kind="secondary" data-action="start-new-chat" @click="dismissDuplicatedTabNotice">
            Start a new chat
        </ff-button>
    </div>
</template>

<script>
import { DocumentDuplicateIcon } from '@heroicons/vue/24/outline'
import { mapActions } from 'pinia'

import { useProductExpertStore } from '@/stores/product-expert.js'

export default {
    name: 'DuplicatedTabNotice',
    components: { DocumentDuplicateIcon },
    methods: {
        ...mapActions(useProductExpertStore, ['dismissDuplicatedTabNotice'])
    }
}
</script>

<style scoped lang="scss">
.duplicated-tab-notice {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 2rem;
    text-align: center;
    background: var(--ff-color-bg-app);

    .notice-icon {
        width: 3rem;
        height: 3rem;
        color: var(--ff-color-text-subtle);
        opacity: 0.6;
    }

    .notice-title {
        margin: 0;
        font-size: 1.125rem;
        font-weight: 600;
        color: var(--ff-color-text-deep);
    }

    .notice-text {
        margin: 0;
        max-width: 20rem;
        font-size: 0.875rem;
        line-height: 1.5;
        color: var(--ff-color-text-subtle);
    }
}
</style>
