const axios = require('axios')
const semver = require('semver')

const subflow = require('./lib/subflow')

module.exports = async function (app) {
    app.addHook('preHandler', async (request, reply) => {
        if (request.params.teamId !== undefined || request.params.teamSlug !== undefined) {
            if (!request.team) {
                // For a :teamId route, we can now lookup the full team object
                request.team = await app.db.models.Team.byId(request.params.teamId)
                if (!request.team) {
                    reply.code(404).send({ code: 'not_found', error: 'Not Found' })
                    return
                }

                await request.team.ensureTeamTypeExists()
                if (!request.team.getFeatureProperty('npm', false)) {
                    reply.code(404).send({ code: 'not_found', error: 'Not Found' })
                    return
                }
            }
            if (!request.teamMembership && request.session.User) {
                request.teamMembership = await request.session.User.getTeamMembership(request.team.id)
            }
        }
    })

    /**
     * Get Teams npm packages
     * @name /api/v1/teams/:teamId/npm/packages
     * @static
     * @memberof forge.routes.api.team.npm
     */
    app.get('/npm/packages', {
        preHandler: app.needsPermission('team:packages:read'),
        schema: {
            summary: 'Gets the private packages owned by this team',
            tags: ['NPM Packages']
        }
    }, async (request, reply) => {
        try {
            if (app.config.npmRegistry?.url) {
                const packageList = await axios.get(`${app.config.npmRegistry?.url}/-/all`, {
                    // If we can swap this for a teams creds or token then the
                    // filtering will all be done in the npm repo
                    auth: {
                        username: app.config.npmRegistry.admin.username,
                        password: app.config.npmRegistry.admin.password
                    }
                })

                const packages = {}
                for (const package in packageList.data) {
                    if (package === '_updated') {
                        continue
                    }
                    if (package.startsWith(`@flowfuse-${request.params.teamId}/`)) {
                        packages[package] = packageList.data[package]
                    }
                }

                reply.send(packages)
            } else {
                reply.status(412).send({ error: 'npm_not_configured', message: 'NPM not configured' })
            }
        } catch (err) {
            reply.status(500).send({ error: 'unknown_error', message: err.toString() })
        }
    })

    /**
     * Delete one of the team's npm packages, including all of its versions
     * @name /api/v1/teams/:teamId/npm/packages/:packageName
     * @static
     * @memberof forge.routes.api.team.npm
     */
    app.delete('/npm/packages/:packageName', {
        preHandler: app.needsPermission('team:packages:manage'),
        schema: {
            summary: 'Deletes a private package owned by this team, including all of its versions',
            tags: ['NPM Packages'],
            params: {
                type: 'object',
                properties: {
                    teamId: { type: 'string' },
                    // The name without the team scope, the scope is always this team's
                    packageName: { type: 'string', pattern: '^[a-z0-9][a-z0-9._~-]*$' }
                }
            },
            response: {
                200: {
                    $ref: 'APIStatus'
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
        const registry = app.config.npmRegistry?.url
        if (!registry) {
            reply.status(412).send({ code: 'npm_not_configured', error: 'NPM not configured' })
            return
        }
        const { username, password } = app.config.npmRegistry.admin
        const name = `@flowfuse-${request.team.hashid}/${request.params.packageName}`

        try {
            // The delete needs the package's current revision, and a missing package should be a 404
            const existing = await axios.get(`${registry}/${name.replace('/', '%2f')}`, {
                auth: { username, password },
                validateStatus: status => status === 200 || status === 404
            })
            if (existing.status === 404) {
                reply.status(404).send({ code: 'not_found', error: 'Not Found' })
                return
            }

            // Verdaccio can answer 404 to a delete that worked, so that is not a failure here.
            // npm's own unpublish treats it the same way
            await axios.delete(`${registry}/${name.replace('/', '%2f')}/-rev/${existing.data._rev}`, {
                auth: { username, password },
                validateStatus: status => (status >= 200 && status < 300) || status === 404
            })
        } catch (err) {
            reply.status(500).send({ code: 'unexpected_error', error: err.toString() })
            return
        }

        await app.auditLog.Team.team.package.unpublished(request.session.User, null, request.team, { name })
        reply.send({ status: 'okay' })
    })

    /**
     * Uploads a NPM packaged subflow to teams private repo
     * @name /api/v1/teams/:teamId/npm/subflow
     * @static
     * @memberof forge.routes.api.team.npm
     */
    app.put('/npm/subflow', {
        preHandler: async (request, reply) => {
            if (request.session.ownerType !== 'project') {
                reply.code(401).send({ code: 'unauthorized', error: 'unauthorized' })
            }
            const project = await app.db.models.Project.byId(request.session.ownerId)
            if (request.params.teamId !== project.Team.hashid) {
                // AccesToken being used - but not owned by project in this team
                reply.code(404).send({ code: 'not_found', error: 'Not Found' })
                return // eslint-disable-line no-useless-return
            }
        },
        schema: {
            summary: 'Allows Subflow packages to be stored in the Team Registry',
            tags: ['NPM Package'],
            body: {
                type: 'object',
                properties: {
                    package: {
                        type: 'object',
                        properties: {
                            name: { type: 'string' },
                            version: { type: 'string' }
                        },
                        required: ['name', 'version'],
                        additionalProperties: true
                    },
                    subflow: {
                        type: 'object',
                        additionalProperties: true
                    }
                }
            },
            params: {
                type: 'object',
                properties: {
                    teamId: { type: 'string' }
                }
            },
            response: {
                200: {
                    type: 'object'
                },
                '4xx': {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const package = request.body.package
        const subflowJSON = request.body.subflow
        if (!package.name.startsWith(`@flowfuse-${request.team.hashid}/`)) {
            reply.status(403).send({ error: 'not_authorized', message: 'Not Authorized' })
            return
        }
        if (!semver.valid(package.version)) {
            reply.status(422).send({ error: 'bad_version', message: 'Invalid semver' })
            return
        }
        const upload = await subflow.buildUpdate(package, subflowJSON, app.config.npmRegistry.url)

        try {
            await axios.put(`${app.config.npmRegistry?.url}/${package.name}`, upload, {
                headers: {
                    'Content-Type': 'application/json'
                },
                auth: {
                    username: app.config.npmRegistry.admin.username,
                    password: app.config.npmRegistry.admin.password
                }
            })
            reply.status(204).send()
        } catch (err) {
            if (err.status === 409) {
                reply.status(409).send({})
            } else {
                reply.status(400).send({})
            }
        }
    })

    /**
     * Test is user already has a npm password
     *
     * @name /api/v1/teams/:teamId/npm/userToken
     * @memberof forge.routes.api.team.npm
     */
    app.get('/npm/userToken', {
        preHandler: app.needsPermission('team:packages:manage'),
        schema: {
            summary: 'Check if user already has a NPM auth token',
            tags: ['NPM packages'],
            params: {
                type: 'object',
                properties: {
                    teamId: { type: 'string' },
                    userId: { type: 'string' }
                }
            },
            response: {
                200: {
                    type: 'object'
                },
                404: {
                    type: 'object'
                },
                '4xx': {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const token = await app.db.models.AccessToken.findOne({
            where: {
                ownerType: 'npm',
                ownerId: `${request.session.User.username}`
            }
        })
        if (token) {
            reply.status(200).send({})
        } else {
            reply.status(404).send({})
        }
    })

    /**
     * create an Auth Token for user to generate a npm password
     *
     * @name /api/v1/teams/:teamId/npm/userToken
     * @memberof forge.routes.api.team.npm
     */
    app.post('/npm/userToken', {
        preHandler: app.needsPermission('team:packages:manage'),
        schema: {
            summary: 'Generate a new user password for NPM registry',
            tags: ['NPM packages'],
            params: {
                type: 'object',
                properties: {
                    teamId: { type: 'string' },
                    userId: { type: 'string' }
                }
            },
            response: {
                201: {
                    type: 'object',
                    properties: {
                        username: { type: 'string' },
                        token: { type: 'string' }
                    }
                },
                '4xx': {
                    $ref: 'APIError'
                }
            }
        }
    }, async (request, reply) => {
        const token = await app.db.controllers.AccessToken.createTokenForNPM(request.session.User, request.team, ['team:packages:manage'])
        reply.status(201).send(token)
    })

    /**
     * Get Team catalogue
     * @name /api/v1/teams/:teamId/npm/catalogue
     * @static
     * @memberof forge.routes.api.team.npm
     */
    app.get('/npm/catalogue', {
        config: {
            allowAnonymous: true
        }
    }, async (request, reply) => {
        if (request.params.teamId && (request.query.device || request.query.instance)) {
            const team = await app.db.models.Team.byId(request.params.teamId)

            let clientTeam
            if (request.query.device) {
                const device = await app.db.models.Device.byId(request.query.device)
                if (device) {
                    clientTeam = device.Team.hashid
                }
            } else if (request.query.instance) {
                const instance = await app.db.models.Project.byId(request.query.instance)
                if (instance) {
                    clientTeam = instance.Team.hashid
                }
            }
            // Might not need the first test as undefined !== teamid...
            if (!clientTeam || clientTeam !== request.params.teamId) {
                reply.status(401).send({ error: 'not_authorized', message: 'Not Authorized' })
                return
            }

            try {
                const packageList = await axios.get(`${app.config.npmRegistry?.url}/-/all`, {
                    // If we can swap this for a teams creds or token then the
                    // filtering will all be done in the npm repo
                    auth: {
                        username: app.config.npmRegistry.admin.username,
                        password: app.config.npmRegistry.admin.password
                    }
                })

                const modules = []
                for (const package in packageList.data) {
                    if (package === '_updated') {
                        continue
                    }
                    if (package.startsWith(`@flowfuse-${request.params.teamId}/`)) {
                        modules.push({
                            id: package,
                            description: packageList.data[package].description,
                            version: packageList.data[package]['dist-tags'].latest,
                            updated_at: packageList.data[package].time.modified,
                            keywords: packageList.data[package].keywords
                        })
                    }
                }

                reply.header('Access-Control-Allow-Origin', '*')
                reply.send({
                    name: `FlowFuse Team ${team.name} catalogue`,
                    updated_at: '2025-02-23T11:00:00.000Z',
                    modules
                })
            } catch (err) {
                reply.status(500).send({ error: 'unknown_error', message: err.toString() })
            }
        } else {
            reply.status(404).send({ error: 'not_found', message: 'not found' })
        }
    })
}
