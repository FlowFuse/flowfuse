<template>
    <div class="database-chooser">
        <transition name="page-fade" mode="out-in">
            <ff-loading v-if="loading" message="Loading..." />

            <div v-else class="flex flex-col gap-9" data-el="choose-database">
                <section class="flex gap-6 justify-center relative z-10 flex-wrap">
                    <h2>Choose which Database you'd like to get started with:</h2>
                </section>

                <section class="flex gap-6 justify-center relative z-10 flex-wrap">
                    <MediumTile
                        v-for="option in options"
                        :key="option.title"
                        :ribbon="option.ribbon"
                        :title="option.title"
                        :data-value="option.title"
                    >
                        <template #image>
                            <img alt="tile-image" class="w-36 m-auto" :src="option.image ?? defaultImage">
                        </template>
                        <template #content>
                            <ul>
                                <li v-for="line in option.content" :key="line" class="flex items-top gap-2">
                                    <CheckIcon class="ff-icon-sm" />
                                    {{ line }}
                                </li>
                            </ul>
                        </template>
                        <template #call-to-action>
                            <ff-button
                                class="w-full" data-el="select"
                                :kind="option.ribbon || options.length === 1 ? 'primary' : 'secondary'"
                                :to="option.to"
                                @click="option.handler?.()"
                            >
                                Select
                            </ff-button>
                        </template>
                    </MediumTile>
                </section>

                <section class="actions flex items-center justify-center">
                    <ff-button kind="tertiary" data-el="page-back" @click="$router.back()">
                        Back
                    </ff-button>
                </section>
            </div>
        </transition>
    </div>
</template>

<script setup lang="ts">
import { CheckIcon } from '@heroicons/vue/24/outline'
import type { RouteLocationRaw } from 'vue-router'

import MediumTile from '@/components/tiles/MediumTile.vue'
import defaultImage from '@/images/empty-states/team-tables.png'

export interface DatabaseOption {
    title: string
    content: string[]
    ribbon?: string
    image?: string
    to?: RouteLocationRaw
    handler?: () => void
}

defineProps<{
    options: DatabaseOption[]
    loading?: boolean
}>()
</script>

<style scoped lang="scss">
.database-chooser {
    height: 100%;
}
</style>
