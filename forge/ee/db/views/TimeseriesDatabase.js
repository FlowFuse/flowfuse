module.exports = function (app) {
    app.addSchema({
        $id: 'TimeseriesDatabaseSummary',
        type: 'object',
        properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            state: { type: 'string' },
            stateDetail: { type: 'string', nullable: true },
            status: { type: 'string' },
            createdAt: { type: 'string' },
            updatedAt: { type: 'string' }
        },
        required: ['id', 'name', 'state'],
        additionalProperties: false
    })

    app.addSchema({
        $id: 'TimeseriesQwpConnection',
        type: 'object',
        properties: {
            protocol: { type: 'string' },
            host: { type: 'string' },
            port: { type: 'number' },
            authType: { type: 'string' },
            username: { type: 'string' },
            password: { type: 'string' },
            token: { type: 'string' },
            tlsVerify: { type: 'boolean' },
            tlsCa: { type: 'string' }
        },
        additionalProperties: false
    })

    app.addSchema({
        $id: 'TimeseriesDatabaseConnection',
        type: 'object',
        properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            state: { type: 'string' },
            stateDetail: { type: 'string', nullable: true },
            status: { type: 'string' },
            createdAt: { type: 'string' },
            updatedAt: { type: 'string' },
            connection: {
                type: 'object',
                properties: {
                    qwp: { $ref: 'TimeseriesQwpConnection' }
                }
            }
        },
        additionalProperties: false
    })

    /**
     * @param {Object} database TimeseriesDatabase instance
     * @param {string} [status] what the container driver reports for a ready server
     */
    function summary (database, status) {
        if (!database) {
            return null
        }
        const result = {
            id: database.hashid,
            name: database.name,
            state: database.state,
            stateDetail: database.stateDetail ?? null,
            createdAt: database.createdAt?.toISOString?.() ?? database.createdAt,
            updatedAt: database.updatedAt?.toISOString?.() ?? database.updatedAt
        }
        if (status) {
            result.status = status
        }
        return result
    }

    /**
     * @param {Object} database TimeseriesDatabase instance
     * @param {{qwp: Object}} connection the connection details a device would use
     * @param {string} [status] what the container driver reports for a ready server
     */
    function connection (database, connection, status) {
        return {
            ...summary(database, status),
            connection
        }
    }

    return {
        summary,
        connection
    }
}
