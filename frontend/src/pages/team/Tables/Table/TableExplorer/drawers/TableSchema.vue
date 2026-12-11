<template>
    <div id="table-schema" class="p-4">
        <div class="content-wrapper">
            <h3>Columns</h3>
            <div class="header columns mb-1">
                <span class="title">Name</span>
                <span class="title">Type</span>
                <span class="title">Primary key</span>
                <span class="title">Allow null</span>
                <span class="title">Default</span>
                <span class="title">Generated</span>
            </div>
            <ul>
                <li v-for="(col, $key) in table.schema" :key="$key">
                    <div class="columns mb-1">
                        <span class="value truncate cursor-default" :title="col.name">{{ col.name }}</span>
                        <span class="value cursor-default" :title="col.type">{{ getColumnTypeLabel(col.type) }}</span>
                        <span class="value truncate cursor-default" data-el="primary-key" :title="!!col.primaryKey">{{ !!col.primaryKey }}</span>
                        <span class="value truncate cursor-default" :title="col.nullable">{{ col.nullable }}</span>
                        <span class="value truncate cursor-default" :title="col.default">{{ col.default }}</span>
                        <span class="value truncate cursor-default" :title="col.generated">{{ col.generated }}</span>
                    </div>
                </li>
            </ul>
        </div>
    </div>
</template>

<script>
import { mapActions, mapState } from 'pinia'
import { defineComponent } from 'vue'

import Alerts from '../../../../../../services/alerts.js'
import Dialog from '../../../../../../services/dialog.js'

import usePermissions from '@/composables/Permissions.js'
import { useContextStore } from '@/stores/context.js'

import { useProductTablesStore } from '@/stores/product-tables.js'
import { useUxDrawersStore } from '@/stores/ux-drawers.js'
import { getColumnTypeLabel } from '@/utils/tables/columnTypes.ts'

export default defineComponent({
    name: 'TableSchema',
    props: {
        table: {
            type: Object,
            required: true
        }
    },
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    computed: {
        ...mapState(useContextStore, ['team'])
    },
    mounted () {
        this.setHeader()
    },
    methods: {
        ...mapActions(useUxDrawersStore, ['closeRightDrawer', 'setRightDrawerHeader']),
        ...mapActions(useProductTablesStore, ['deleteTable', 'getTables']),
        getColumnTypeLabel,
        submit () {
            Dialog.show({
                header: 'Delete Table',
                text: `Are you sure you want to delete table ${this.table.name}`,
                confirmLabel: 'Delete',
                kind: 'danger'
            }, () => this.deleteTable({
                teamId: this.team.id,
                databaseId: this.$route.params.id,
                tableName: this.table.name,
                schemaName: this.table.dbSchema
            })
                .then(() => this.getTables(this.$route.params.id))
                .then(() => this.closeRightDrawer())
                .then(() => Alerts.emit('Table deleted successfully', 'confirmation'))
                .catch(e => e))
        },
        setHeader () {
            this.setRightDrawerHeader({
                title: `${this.table.name} schema`,
                actions: [
                    { handler: this.closeRightDrawer, label: 'Close', kind: 'secondary' },
                    // deleting a table needs the same permission as creating one
                    { handler: this.submit, label: 'Delete', kind: 'danger', hidden: !this.hasPermission('team:database:create') }
                ]
            })
        }
    }
})
</script>

<style scoped lang="scss">
#table-schema {
    height: 100%;
    width: 100%;
    display: flex;
    flex-direction: column;
    background: var(--ff-color-bg-surface);

    > .header {
        border-bottom: 1px solid var(--ff-color-border-strong);
        padding: 10px 0;
        width: 100%;
        background: var(--ff-color-bg-app);

        .content {
            padding: 0 12px;
            display: flex;
            align-items: baseline;

            .title {
                margin: 0;
                color: var(--ff-color-text);
                font-weight: bold;
                font-size: 1.25rem;
                line-height: 1.75rem;
            }
        }
    }

    .content-wrapper {
        flex: 1;
        width: 100%;
        background-color: var(--ff-color-bg-surface);
        overflow: auto;

        // the type gets the most room, and wraps when its name is still too long, so it can always be read in full
        .columns {
            display: grid;
            grid-template-columns: 4fr 6fr 3fr 3fr 4fr 3fr;
            gap: 4px;
        }

        .header {
            .title {
                color: var(--ff-color-text-deep);
                font-size: 10px;
            }
        }
    }

    .footer {
        background: var(--ff-color-bg-app);
        padding: 10px 12px;
        border-top: 1px solid var(--ff-color-border-strong);
    }
}
</style>
