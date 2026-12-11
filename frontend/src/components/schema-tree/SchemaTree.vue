<template>
    <section class="schema-tree">
        <div class="header flex gap-2">
            <ff-text-input
                v-model="filterTerm"
                class="ff-data-table--search"
                data-form="search"
                :placeholder="searchPlaceholder"
            >
                <template #icon><MagnifyingGlassIcon /></template>
            </ff-text-input>
            <slot name="actions" />
        </div>

        <div v-if="filteredGroups.length" class="list">
            <FfAccordion
                v-for="group in filteredGroups" :key="`${group.key}:${groupsKey}`"
                class="schema-group" :class="{ 'schema-group--only': hideHeading }" variant="bare" set-open
                :data-schema="group.key"
            >
                <template #label>
                    <span class="schema-name truncate" :title="group.label">{{ group.label }}</span>
                </template>
                <template #content>
                    <ul>
                        <li
                            v-for="item in group.items" :key="item.key"
                            :title="item.name"
                            class="item relative"
                            :class="{ active: item.active }"
                            @click="$emit('select', item)"
                        >
                            <span class="icon-toggle">
                                <component :is="group.icon || TableCellsIcon" class="ff-icon ff-icon-sm item-icon" />
                                <span class="item-action"><slot name="item-action" :item="item" /></span>
                            </span>
                            <span class="truncate">{{ item.name }}</span>
                        </li>
                    </ul>
                </template>
            </FfAccordion>
        </div>

        <div v-else-if="hasItems" class="empty-state">
            <p>{{ noMatchesText }}</p>
        </div>

        <div v-else class="empty-state flex gap-5">
            <slot name="empty" />
        </div>
    </section>
</template>

<script setup lang="ts">
import { MagnifyingGlassIcon, TableCellsIcon } from '@heroicons/vue/24/outline'
import { type Component, computed, ref } from 'vue'

import FfAccordion from '@/components/Accordion.vue'

/**
 * The searchable list of tables on the left of the Tables explorer, grouped under a heading per
 * group (a Postgres schema). The `item-action` slot replaces a table's icon on hover, on the rows it
 * renders something for. The page sets the width of the panel.
 */

export interface SchemaTreeItem {
    key: string
    name: string
    active?: boolean
    [key: string]: unknown
}

export interface SchemaTreeGroup {
    key: string
    label: string
    icon?: Component
    items: SchemaTreeItem[]
}

const props = withDefaults(defineProps<{
    groups: SchemaTreeGroup[]
    searchPlaceholder?: string
    // shown when the search matches nothing
    noMatchesText?: string
    // a single group gets no heading, where a heading over the whole list says nothing
    hideSingleHeading?: boolean
}>(), {
    searchPlaceholder: 'Search Tables',
    noMatchesText: 'No tables found matching your criteria!',
    hideSingleHeading: false
})

defineEmits<{ select: [item: SchemaTreeItem] }>()

const filterTerm = ref('')

const hasItems = computed(() => props.groups.some(group => group.items.length))

const filteredGroups = computed(() => {
    const term = filterTerm.value.toLowerCase()
    return props.groups
        .map(group => ({ ...group, items: group.items.filter(item => (item.name ?? '').toLowerCase().includes(term)) }))
        .filter(group => group.items.length)
})

const hideHeading = computed(() => props.hideSingleHeading && props.groups.filter(group => group.items.length).length === 1)

// The groups are made again, which opens them all, when a search starts or ends (so a closed group cannot
// hide a match) and when the heading comes or goes (so a closed group is not left with nothing to open it)
const groupsKey = computed(() => `${!!filterTerm.value}:${hideHeading.value}`)
</script>

<style scoped lang="scss">
.schema-tree {
    display: flex;
    flex-direction: column;

    .header {
        border-bottom: 1px solid var(--ff-color-border);
        padding-bottom: 15px;
        margin-bottom: 15px;

        .ff-data-table--search {
            min-width: 10px;
        }
    }

    .list {
        flex: 1;
        min-height: 0;
        overflow-y: auto;

        .schema-group {
            margin-bottom: 10px;

            :deep(.ff-accordion--button) {
                margin: 0;
                padding: 2px 12px;
            }

            :deep(.ff-accordion--content) {
                margin-top: 0;
            }

            .schema-name {
                font-size: 0.75rem;
            }

            &--only {
                margin-bottom: 0;

                :deep(.ff-accordion--button) {
                    display: none;
                }
            }
        }

        .item {
            display: flex;
            gap: 5px;
            padding: 0 12px;
            line-height: 2;
            align-items: center;
            transition: ease-in-out .3s;
            cursor: pointer;

            &:hover, &.active {
                color: var(--ff-color-focus);
                background-color: var(--ff-color-bg-surface-raised);
            }

            .icon-toggle {
                width: 24px;
                // a long table name is cut short rather than squeezing the icon
                flex-shrink: 0;

                .item-icon {
                    display: inline-block;
                }

                .item-action {
                    display: none;
                }
            }

            // a row the action slot renders nothing for keeps its icon
            &:hover .icon-toggle:has(> .item-action:not(:empty)) {
                .item-icon {
                    display: none;
                }

                .item-action {
                    display: inline-block;
                }
            }
        }
    }

    .empty-state {
        flex: 1;
        display: flex;
        flex-direction: column;
        text-align: center;
        justify-content: center;
        color: var(--ff-color-text-subtle);
        line-height: 1.6;

        :deep(.cta) {
            cursor: pointer;
            color: var(--ff-color-focus);
        }
    }
}
</style>
