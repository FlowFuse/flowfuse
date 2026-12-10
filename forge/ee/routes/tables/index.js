// The drivers turn numeric defaults into SQL with parseInt/parseFloat. A value that comes out as
// NaN or Infinity lands in the query as a bare word, which Postgres rejects with an unrelated error.
// A bigint outside its range still creates the table, but every insert relying on the default then fails.
function findInvalidNumericDefault (columns) {
    return columns.find(col => {
        if (!col.name || !col.default) {
            return false
        }
        if (col.type === 'bigint') {
            const value = parseInt(col.default)
            return isNaN(value) || value >= 2 ** 63 || value <= -(2 ** 63)
        }
        if (col.type === 'real' || col.type === 'double precision') {
            return !Number.isFinite(parseFloat(col.default))
        }
        return false
    })
}

// Postgres quotes a date it rejects but not the column it was for, so match the value back to it
const INVALID_DATE = /(?:invalid input syntax for type date|date\/time field value out of range): "(.*)"/

function findInvalidDateDefault (columns, err) {
    const match = err.message.match(INVALID_DATE)
    if (!match) {
        return null
    }
    return columns.find(col => col.type === 'date' && col.default === match[1])
}

// A table has one primary key. It can be made of several columns, but for now only one can be picked,
// and a key column always holds a value, so one that allows null is turned down rather than quietly changed.
// A column with no name or no type is never created, so it does not count.
function findInvalidPrimaryKey (columns) {
    const keyColumns = columns.filter(col => col.name && col.type && col.primaryKey)
    if (keyColumns.length > 1) {
        return 'Only one primary key column is supported when creating a table for now'
    }
    if (keyColumns[0]?.nullable) {
        return `Primary key column "${keyColumns[0].name}" cannot allow null`
    }
    return null
}

// Postgres turns down a table with two columns of the same name, so say which one before it gets that far.
// A column with no name or no type is never created, so it does not count.
function findDuplicateColumn (columns) {
    const names = columns.filter(col => col.name && col.type).map(col => col.name)
    return names.find((name, index) => names.indexOf(name) !== index)
}

function invalidDefaultError (col) {
    return { code: 'invalid_column_default', error: `Invalid default value "${col.default}" for ${col.type} column "${col.name}"` }
}

module.exports = async function (app) {
    // All routes are relative to /api/v1/teams/:teamId/databases

    app.addHook('preHandler', async (request, reply) => {
        if (request.params.teamId !== undefined) {
            if (!request.team) {
                request.team = await app.db.models.Team.byId(request.params.teamId)
                if (!request.team) {
                    return reply.status(404).send({ code: 'not_found', error: 'Not Found' })
                }
            }
            await request.team.ensureTeamTypeExists()
            if (!request.team.getFeatureProperty('tables', false)) {
                reply.code(404).send({ code: 'not_found', error: 'Not Found - FlowFuse Tables is not enabled for this team' })
                return // eslint-disable-line no-useless-return
            }
        }
        if (!request.teamMembership && request.session?.User) {
            request.teamMembership = await request.session.User.getTeamMembership(request.team.id)
        }
        if (request.params.databaseId !== undefined) {
            if (!request.database) {
                request.database = await app.db.models.Table.byId(request.team.hashid, request.params.databaseId)
                if (!request.database) {
                    return reply.status(404).send({ code: 'not_found', error: 'Not Found' })
                }
            }
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases
     * @description List all databases for the team
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.get('/', {
        preHandler: async (request, reply, done) => {
            if (request.session.ownerType === 'project') {
                const project = await app.db.models.Project.byId(request.session.ownerId)
                if (project.Team.hashid !== request.team.hashid) {
                    return reply.status(401).send({ code: 'unauthorized', error: 'unauthorized' })
                }
            } else if (request.session.ownerType === 'device') {
                const device = await app.db.models.Device.byId(parseInt(request.session.ownerId))
                if (!device || device.Team.hashid !== request.team.hashid) {
                    return reply.status(401).send({ code: 'unauthorized', error: 'unauthorized' })
                }
            } else {
                await app.needsPermission('team:database:list')(request, reply, done)
            }
        },
        schema: {
            summary: '',
            tags: ['FF tables'],
            response: {
                200: {
                    type: 'array',
                    items: { $ref: 'DatabaseCredentials' }
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const creds = await app.tables.getDatabases(request.team)
        if (!creds) {
            return reply.send([])
        }
        reply.send(await app.db.views.Table.tables(creds))
    })

    /**
     * @name /api/v1/teams/:teamId/databases
     * @description Create a new database for the team
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.post('/', {
        preHandler: app.needsPermission('team:database:create'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            body: {
                type: 'object',
                properties: {
                    name: { type: 'string', description: 'Name of the database' }
                }
            },
            response: {
                200: {
                    type: 'object',
                    $ref: 'DatabaseCredentials'
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        try {
            const creds = await app.tables.createDatabase(request.team, request.body?.name ? request.body.name : request.team.hashid)
            await app.auditLog.Team.tables.database.created(request.session?.User || 'system', null, request.team, creds)
            reply.send(await app.db.views.Table.table(creds))
        } catch (err) {
            await app.auditLog.Team.tables.database.created(request.session?.User || 'system', err, request.team, null)
            if (err.message.includes('already exists')) {
                return reply.status(409).send({ code: 'already_exists', error: 'Database already exists' })
            } else {
                app.log.error(`Create FF tables error ${err.toString()}`)
                reply.status(500).send({ code: 'unexpected_error', error: 'Failed to create database' })
            }
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId
     * @description Get a specific team database by ID
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.get('/:databaseId', {
        preHandler: app.needsPermission('team:database:list'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' }
                }
            },
            response: {
                200: {
                    type: 'object',
                    $ref: 'DatabaseCredentials'
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        try {
            const creds = await app.tables.getDatabase(request.team, request.params.databaseId)
            if (creds) {
                reply.send(await app.db.views.Table.table(creds))
            } else {
                reply.status(404).send({ code: 'not_found', error: 'Database not found' })
            }
        } catch (err) {
            // console.log(err)
            reply.status(500).send({ code: 'unexpected_error', error: 'Failed to retrieve database' })
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId
     * @description Delete a specific team database by ID
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.delete('/:databaseId', {
        preHandler: app.needsPermission('team:database:delete'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' }
                }
            },
            response: {
                200: {},
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        try {
            const dbName = request.database.name
            await app.tables.destroyDatabase(request.team, request.params.databaseId)
            await app.auditLog.Team.tables.database.deleted(request.session?.User || 'system', null, request.team, dbName)
            reply.send({})
        } catch (err) {
            // console.log(err)
            reply.status(500).send({ code: 'unexpected_error', error: 'Failed to destroy database' })
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId/tables
     * @description List all tables in a specific team database
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.get('/:databaseId/tables', {
        preHandler: app.needsPermission('team:database:list'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' }
                }
            },
            query: { $ref: 'PaginationParams' },
            response: {
                200: {
                    type: 'object',
                    properties: {
                        count: { type: 'number' },
                        tables: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    name: { type: 'string' },
                                    schema: { type: 'string' }
                                }
                            }
                        },
                        meta: {
                            type: 'object',
                            additionalProperties: true
                        }
                    }
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const paginationOptions = app.getPaginationOptions(request)
        const tables = await app.tables.getTables(request.team, request.params.databaseId, paginationOptions)
        if (!tables) {
            return reply.status(404).send({ code: 'not_found', error: 'Database not found' })
        }
        reply.send(tables)
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId/tables
     * @description Creates new table in database
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.post('/:databaseId/tables', {
        preHandler: app.needsPermission('team:database:create'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            body: {
                type: 'object',
                required: ['name'],
                properties: {
                    name: { type: 'string', minLength: 1 },
                    schema: {
                        type: 'string',
                        // Postgres identifiers are at most 63 bytes, and pg_ prefixed and information_schema schemas are reserved
                        pattern: '^(?!pg_)(?!information_schema$)[a-zA-Z_][a-zA-Z0-9_]{0,62}$',
                        default: 'public'
                    },
                    columns: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                name: { type: 'string' },
                                type: { type: 'string' },
                                nullable: { type: 'boolean' },
                                default: { type: 'string', nullable: true },
                                primaryKey: { type: 'boolean', description: 'Makes the column the primary key of the table. Only one column can be, and it cannot allow null' }
                            },
                            required: ['name', 'type'],
                            additionalProperties: false
                        },
                        default: []
                    }
                }
            },
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' }
                }
            },
            response: {
                201: {
                    type: 'object',
                    properties: {
                        name: { type: 'string' },
                        schema: { type: 'string' }
                    },
                    required: ['name', 'schema'],
                    additionalProperties: false
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const tables = await app.tables.getTables(request.team, request.params.databaseId)
        if (tables.tables.filter((t) => t.name === request.body.name && t.schema === request.body.schema).length === 1) {
            return reply.status(409).send({ code: 'table_exists', error: 'Table already exists' })
        }
        const invalidNumericDefault = findInvalidNumericDefault(request.body.columns)
        if (invalidNumericDefault) {
            return reply.status(400).send(invalidDefaultError(invalidNumericDefault))
        }
        const duplicateColumn = findDuplicateColumn(request.body.columns)
        if (duplicateColumn !== undefined) {
            return reply.status(400).send({ code: 'invalid_column_name', error: `Column "${duplicateColumn}" is defined more than once` })
        }
        const invalidPrimaryKey = findInvalidPrimaryKey(request.body.columns)
        if (invalidPrimaryKey) {
            return reply.status(400).send({ code: 'invalid_primary_key', error: invalidPrimaryKey })
        }
        try {
            await app.tables.createTable(request.team, request.params.databaseId, request.body.name, request.body.columns, request.body.schema)
            reply.status(201).send({ name: request.body.name, schema: request.body.schema })
            await app.auditLog.Team.tables.table.created(request.session?.User || 'system', null, request.team, request.database, request.body.name)
        } catch (err) {
            if (err.message.includes('Unsupported column type')) {
                return reply.status(400).send({ code: 'invalid_column_type', error: 'Unsupported column type. Supported types: bigint, bigserial, boolean, date, timestamptz, real, double precision, text' })
            }
            const invalidDateDefault = findInvalidDateDefault(request.body.columns, err)
            if (invalidDateDefault) {
                return reply.status(400).send(invalidDefaultError(invalidDateDefault))
            }
            app.log.error(`Create FF tables table error ${err.toString()}`)
            reply.status(500).send({ code: 'unexpected_error', error: 'Failed to create table' })
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId/tables/:tableName/:schemaName?
     * @description Get a specific table schema in a team database
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.get('/:databaseId/tables/:tableName/:schemaName?', {
        preHandler: app.needsPermission('team:database:list'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' },
                    tableName: { type: 'string' },
                    schemaName: { type: 'string' }
                }
            },
            response: {
                200: {
                    $ref: 'DatabaseTable'
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        // get the table schema
        const table = await app.tables.getTable(request.team, request.params.databaseId, request.params.tableName, request.params.schemaName)
        if (!table) {
            return reply.status(404).send({ code: 'table_not_found', error: 'Table not found' })
        }
        reply.send(table)
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId/tables/:tableName/:schemaName?
     * @description Delete a specific table schema in a team database
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.delete('/:databaseId/tables/:tableName/:schemaName?', {
        preHandler: app.needsPermission('team:database:create'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' },
                    tableName: { type: 'string' },
                    schemaName: { type: 'string' }
                }
            },
            response: {
                200: {
                    $ref: 'DatabaseTable'
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const requestedSchema = request.params.schemaName
        const tables = await app.tables.getTables(request.team, request.params.databaseId)
        const matches = tables.tables.filter((t) => t.name === request.params.tableName && (!requestedSchema || t.schema === requestedSchema))
        if (matches.length > 1) {
            const schemas = matches.map((t) => t.schema).join(', ')
            return reply.status(400).send({ code: 'schema_required', error: `Table ${request.params.tableName} exists in several schemas (${schemas}). The schema must be given` })
        }
        if (matches.length === 1) {
            await app.tables.dropTable(request.team, request.params.databaseId, request.params.tableName, requestedSchema)
            reply.status(204).send()
            await app.auditLog.Team.tables.table.deleted(request.session?.User || 'system', null, request.team, request.database, request.params.tableName)
        } else {
            reply.status(404).send({ code: 'table_not_found', error: 'Table not found' })
        }
    })

    /**
     * @name /api/v1/teams/:teamId/databases/:databaseId/tables/:tableName/data/:schemaName?
     * @description Get a page of rows from a specific table in a team database, with the table's row count (counted up to a limit).
     * The rows can be sorted by one of the table's columns
     * @static
     * @memberof forge.routes.api.team.tables
     */
    app.get('/:databaseId/tables/:tableName/data/:schemaName?', {
        preHandler: app.needsPermission('team:database:list'),
        schema: {
            summary: '',
            tags: ['FF tables'],
            params: {
                type: 'object',
                properties: {
                    databaseId: { type: 'string' },
                    tableName: { type: 'string' },
                    schemaName: { type: 'string' }
                }
            },
            // its own query rather than PaginationParams: this route pages by number and has no cursor or search
            query: {
                type: 'object',
                properties: {
                    page: { type: 'number', minimum: 1, description: 'The page to return, starting at 1' },
                    limit: { type: 'number', description: 'Rows per page, 100 at most' },
                    sort: { type: 'string', description: 'The name of the column to sort the whole table by' },
                    dir: { type: 'string', enum: ['asc', 'desc'], description: 'The direction to sort in, asc when left out' }
                }
            },
            response: {
                200: {
                    type: 'object',
                    properties: {
                        count: { type: 'number', description: 'Number of rows in the table, or the most that are counted when the table has more (see capped)' },
                        capped: { type: 'boolean', description: 'True when the table has more rows than are counted. Only the rows that were counted can be paged through, and the rows can only be sorted by the first column of the primary key' },
                        primaryKey: { type: 'array', items: { type: 'string' }, description: 'The columns of the table\'s primary key, in order. Empty when it has none' },
                        rows: {
                            type: 'array',
                            items: {
                                type: 'object',
                                additionalProperties: true // allow any properties in the table rows
                            }
                        },
                        meta: { $ref: 'PaginationMeta' }
                    }
                },
                '4xx': {
                    $ref: 'APIError'
                },
                500: {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const paginationOptions = app.getPaginationOptions(request)
        try {
            // the signal aborts when the browser gives up on the request, which stops the read in the database
            const data = await app.tables.getTableData(request.team, request.params.databaseId, request.params.tableName, paginationOptions, request.params.schemaName, request.signal)
            reply.send(data)
        } catch (err) {
            // the read was stopped because nobody is waiting for it, so there is nothing to report
            if (request.signal.aborted) {
                return reply.code(499).send()
            }
            // a column that does not exist or cannot be put in order is a mistake in the request
            if (err.code === 'invalid_sort') {
                return reply.status(400).send({ code: err.code, error: err.message })
            }
            if (err.code === 'table_not_found') {
                return reply.status(404).send({ code: err.code, error: err.message })
            }
            throw err
        }
    })
}
