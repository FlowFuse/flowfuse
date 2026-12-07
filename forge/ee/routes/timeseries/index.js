/**
 * Team time-series database
 *
 * A team has at most one QuestDB server, created by the container driver.
 *
 * @namespace timeseries
 * @memberof forge.ee.routes
 */
const { TimeseriesError } = require('../../lib/timeseries/wrapper')

module.exports = async function (app) {
    // All routes are relative to /api/v1/teams/:teamId/timeseries

    app.addHook('preHandler', async (request, reply) => {
        if (!app.timeseries) {
            return reply.status(404).send({ code: 'not_found', error: 'Not Found - time-series databases are not configured' })
        }
        if (!request.team) {
            request.team = await app.db.models.Team.byId(request.params.teamId)
            if (!request.team) {
                return reply.status(404).send({ code: 'not_found', error: 'Not Found' })
            }
        }
        await request.team.ensureTeamTypeExists()
        if (!request.team.getFeatureProperty('timeseries', false)) {
            return reply.status(404).send({ code: 'not_found', error: 'Not Found - the time-series database is not enabled for this team' })
        }
        if (!request.teamMembership && request.session?.User) {
            request.teamMembership = await request.session.User.getTeamMembership(request.team.id)
        }
        if (request.params.databaseId !== undefined) {
            request.timeseriesDatabase = await app.db.models.TimeseriesDatabase.byId(request.team.id, request.params.databaseId)
            if (!request.timeseriesDatabase) {
                return reply.status(404).send({ code: 'not_found', error: 'Not Found' })
            }
        }
    })

    app.setErrorHandler((err, request, reply) => {
        if (err instanceof TimeseriesError || err.code === 'invalid_request') {
            return reply.status(err.statusCode || 400).send({ code: err.code, error: err.message })
        }
        if (err.validation) {
            return reply.status(400).send({ code: 'invalid_request', error: err.message })
        }
        app.log.error(err)
        reply.status(500).send({ code: 'unexpected_error', error: 'Unexpected error' })
    })

    function canSeeConnection (request) {
        return app.hasPermission(request.teamMembership, 'team:timeseries:create') || request.session.User?.admin
    }

    /**
     * What the team can do on this platform, for the UI
     * @name /api/v1/teams/:teamId/timeseries
     */
    app.get('/', {
        preHandler: app.needsPermission('team:timeseries:list'),
        schema: {
            summary: 'Get the team time-series database',
            tags: ['Timeseries'],
            response: {
                200: {
                    type: 'object',
                    properties: {
                        databases: { type: 'array', items: { $ref: 'TimeseriesDatabaseSummary' } },
                        platform: {
                            type: 'object',
                            properties: {
                                managed: { type: 'boolean' },
                                shared: { type: 'boolean' }
                            }
                        }
                    }
                },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = await app.db.models.TimeseriesDatabase.byTeamId(request.team.id)
        reply.send({
            databases: database ? [app.db.views.TimeseriesDatabase.summary(database)] : [],
            platform: {
                managed: app.timeseries.canManage,
                shared: app.timeseries.shared
            }
        })
    })

    /**
     * Create the team's server
     * @name /api/v1/teams/:teamId/timeseries
     */
    app.post('/', {
        preHandler: app.needsPermission('team:timeseries:create'),
        schema: {
            summary: 'Create the team time-series database',
            tags: ['Timeseries'],
            body: {
                type: 'object',
                properties: {
                    name: { type: 'string', maxLength: 100 }
                },
                additionalProperties: false
            },
            response: {
                202: {
                    type: 'object',
                    properties: {
                        database: { $ref: 'TimeseriesDatabaseSummary' }
                    }
                },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        let database
        try {
            database = await app.timeseries.createManaged(request.team, request.body)
        } catch (err) {
            await app.auditLog.Team.timeseries.database.created(request.session.User, err, request.team, { name: request.body.name || 'Time-series' })
            throw err
        }
        // Provisioning carries on in the background, so take the summary before it moves on
        const summary = app.db.views.TimeseriesDatabase.summary(database)
        await app.auditLog.Team.timeseries.database.created(request.session.User, null, request.team, database)
        reply.status(202).send({ database: summary })
    })

    /**
     * Team owners also get the connection details a device would use
     * @name /api/v1/teams/:teamId/timeseries/:databaseId
     */
    app.get('/:databaseId', {
        preHandler: app.needsPermission('team:timeseries:list'),
        schema: {
            summary: 'Get the team time-series database',
            tags: ['Timeseries'],
            response: {
                200: {
                    anyOf: [
                        { $ref: 'TimeseriesDatabaseConnection' },
                        { $ref: 'TimeseriesDatabaseSummary' }
                    ]
                },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = request.timeseriesDatabase
        if (canSeeConnection(request) && database.state === 'ready') {
            return reply.send(app.db.views.TimeseriesDatabase.connection(database, app.timeseries.connectionForOwner(database)))
        }
        reply.send(app.db.views.TimeseriesDatabase.summary(database))
    })

    /**
     * Rename the server
     * @name /api/v1/teams/:teamId/timeseries/:databaseId
     */
    app.put('/:databaseId', {
        preHandler: app.needsPermission('team:timeseries:edit'),
        schema: {
            summary: 'Update the team time-series database',
            tags: ['Timeseries'],
            body: {
                type: 'object',
                properties: {
                    name: { type: 'string', maxLength: 100 }
                },
                additionalProperties: false
            },
            response: {
                200: { $ref: 'TimeseriesDatabaseSummary' },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = request.timeseriesDatabase
        const updates = new app.auditLog.formatters.UpdatesCollection()
        if (request.body.name && request.body.name !== database.name) {
            updates.push('name', database.name, request.body.name)
            database.name = request.body.name
            await database.save()
            app.timeseries.notify(database, 'updated')
        }
        const summary = app.db.views.TimeseriesDatabase.summary(database)
        if (updates.length) {
            await app.auditLog.Team.timeseries.database.updated(request.session.User, null, request.team, database, updates)
        }
        reply.send(summary)
    })

    /**
     * @name /api/v1/teams/:teamId/timeseries/:databaseId/rotate-credentials
     */
    app.post('/:databaseId/rotate-credentials', {
        preHandler: app.needsPermission('team:timeseries:edit'),
        schema: {
            summary: 'Generate new credentials for the managed time-series database',
            tags: ['Timeseries'],
            response: {
                202: { $ref: 'TimeseriesDatabaseSummary' },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = await app.timeseries.rotateCredentials(request.timeseriesDatabase)
        const summary = app.db.views.TimeseriesDatabase.summary(database)
        await app.auditLog.Team.timeseries.database.credentialsRotated(request.session.User, null, request.team, database)
        reply.status(202).send(summary)
    })

    /**
     * Starts a server that was suspended when the team's trial ended without billing
     * @name /api/v1/teams/:teamId/timeseries/:databaseId/resume
     */
    app.post('/:databaseId/resume', {
        preHandler: app.needsPermission('team:timeseries:edit'),
        schema: {
            summary: 'Resume the managed time-series database after a trial ended',
            tags: ['Timeseries'],
            response: {
                202: { $ref: 'TimeseriesDatabaseSummary' },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        if (request.team.suspended) {
            return reply.status(409).send({ code: 'team_suspended', error: 'The team is suspended' })
        }
        const database = await app.timeseries.resumeAfterTrial(request.timeseriesDatabase)
        const summary = app.db.views.TimeseriesDatabase.summary(database)
        await app.auditLog.Team.timeseries.database.resumed(request.session.User, null, request.team, database, 'trial_ended')
        reply.status(202).send(summary)
    })

    /**
     * Platform administrators move a managed server to another image
     * @name /api/v1/teams/:teamId/timeseries/:databaseId/upgrade
     */
    app.post('/:databaseId/upgrade', {
        preHandler: async (request, reply) => {
            if (!request.session.User?.admin) {
                return reply.status(403).send({ code: 'forbidden', error: 'Only administrators can upgrade a time-series database' })
            }
        },
        schema: {
            summary: 'Upgrade the managed time-series database image',
            tags: ['Timeseries'],
            body: {
                type: 'object',
                properties: {
                    image: { type: 'string' },
                    force: { type: 'boolean' }
                },
                additionalProperties: false
            },
            response: {
                202: { $ref: 'TimeseriesDatabaseSummary' },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = request.timeseriesDatabase
        const previous = database.image
        const updates = new app.auditLog.formatters.UpdatesCollection()
        try {
            await app.timeseries.upgrade(database, request.body?.image, { force: request.body?.force })
        } catch (err) {
            await app.auditLog.Team.timeseries.database.upgraded(request.session.User, err, request.team, database)
            throw err
        }
        const image = request.body?.image || app.timeseries.image
        updates.push('image', previous, image)
        const summary = app.db.views.TimeseriesDatabase.summary(database)
        await app.auditLog.Team.timeseries.database.upgraded(request.session.User, null, request.team, database, updates)
        reply.status(202).send(summary)
    })

    /**
     * The server is deleted with its data.
     * @name /api/v1/teams/:teamId/timeseries/:databaseId
     */
    app.delete('/:databaseId', {
        preHandler: app.needsPermission('team:timeseries:delete'),
        schema: {
            summary: 'Delete the time-series database',
            tags: ['Timeseries'],
            response: {
                202: { $ref: 'APIStatus' },
                '4xx': { $ref: 'APIError' }
            }
        }
    }, async (request, reply) => {
        const database = request.timeseriesDatabase
        await app.timeseries.remove(database)
        await app.auditLog.Team.timeseries.database.deleted(request.session.User, null, request.team, database)
        reply.status(202).send({ status: 'okay' })
    })
}
