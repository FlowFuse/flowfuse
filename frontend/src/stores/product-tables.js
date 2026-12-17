import { defineStore } from 'pinia'

import tablesApi from '../api/tables.js'
import { hashString } from '../composables/strings/String.js'

import { useContextStore } from './context.js'

const emptyColumn = {
    name: '',
    type: '',
    nullable: false,
    default: '',
    hasDefault: false,
    unsigned: false,
    primaryKey: false
}

// the request for a table's rows that is still loading, if any. There is only ever one
let tableDataRequest = null

// the reads of a table's columns that are still loading, by database, schema and table
const tableSchemaRequests = new Map()

const compareNames = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

// the public schema first, then the other schemas by name, and each schema's tables by name
const compareTables = (a, b) => {
    if (a.dbSchema !== b.dbSchema) {
        if (a.dbSchema === 'public') return -1
        if (b.dbSchema === 'public') return 1
        return compareNames(a.dbSchema, b.dbSchema)
    }
    return compareNames(a.name, b.name)
}

// tables are told apart by database, schema and name, as two schemas can hold a table of the same name
const hiddenColumnsKey = (databaseId, table) => `${databaseId}/${table.dbSchema}.${table.name}`

export const useProductTablesStore = defineStore('product-tables', {
    state: () => ({
        databases: {},
        databaseSelection: null,
        tables: {},
        tableSelection: null,
        page: 1,
        pageSize: 25,
        // the column the selected table is sorted by and the direction ('asc' or 'desc'), null for its own order
        sort: null,
        showOriginalValues: false,
        // the names of the columns hidden from the data grid, for each table that has any (see hiddenColumnsKey).
        // Kept in the browser, so it is one person's view of a table and nobody else's
        hiddenColumns: {},
        newTable: { name: '', schema: 'public', columns: [{ ...emptyColumn }] },
        isLoading: false
    }),
    getters: {
        database: (state) => {
            if (Object.prototype.hasOwnProperty.call(state.databases, state.databaseSelection)) {
                return state.databases[state.databaseSelection]
            }
            return null
        },
        tablesByDatabaseId: (state) => (databaseId) => {
            if (Object.prototype.hasOwnProperty.call(state.tables, databaseId)) {
                return state.tables[databaseId]
            }
            return []
        },
        selectedTable: (state) => {
            if (Object.keys(state.tables).includes(state.databaseSelection)) {
                return state.tables[state.databaseSelection]?.find(t => t.name === state.tableSelection?.name && t.dbSchema === state.tableSelection?.dbSchema)
            }
            return null
        },
        hiddenColumnsKey: (state) => {
            return state.tableSelection ? hiddenColumnsKey(state.databaseSelection, state.tableSelection) : null
        },
        // the columns of the selected table that the data grid shows
        visibleColumns () {
            const hidden = this.hiddenColumns[this.hiddenColumnsKey] ?? []
            return (this.selectedTable?.schema ?? []).filter(column => !hidden.includes(column.name))
        }
    },
    actions: {
        async createDatabase ({ teamId, databaseName = '' }) {
            const database = await tablesApi.createDatabase(teamId, databaseName)
            this.databases[database.id] = database
            return database
        },
        async getDatabases () {
            const team = useContextStore().team
            const databases = await tablesApi.getDataBases(team.id)
            databases.forEach(db => { this.databases[db.id] = db })
            return databases
        },
        async getTables (databaseId) {
            const team = useContextStore().team
            let tables = await tablesApi.getTables(team.id, databaseId)
            // dbSchema (the Postgres schema/namespace) is kept separate from `schema`,
            // which getTableSchema below repurposes to hold the table's column definitions
            tables = tables.map(({ schema, ...table }) => ({ ...table, dbSchema: schema }))
            tables = [...tables].sort(compareTables)
            this.tables[databaseId] = tables
            this.forgetHiddenColumnsOfMissingTables(databaseId)
            if (tables.length > 0) this.updateTableSelection({ name: tables[0].name, dbSchema: tables[0].dbSchema })
            return tables
        },
        clearState () { this.$reset() },
        updateTableSelection (table) {
            this.tableSelection = table
            this.page = 1
            this.sort = null
        },
        setSort (sort) {
            this.sort = sort
            this.page = 1
        },
        setShowOriginalValues (showOriginalValues) {
            this.showOriginalValues = showOriginalValues
        },
        setColumnVisible (name, visible) {
            const key = this.hiddenColumnsKey
            const hidden = (this.hiddenColumns[key] ?? []).filter(column => column !== name)
            if (!visible) {
                // a grid with no columns at all would look like a broken table
                if (this.visibleColumns.length <= 1) return
                hidden.push(name)
            }
            this.setHiddenColumns(key, hidden)
        },
        showAllColumns () {
            this.setHiddenColumns(this.hiddenColumnsKey, [])
        },
        // a table that was dropped would otherwise keep its hidden columns in the browser for good
        forgetHiddenColumnsOfMissingTables (databaseId) {
            const keys = new Set(this.tables[databaseId].map(table => hiddenColumnsKey(databaseId, table)))
            for (const key of Object.keys(this.hiddenColumns)) {
                if (key.startsWith(`${databaseId}/`) && !keys.has(key)) {
                    delete this.hiddenColumns[key]
                }
            }
        },
        setHiddenColumns (key, hidden) {
            if (hidden.length > 0) {
                this.hiddenColumns[key] = hidden
            } else {
                delete this.hiddenColumns[key]
            }
        },
        setPage (page) {
            this.page = page
        },
        setPageSize (pageSize) {
            this.pageSize = pageSize
            this.page = 1
        },
        updateDatabaseSelection (databaseId) { this.databaseSelection = databaseId },
        // a read of the same table already on its way is shared, as the side panel and the rows both ask for it
        async getTableSchema ({ databaseId, tableName, teamId, schemaName }) {
            const key = `${databaseId}/${schemaName}/${tableName}`
            let request = tableSchemaRequests.get(key)
            if (!request) {
                request = tablesApi.getTableSchema(teamId, databaseId, tableName, schemaName)
                    .finally(() => tableSchemaRequests.delete(key))
                tableSchemaRequests.set(key, request)
            }
            const schema = await request
            schema.forEach(col => { col.safeName = hashString(col.name) })
            Object.keys(this.tables[databaseId]).forEach(key => {
                const table = this.tables[databaseId][key]
                if (table.name === tableName && (!schemaName || table.dbSchema === schemaName)) {
                    table.schema = schema
                }
            })
        },
        // drops the request for rows that is still loading, which also stops its work in the database
        cancelTableData () {
            tableDataRequest?.abort()
            tableDataRequest = null
        },
        async getTableData ({ databaseId, tableName, teamId, schemaName }) {
            // only the latest request for rows matters, so the one before it is dropped
            this.cancelTableData()
            const request = tableDataRequest = new AbortController()
            const { signal } = request
            const pageSize = this.pageSize
            const sort = this.sort
            let page = this.page
            // another page, page size or sort picked while this one was loading makes its rows out of date
            const isStale = () => this.page !== page || this.pageSize !== pageSize || this.sort !== sort
            const fetchPage = () => tablesApi.getTableData(teamId, databaseId, tableName, schemaName, { page, limit: pageSize, sort: sort?.column, dir: sort?.dir, signal })
                .catch(err => {
                    // a dropped request has no rows to show and is not a failure
                    if (signal.aborted) {
                        return null
                    }
                    throw err
                })
            try {
                let res = await fetchPage()
                if (!res || isStale()) {
                    return
                }
                const lastPage = Math.max(1, Math.ceil(res.count / pageSize))
                if (page > lastPage) {
                    // the table shrank and this page is gone, so fall back to the last one
                    page = this.page = lastPage
                    res = await fetchPage()
                    if (!res || isStale()) {
                        return
                    }
                }
                const { rows: data, count: total } = res
                const payload = {
                    data,
                    safe: data.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [hashString(k), v]))),
                    total,
                    // the table has more rows than the total, which is as many as are counted and can be paged through
                    totalCapped: !!res.capped,
                    primaryKey: res.primaryKey ?? []
                }
                Object.keys(this.tables[databaseId]).forEach(key => {
                    const table = this.tables[databaseId][key]
                    if (table.name === tableName && (!schemaName || table.dbSchema === schemaName)) {
                        table.payload = payload
                    }
                })
            } finally {
                if (tableDataRequest === request) {
                    tableDataRequest = null
                }
            }
        },
        async createTable ({ databaseId }) {
            const team = useContextStore().team
            const sanitizedColumns = this.newTable.columns.map(col => {
                const c = { ...col }
                if (!c.hasDefault) delete c.default
                if (!c.unsigned) delete c.unsigned
                if (!c.primaryKey) delete c.primaryKey
                return c
            })
            const result = await tablesApi.createTable(team.id, databaseId, { name: this.newTable.name, schema: this.newTable.schema || 'public', columns: sanitizedColumns })
            this.resetNewTable()
            return result
        },
        resetNewTable () {
            this.newTable = { name: '', schema: 'public', columns: [{ ...emptyColumn }] }
        },
        deleteTable ({ teamId, databaseId, tableName, schemaName }) {
            return tablesApi.deleteTable(teamId, databaseId, tableName, schemaName)
        },
        addNewTableColumn () { this.newTable.columns.push({ ...emptyColumn }) },
        removeNewTableColumn (columnKey) { this.newTable.columns.splice(columnKey, 1) },
        // a table has one primary key column, so picking one takes it away from any other
        setNewTablePrimaryKey (columnKey) {
            this.newTable.columns.forEach((column, key) => {
                column.primaryKey = key === columnKey
            })
        },
        setTableLoadingState (isLoading) {
            // rows that are still loading keep the state on: a request dropped for a newer one must not turn it off
            this.isLoading = isLoading || tableDataRequest !== null
        }
    },
    persist: {
        pick: ['databases', 'newTable', 'hiddenColumns'],
        storage: localStorage
    }
})
