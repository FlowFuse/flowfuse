const { requestContext } = require('@fastify/request-context')
const fp = require('fastify-plugin')

const mcpToolPermissions = require('../../lib/mcpToolPermissions')
const { Permissions } = require('../../lib/permissions')
const { Roles } = require('../../lib/roles.js')

/**
 * Check whether a PAT's teamScopes allow access to the given team.
 * @param {object|null} pat - The PAT metadata object (from session or requestContext)
 * @param {string} teamHashId - The hashid of the team being accessed
 * @returns {boolean} true if access is allowed, false if denied
 */
function patAllowsTeam (pat, teamHashId) {
    if (!pat.teamScopes) {
        return true
    }
    return pat.teamScopes.some(scope => Object.prototype.hasOwnProperty.call(scope, teamHashId))
}

/**
 * Check whether a PAT's readOnly flag allows the given permission.
 * @param {object|null} pat - The PAT metadata object
 * @param {string} scope - The permission scope string
 * @returns {boolean} true if access is allowed, false if denied
 */
function patAllowsWrite (pat, scope) {
    if (!pat.readOnly) {
        return true
    }
    const permission = Permissions[scope]
    return !permission || permission.access === 'read'
}

/**
 * Build a predicate that drops out-of-scope teams from user-scoped list
 * responses, where there is no single team for the preHandler PAT check to
 * gate on.
 * @param {object} request - The Fastify request
 * @returns {((teamHashId: string) => boolean)|null} a predicate returning true
 *   for in-scope teams, or null when the caller is not a team-scoped PAT
 */
function patTeamScopeFilter (request) {
    const pat = request.session.pat
    if (!pat || !pat.teamScopes) {
        return null
    }
    return (teamHashId) => patAllowsTeam(pat, teamHashId)
}

/**
 * Resolve the team hashid a request is acting on.
 *
 * PATs are team-scoped, but entity-addressed routes set the entity, not
 * request.team, so resolve the team from whatever the route loaded (the entity's
 * team, falling back to the team membership).
 * @param {object} app - The forge app instance
 * @param {object} request - The Fastify request
 * @returns {string|null} the team hashid, or null when there is no team context
 */
function resolveRequestTeamHashid (app, request) {
    const loadedTeam = request.team || request.application?.Team || request.project?.Team || request.device?.Team
    if (loadedTeam?.hashid) {
        return loadedTeam.hashid
    }
    const teamId = request.teamMembership?.TeamId ?? request.owner?.TeamId ?? request.teamId
    if (teamId !== undefined && teamId !== null) {
        return app.db.models.Team.encodeHashid(teamId)
    }
    return null
}
// For device/project tokens, list the scopes they implicitly have.
// This will allow us to add scopes to existing tokens without having to update
// them (as that requires reprovisioning of devices and restaging of projects)
const IMPLICIT_TOKEN_SCOPES = {
    device: [
        'team:projects:list', // permit a device being edited via a tunnel in developer mode to list projects
        'library:entry:create', // permit a device being edited via a tunnel in developer mode to create library entries
        'library:entry:list', // permit a device being edited via a tunnel in developer mode to list library entries
        'broker:clients:list', // permit ff-mqtt nodes to list broker clients
        'broker:clients:link', // permit ff-mqtt nodes to link broker clients
        'team:schema:list', // permit nr-schema-nodes to read the team's data schemas
        'assistant:call' // permit access to assistant
    ],
    project: [
        'user:read',
        'project:flows:view',
        'project:flows:edit',
        'team:projects:list',
        'library:entry:create',
        'library:entry:list',
        'broker:clients:list',
        'broker:clients:link',
        'team:schema:list', // permit nr-schema-nodes to read the team's data schemas
        'assistant:call' // permit access to assistant
    ]
}

module.exports = fp(async function (app, opts) {
    function hasPermission (teamMembership, scope, context) {
        if (!teamMembership) {
            return false
        }

        // PAT scope enforcement via requestContext (set during auth).
        const isPAT = requestContext.get('isPAT')
        if (isPAT) {
            const pat = requestContext.get('pat')
            if (!patAllowsWrite(pat, scope)) {
                return false
            }
            const teamHashId = app.db.models.Team.encodeHashid(teamMembership.TeamId)
            if (!patAllowsTeam(pat, teamHashId)) {
                return false
            }
        }

        let userRole = teamMembership.role
        // Granular RBAC; if the request provides an application context for the request, check against
        // the teamMembership.permissions object
        if (app.config.features.enabled('rbacApplication')) {
            const application = context?.application?.hashid || context?.applicationId
            if (application && teamMembership.permissions?.applications?.[application] !== undefined) {
                userRole = teamMembership.permissions.applications[application]
            }
        }
        const permission = Permissions[scope]
        return userRole >= permission.role
    }
    function needsPermission (scope) {
        if (!Permissions[scope]) {
            throw new Error(`Unrecognised scope requested: '${scope}'`)
        }
        return async (request, reply) => {
            // Gate third-party MCP callers on the resolved team's ai/mcpThirdParty features.
            // The team comes from the route (team/application/instance/device), never from
            // tool arguments; with no team context the request is not gated.
            const sourceContext = requestContext.get('sourceContext')
            if (sourceContext?.source === 'mcp') {
                const loadedTeam = request.team || request.application?.Team || request.project?.Team || request.device?.Team
                const teamId = loadedTeam?.id ?? request.teamMembership?.TeamId
                if (teamId !== undefined && teamId !== null) {
                    // getFeatureProperty falls back to the team type, so ensure the
                    // type is loaded, re-fetching only when it isn't already.
                    const team = loadedTeam?.TeamType ? loadedTeam : await app.db.models.Team.byId(teamId)
                    if (team && !team.getFeatureProperty('ai', true)) {
                        reply.code(403).send({
                            code: 'unauthorized',
                            error: 'AI features are disabled for this team. A team owner can re-enable AI Features from Team Settings > Danger.'
                        })
                        throw new Error()
                    }
                    if (team && !team.getFeatureProperty('mcpThirdParty', true)) {
                        reply.code(403).send({
                            code: 'unauthorized',
                            error: 'MCP access is disabled for this team. A team owner can re-enable MCP access from Team Settings > Danger.'
                        })
                        throw new Error()
                    }
                }

                const tool = sourceContext.toolName && app.comms?.platformAutomation?.findTool(sourceContext.toolName)
                if (tool) {
                    const category = mcpToolPermissions.classOf(tool.annotations)
                    const teamHashid = resolveRequestTeamHashid(app, request)
                    const permissions = mcpToolPermissions.forSession(request.session)
                    const allowed = teamHashid
                        ? mcpToolPermissions.resolve(permissions, teamHashid, 'platform', category)
                        : mcpToolPermissions.anyTeamAllows(permissions, 'platform', category)
                    if (!allowed) {
                        reply.code(403).send({ code: 'unauthorized', error: `The token's permissions don't allow ${category} access to platform tools` })
                        throw new Error()
                    }
                }
            }
            if (!request.session.scope && request.session.User && request.session.User.admin) {
                // Admins get to have all the fun - as long as they are logged in and not
                // using an access-token which has a reduced scope.
                // For PATs without adminOptIn, the admin flag is already stripped
                // at the auth layer, but we double-check here as defense in depth.
                if (!request.session.pat || request.session.pat.adminOptIn) {
                    // Even with admin bypass, PAT readOnly and teamScope still apply
                    if (request.session.pat) {
                        if (!patAllowsWrite(request.session.pat, scope)) {
                            reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                            throw new Error()
                        }
                        const teamHashid = resolveRequestTeamHashid(app, request)
                        if (teamHashid && !patAllowsTeam(request.session.pat, teamHashid)) {
                            reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                            throw new Error()
                        }
                    }
                    return
                }
            }
            // A user has permission based on:
            // - the resource they are accessing
            // - the action they want to perform

            // For all Team based permissions, the request should already have
            // request.team and request.teamMembership set
            const permission = Permissions[scope]
            if (permission.role === Roles.Admin && !request.session.User.admin && !permission.self) {
                // Requires admin user
                reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                throw new Error()
            } else if (app.settings.get(scope) === false) {
                // Permission disabled via admin settings
                reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                throw new Error()
            } else if (permission.role && permission.role !== Roles.Admin && (!request.session.scope || request.session.ownerType === 'user' || request.session.ownerType === 'user:expert-mcp')) {
                // The user is required to have a role in the team associated with
                // this request
                if (!request.teamMembership) {
                    reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                    throw new Error()
                }
                // A user operating on themselves does not need the role, but the
                // token checks below still apply
                const isSelf = permission.self && request.user && request.user.id === request.session.User?.id
                if (!isSelf) {
                    let userRole = request.teamMembership.role
                    if (app.config.features.enabled('rbacApplication')) {
                        // Granular RBAC; if the request provides an application context for the request, check against
                        // the teamMembership.permissions object
                        const application = request.application?.hashid || request.applicationId
                        if (application && request.teamMembership.permissions?.applications?.[application] !== undefined) {
                            userRole = request.teamMembership.permissions.applications[application]
                        }
                    }
                    // console.log(request.url, scope, request.teamMembership.role, userRole)
                    if (userRole < permission.role) {
                        reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                        throw new Error()
                    }
                }
            } else if (permission.self) {
                // A request outside the context of a team.
                if (!request.session.User) {
                    reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                    throw new Error()
                }
                if (request.user) {
                    // This request is in the context of a user. Ensure it is the
                    // session user
                    if (request.user.id !== request.session.User?.id) {
                        reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                        throw new Error()
                    }
                }
            }
            // PAT scope enforcement: check team scope and read-only restrictions.
            // This runs after the standard permission checks pass, as an
            // additional restriction layer for PAT-authenticated requests.
            if (request.session.pat) {
                const teamHashid = resolveRequestTeamHashid(app, request)
                if (teamHashid && !patAllowsTeam(request.session.pat, teamHashid)) {
                    reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                    throw new Error()
                }
                if (!patAllowsWrite(request.session.pat, scope)) {
                    reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                    throw new Error()
                }
            }
            if (request.session.scope) {
                // All things being equal, the user does have this permission
                // But they are using an access_token that could be scoped down
                // We also need to check against the list of implicit scopes for
                // a given token type (ie device/project)

                if (!request.session.scope.includes(scope) &&
                    (!IMPLICIT_TOKEN_SCOPES[request.session.ownerType] || !IMPLICIT_TOKEN_SCOPES[request.session.ownerType].includes(scope))) {
                    reply.code(403).send({ code: 'unauthorized', error: 'unauthorized' })
                    throw new Error()
                }
            }
        }
    }

    function canAccessDeviceEditor (request, applicationId) {
        return hasPermission(request.teamMembership, 'device:editor', { applicationId })
    }

    app.decorate('hasPermission', hasPermission)
    app.decorate('canAccessDeviceEditor', canAccessDeviceEditor)
    app.decorate('needsPermission', needsPermission)
    app.decorate('patTeamScopeFilter', patTeamScopeFilter)
}, { name: 'app.routes.auth.permissions' })
