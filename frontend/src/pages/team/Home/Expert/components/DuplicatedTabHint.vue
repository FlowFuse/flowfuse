<template>
    <p class="duplicated-tab-hint" data-el="expert-home-duplicated-tab-notice">
        This tab starts with a new chat. Chats can't be carried over to a new tab yet, your conversation is still open in the tab you came from.
    </p>
</template>

<script setup lang="ts">
defineOptions({ name: 'DuplicatedTabHint' })
</script>

<style scoped lang="scss">
.duplicated-tab-hint {
    align-self: center;
    flex: 0 0 auto;
    margin: 12px 0 0;
    font-size: 0.8125rem;
    text-align: center;
    color: var(--ff-color-text-subtle);
}
</style>
