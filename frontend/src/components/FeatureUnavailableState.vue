<template>
    <div class="banner-wrapper">
        <FeatureUnavailable v-if="!enabledForPlatform" />
        <FeatureUnavailableToTeam v-else-if="!enabledForTeam" />
    </div>

    <EmptyState>
        <template #img>
            <img alt="empty-state-logo" :src="image">
        </template>
        <template #header>{{ title }}</template>
        <template #message>
            <p>
                This feature is not supported for your Team Tier or in your Platform settings. Explore upgrade options to enable it.
            </p>
        </template>
    </EmptyState>
</template>

<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import FeatureUnavailable from '@/components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '@/components/banners/FeatureUnavailableToTeam.vue'

defineProps<{
    enabledForPlatform: boolean
    enabledForTeam: boolean
    title: string
    image: string
}>()
</script>
