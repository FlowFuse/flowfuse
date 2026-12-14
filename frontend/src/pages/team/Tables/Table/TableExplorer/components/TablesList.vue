<template>
    <SchemaTree
        id="tables-list"
        data-el="tables-list"
        :groups="tableGroups"
        hide-single-heading
        @select="item => updateTableSelection({ name: item.table.name, dbSchema: item.table.dbSchema })"
        @open="loadColumns"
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

        <template #item-content="{ item }">
            <FfAccordion class="schema-tree-node" label="Columns" variant="bare" set-open>
                <template #content>
                    <p v-if="columnErrors[columnsKey(item.table)]" class="columns-note">The columns could not be loaded.</p>
                    <p v-else-if="!item.table.schema" class="columns-note">Loading columns...</p>
                    <SchemaTreeColumn
                        v-for="column in item.table.schema" :key="column.name"
                        :name="column.name"
                        :type="getColumnTypeLabel(column.type)"
                        :kind="getColumnTypeKind(column.type)"
                        :details="columnDetails(column)"
                    />
                </template>
            </FfAccordion>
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

import FfAccordion from '@/components/Accordion.vue'
import SchemaTree from '@/components/schema-tree/SchemaTree.vue'
import SchemaTreeColumn from '@/components/schema-tree/SchemaTreeColumn.vue'
import usePermissions from '@/composables/Permissions.js'
import Alerts from '@/services/alerts.js'
import { useContextStore } from '@/stores/context.js'
import { useProductTablesStore } from '@/stores/product-tables.js'
import { useUxDrawersStore } from '@/stores/ux-drawers.js'
import { formatColumnDefault } from '@/utils/tables/columnDefaults'
import { getColumnTypeKind, getColumnTypeLabel } from '@/utils/tables/columnTypes'

export default defineComponent({
    name: 'TablesList',
    components: { FfAccordion, SchemaTree, SchemaTreeColumn, PlusIcon, PencilSquareIcon },
    emits: ['select-table'],
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            tables: [],
            // the tables whose columns could not be read, until they are opened again
            columnErrors: {}
        }
    },
    computed: {
        ...mapState(useUxDrawersStore, ['rightDrawer']),
        ...mapState(useContextStore, ['team']),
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
        ...mapActions(useProductTablesStore, ['updateTableSelection', 'getTableSchema']),
        getColumnTypeKind,
        getColumnTypeLabel,

        columnsKey (table) {
            return `${table.dbSchema}/${table.name}`
        },
        // the list of tables only names them, so a table's columns are read when it is opened. A table
        // whose columns could not be read is only tried again when it is opened again
        loadColumns (item, again) {
            if (item.table.schema) return
            const key = this.columnsKey(item.table)
            if (again && this.columnErrors[key]) return
            delete this.columnErrors[key]
            this.getTableSchema({
                databaseId: this.$route.params.id,
                tableName: item.table.name,
                teamId: this.team?.id,
                schemaName: item.table.dbSchema
            }).catch(() => {
                this.columnErrors[key] = true
                Alerts.emit(`The columns of ${item.table.name} could not be loaded.`, 'warning')
            })
        },
        columnDetails (column) {
            const details = [
                { label: 'Allow null', value: column.nullable ? 'yes' : 'no' },
                { label: 'Default', value: formatColumnDefault(column.default), title: column.default ?? 'none' }
            ]
            if (column.generated) {
                details.push({ label: 'Generated', value: 'yes' })
            }
            return details
        },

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

.columns-note {
    // lines up with the column icons, past where their chevrons sit
    padding: 0 12px 0 32px;
    line-height: 2;
    font-size: 0.875rem;
    color: var(--ff-color-text-subtle);
}
</style>
