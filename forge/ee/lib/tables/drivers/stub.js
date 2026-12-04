const { generatePassword } = require('../../../../lib/userTeam')

const { invalidSortError } = require('./lib/pg.js')

const databases = {}
const tables = {}

module.exports = {
    init: async function (app, options) {
        this._app = app
    },
    shutdown: async function (app) {},
    getDatabases: async function (team) {
        const tables = await this._app.db.models.Table.byTeamId(team.id)
        return tables
    },
    getDatabase: async function (team, databaseId) {
        const table = await this._app.db.models.Table.byId(team.id, databaseId)
        return table
    },
    createDatabase: async function (team, name) {
        // console.log('Creating database for team', team.hashid, 'with name', name)
        if (databases[team.hashid]) {
            throw new Error('Database already exists')
        }
        databases[team.hashid] = {
            TeamId: team.id,
            name,
            credentials: {
                host: 'localhost',
                port: 5432,
                database: team.hashid,
                user: 'postgres',
                password: generatePassword(16),
                ssl: false
            },
            meta: {}
        }
        const table = await this._app.db.models.Table.create(databases[team.hashid])
        return table
    },
    destroyDatabase: async function (team, databaseId) {
        const db = await this._app.db.models.Table.byId(team.id, databaseId)
        if (!db) {
            throw new Error(`Database ${databaseId} for team ${team.hashid} does not exist`)
        }
        await db.destroy()
        delete databases[team.hashid]
    },
    getTables: async function (team, databaseId, paginationOptions) {
        return {
            count: 2,
            tables: [{ name: 'table1', schema: 'public' }, { name: 'table2', schema: 'public' }],
            meta: {}
        }
    },
    getTable: async function (team, databaseId, tableName) {
        return [
            { name: 'id', type: 'integer', nullable: false, default: null, maxLength: null, generated: false, primaryKey: true },
            { name: 'name', type: 'text', nullable: true, default: null, maxLength: 255, generated: false, primaryKey: false }
        ]
    },
    getTableData: async function (team, databaseId, table, paginationOptions) {
        const rows = [
            { id: 1, name: 'Row 1' },
            { id: 2, name: 'Row 2' }
        ]
        const { sort, dir } = paginationOptions ?? {}
        if (sort) {
            if (!Object.hasOwn(rows[0], sort)) {
                throw invalidSortError(`The table has no column "${sort}" to sort by`)
            }
            rows.sort((a, b) => (a[sort] > b[sort] ? 1 : -1) * (dir === 'desc' ? -1 : 1))
        }
        const pageSize = parseInt(paginationOptions?.limit) || 10
        const page = parseInt(paginationOptions?.page) || 1
        return {
            count: rows.length,
            capped: false,
            primaryKey: ['id'],
            rows: rows.slice((page - 1) * pageSize, page * pageSize),
            meta: { page, pageSize, total: rows.length, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) }
        }
    },
    createTable: async function (team, databaseId, tableName, columns, schemaName = 'public') {
        if (tables[`${schemaName}.${tableName}`]) {
            throw new Error()
        }
        let query = `CREATE TABLE IF NOT EXISTS "${schemaName}"."${tableName}" (\n`
        for (const [i, col] of columns.entries()) {
            let column = `"${col.name}" `
            if (col.type === 'varchar') {
                column += `${col.type}(${col.maxLength}) `
            } else {
                column += `${col.type} `
            }
            column += `${col.nullable ? '' : 'NOT NULL'} `
            if (col.default) {
                if (typeof col.default === 'string') {
                    column += `DEFAULT '${col.default}'`
                } else {
                    column += `DEFAULT ${col.default}`
                }
            }
            if (i + 1 !== columns.length) {
                query += column + ',\n'
            } else {
                query += column + '\n'
            }
        }
        query += ')'
        this._app.log.info(query)
        tables[`${schemaName}.${tableName}`] = columns
        return columns
    },
    dropTable: async function (team, databaseId, tableName, schemaName = 'public') {
        if (tables[`${schemaName}.${tableName}`]) {
            delete tables[`${schemaName}.${tableName}`]
        } else {
            throw new Error('table not found')
        }
    },
    createColumn: async function (team, database, table, column) {},
    removeColumn: async function (team, database, table, column) {}
}
