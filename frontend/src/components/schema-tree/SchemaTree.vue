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
                        <li v-for="item in group.items" :key="item.key">
                            <FfAccordion
                                class="tree-item" variant="bare" :set-open="openItems.has(itemKey(group, item))"
                                @state-changed="open => onItemToggled(group, item, open)"
                            >
                                <template #label>
                                    <!-- the row selects the table, and only the chevron opens or closes it -->
                                    <div
                                        :title="item.name"
                                        class="item relative"
                                        :class="{ active: item.active }"
                                        @click.stop="$emit('select', item)"
                                    >
                                        <span class="icon-toggle">
                                            <component :is="group.icon || TableCellsIcon" class="ff-icon ff-icon-sm item-icon" />
                                            <span class="item-action"><slot name="item-action" :item="item" /></span>
                                        </span>
                                        <span class="truncate">{{ item.name }}</span>
                                    </div>
                                </template>
                                <template #content>
                                    <div class="item-content">
                                        <slot name="item-content" :item="item" />
                                    </div>
                                </template>
                            </FfAccordion>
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
import { type Component, computed, ref, watch } from 'vue'

import FfAccordion from '@/components/Accordion.vue'

/**
 * The searchable list of tables on the left of the Tables explorer, grouped under a heading per
 * group (a Postgres schema). A table opens to show the `item-content` slot, such as its columns,
 * and the `item-action` slot replaces its icon on hover, on the rows it renders something for.
 * The page sets the width of the panel.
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

const emit = defineEmits<{
    select: [item: SchemaTreeItem]
    // a table is open, so its columns can be read. Sent again, with `again` set, for the open tables when
    // the groups change, as the tables may have been read again without their columns
    open: [item: SchemaTreeItem, again: boolean]
}>()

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

// the open tables are kept here, so they stay open when a search or a new heading makes the groups again
const openItems = ref(new Set<string>())

function itemKey (group: SchemaTreeGroup, item: SchemaTreeItem) {
    return `${group.key}/${item.key}`
}

function onItemToggled (group: SchemaTreeGroup, item: SchemaTreeItem, open: boolean) {
    if (open) {
        openItems.value.add(itemKey(group, item))
        emit('open', item, false)
    } else {
        openItems.value.delete(itemKey(group, item))
    }
}

watch(() => props.groups, groups => {
    for (const group of groups) {
        for (const item of group.items) {
            if (openItems.value.has(itemKey(group, item))) {
                emit('open', item, true)
            }
        }
    }
})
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

        // every branch opens from a chevron on its left, which points right while closed and turns down as it opens
        :deep(.ff-accordion--button) {
            justify-content: flex-start;
            gap: 4px;

            .toggle {
                order: -1;
                display: flex;
            }

            .ff-icon.chevron {
                width: 16px;
                height: 16px;
                margin: 0;
                transform: rotate(-180deg);
            }
        }

        :deep(.ff-accordion.open > .ff-accordion--button .ff-icon.chevron) {
            transform: rotate(-90deg);
        }

        .schema-group {
            margin-bottom: 10px;

            :deep(.ff-accordion--button) {
                margin: 0;
                padding: 2px 12px;
            }

            // the tables sit one step in, under the name of the group
            > :deep(.ff-accordion--content) {
                margin-top: 0;
                padding-left: 20px;
            }

            .schema-name {
                font-size: 0.75rem;
            }

            &--only {
                margin-bottom: 0;

                > :deep(.ff-accordion--button) {
                    display: none;
                }

                > :deep(.ff-accordion--content) {
                    padding-left: 0;
                }
            }
        }

        .item {
            display: flex;
            gap: 6px;
            padding-right: 12px;
            line-height: 2;
            align-items: center;
            cursor: pointer;

            .icon-toggle {
                width: 16px;
                // a long table name is cut short rather than squeezing the icon
                flex-shrink: 0;

                .item-icon {
                    display: inline-block;
                    margin-left: 0;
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

        // a table, and the branches under it, open like the schema groups do
        :deep(.tree-item > .ff-accordion--button),
        :deep(.schema-tree-node > .ff-accordion--button) {
            padding: 0 0 0 12px;
            line-height: 2;
            transition: ease-in-out .3s;

            label,
            span {
                color: inherit;
                font-size: 0.875rem;
                font-weight: normal;
                cursor: pointer;
            }
        }

        // the whole row of a table lights up, chevron included, on hover and while it is the open table
        :deep(.tree-item > .ff-accordion--button:hover),
        :deep(.tree-item > .ff-accordion--button:has(> .item.active)) {
            color: var(--ff-color-focus);
            background-color: var(--ff-color-bg-surface-raised);
        }

        :deep(.schema-tree-node > .ff-accordion--button) {
            color: var(--ff-color-text-subtle);

            &:hover {
                color: var(--ff-color-focus);
                background-color: var(--ff-color-bg-surface-raised);
            }
        }

        .item {
            flex: 1;
            min-width: 0;
        }

        .item-content {
            // each branch sits one step in from the one it opens from
            padding-left: 20px;

            :deep(.schema-tree-node .ff-accordion--content) {
                margin-top: 0;
                padding-left: 20px;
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
