<template>
    <SchemaTree
        id="tables-list"
        data-el="tables-list"
        :groups="tableGroups"
        hide-single-heading
        @select="item => updateTableSelection({ name: item.table.name, dbSchema: item.table.dbSchema })"
    >
        <template #actions>
            <button v-if="canManageTables" class="ff-btn ff-btn--secondary transition-fade--color" type="button" data-action="create-table" @click.stop="onCreateTable">
                <span class="ff-btn--icon">
                    <PlusIcon />
                </span>
            </button>
        </template>

        <template #item-action="{ item }">
            <PencilSquareIcon class="ff-icon ff-icon-sm edit" @click="showSchema(item.table)" />
        </template>

        <template #empty>
            <p>Get started by creating your first table using the <code>@flowfuse/nr-tables-nodes</code> node in a Node-RED Instance.</p>
            <p v-if="canManageTables">or <span class="cta" @click="onCreateTable">create</span> your first table now.</p>
        </template>
    </SchemaTree>
</template>

<script>
import { PencilSquareIcon, PlusIcon } from '@heroicons/vue/24/outline'
import { mapActions, mapState } from 'pinia'
import { defineComponent, markRaw } from 'vue'

import CreateTable from '../drawers/CreateTable.vue'
import TableSchema from '../drawers/TableSchema.vue'

import SchemaTree from '@/components/schema-tree/SchemaTree.vue'
import usePermissions from '@/composables/Permissions.js'
import { useProductTablesStore } from '@/stores/product-tables.js'
import { useUxDrawersStore } from '@/stores/ux-drawers.js'

export default defineComponent({
    name: 'TablesList',
    components: { SchemaTree, PlusIcon, PencilSquareIcon },
    emits: ['select-table'],
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            tables: []
        }
    },
    computed: {
        ...mapState(useUxDrawersStore, ['rightDrawer']),
        ...mapState(useProductTablesStore, { tablesState: 'tables', tableSelection: 'tableSelection' }),
        canManageTables () {
            return this.hasPermission('team:database:create')
        },
        // the store hands the tables over already ordered by schema, so the groups come out in that order
        tableGroups () {
            const groups = new Map()
            this.tables.forEach(table => {
                if (!groups.has(table.dbSchema)) groups.set(table.dbSchema, [])
                groups.get(table.dbSchema).push({
                    key: table.name,
                    name: table.name,
                    active: table.name === this.tableSelection?.name && table.dbSchema === this.tableSelection?.dbSchema,
                    table
                })
            })
            return [...groups].map(([schema, items]) => ({ key: schema, label: schema, items }))
        }
    },
    watch: {
        tablesState: {
            deep: true,
            handler () {
                this.tables = this.tablesState[this.$route.params.id] ?? []
            }
        }
    },
    methods: {
        ...mapActions(useUxDrawersStore, ['openRightDrawer', 'closeRightDrawer']),
        ...mapActions(useProductTablesStore, ['updateTableSelection']),

        onCreateTable () {
            this.openRightDrawer({
                component: markRaw(CreateTable),
                wider: true,
                overlay: true
            })
        },
        showSchema (table) {
            this.openRightDrawer({
                component: markRaw(TableSchema),
                props: { table },
                overlay: true
            })
        }
    }
})
</script>

<style scoped lang="scss">
.edit:hover {
    transform: scale(1.4);
}
</style>
