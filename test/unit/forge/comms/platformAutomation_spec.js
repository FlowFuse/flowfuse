const { AsyncLocalStorage } = require('node:async_hooks')

const Sentry = require('@sentry/node')
const should = require('should') // eslint-disable-line
const sinon = require('sinon')

const setup = require('../routes/setup')

const FF_UTIL = require('flowforge-test-utils')
const { PlatformAutomationHandler } = FF_UTIL.require('forge/comms/platformAutomation')
const { setMcpSessionToken } = FF_UTIL.require('forge/comms/utils/mcpSessionToken')

describe('PlatformAutomationHandler', function () {
    const license = 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6ImZkNDFmNmRjLTBmM2QtNGFmNy1hNzk0LWIyNWFhNGJmYTliZCIsInZlciI6IjIwMjQtMDMtMDQiLCJpc3MiOiJGbG93Rm9yZ2UgSW5jLiIsInN1YiI6IkZsb3dGdXNlIERldmVsb3BtZW50IiwibmJmIjoxNzMwNjc4NDAwLCJleHAiOjIwNzc3NDcyMDAsIm5vdGUiOiJEZXZlbG9wbWVudC1tb2RlIE9ubHkuIE5vdCBmb3IgcHJvZHVjdGlvbiIsInVzZXJzIjoxMCwidGVhbXMiOjEwLCJpbnN0YW5jZXMiOjEwLCJtcXR0Q2xpZW50cyI6NiwidGllciI6ImVudGVycHJpc2UiLCJkZXYiOnRydWUsImlhdCI6MTczMDcyMTEyNH0.02KMRf5kogkpH3HXHVSGprUm0QQFLn21-3QIORhxFgRE9N5DIE8YnTH_f8W_21T6TlYbDUmf4PtWyj120HTM2w'

    let app
    let handler

    function mockClient () {
        const handlers = {}
        return {
            on: (event, callback) => { handlers[event] = callback },
            emit: function () {
                const evt = arguments[0]
                const args = Array.prototype.slice.call(arguments, 1)
                handlers[evt].apply(null, args)
            }
        }
    }

    function invokeToolCall ({ userId, toolName, args, meta, scope, mcpSessionId }) {
        return new Promise((resolve) => {
            const onSuccess = (result) => resolve({ ok: true, result })
            const onError = (message, code, err) => resolve({ ok: false, message, code, err })
            handler.eventHandler(
                {
                    userId,
                    mcpSessionId,
                    command: 'mcp-call-tool',
                    data: { name: toolName, input: args || {} },
                    meta,
                    scope
                },
                onSuccess,
                onError
            )
        })
    }

    function invokeAgentActionPending ({ userId, op, action, entityType, entityId, module, toolName, mcpSessionId }) {
        return new Promise((resolve) => {
            const onSuccess = (result) => resolve({ ok: true, result })
            const onError = (message, code, err) => resolve({ ok: false, message, code, err })
            handler.eventHandler(
                {
                    userId,
                    mcpSessionId,
                    command: 'agent-action-pending',
                    data: { op, action, entityType, entityId, module, toolName }
                },
                onSuccess,
                onError
            )
        })
    }

    function invokeGetFeatures ({ hashOnly } = {}) {
        return new Promise((resolve) => {
            const onSuccess = (result) => resolve({ ok: true, result })
            const onError = (message, code, err) => resolve({ ok: false, message, code, err })
            handler.eventHandler(
                {
                    command: 'mcp-get-features',
                    data: hashOnly ? { hashOnly: true } : {}
                },
                onSuccess,
                onError
            )
        })
    }

    before(async function () {
        app = await setup({
            license,
            ai: { enabled: true },
            expert: { enabled: true }
        })
    })

    after(async function () {
        await app.close()
    })

    beforeEach(function () {
        const client = mockClient()
        handler = PlatformAutomationHandler(app, client)
    })

    afterEach(function () {
        sinon.restore()
    })

    describe('Sentry scope isolation', function () {
        it('sets the Sentry user inside an isolated scope', async function () {
            const isolated = new AsyncLocalStorage()
            sinon.stub(Sentry, 'withIsolationScope').callsFake(callback => isolated.run(true, callback))
            const setUserIsolated = []
            sinon.stub(Sentry, 'setUser').callsFake(() => setUserIsolated.push(isolated.getStore() === true))
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            setUserIsolated.should.eql([true])
        })
    })

    describe('source context nonce injection', function () {
        it('mints a nonce with source mcp:expert and the correct toolName', async function () {
            const createSpy = sinon.spy(app.nonceStore, 'createSourceNonce')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            createSpy.calledOnce.should.be.true()
            const nonceArgs = createSpy.firstCall.args[0]
            nonceArgs.should.have.property('source', 'mcp:expert')
            nonceArgs.should.have.property('toolName', 'platform_list_teams')
        })

        it('passes the nonce as x-ff-source-nonce header in the injected request', async function () {
            const injectSpy = sinon.spy(app, 'inject')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            injectSpy.calledOnce.should.be.true()
            const injectOpts = injectSpy.firstCall.args[0]
            injectOpts.headers.should.have.property('x-ff-source-nonce')
            injectOpts.headers['x-ff-source-nonce'].should.be.a.String()
            injectOpts.headers['x-ff-source-nonce'].should.match(/^[a-f0-9]{32}$/)
        })

        it('mints a fresh nonce per inject call', async function () {
            const createSpy = sinon.spy(app.nonceStore, 'createSourceNonce')
            const tool = handler.findTool('platform_list_teams')

            // Call twice
            await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })
            await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            createSpy.callCount.should.be.greaterThanOrEqual(2)
        })

        it('includes authorization header with the platform token', async function () {
            const injectSpy = sinon.spy(app, 'inject')
            const tool = handler.findTool('platform_list_teams')

            await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            injectSpy.calledOnce.should.be.true()
            const injectOpts = injectSpy.firstCall.args[0]
            injectOpts.headers.should.have.property('authorization')
            injectOpts.headers.authorization.should.startWith('Bearer ')
        })
    })

    describe('third-party session token', function () {
        const MCP_SESSION_TOKEN_CACHE = 'mcp-session-token'

        afterEach(async function () {
            const cache = app.caches.getCache(MCP_SESSION_TOKEN_CACHE)
            await cache.del(`${app.adminUser.hashid}:session-with-token`)
            await cache.del('another-user:session-with-token')
        })

        it('injects the caller PAT and marks source mcp when the door recorded a token', async function () {
            const { token: callerToken } = await app.expert.mcp.getOrCreatePlatformToken(app.adminUser)
            await setMcpSessionToken(app, app.adminUser.hashid, 'session-with-token', callerToken)

            const platformTokenSpy = sinon.spy(app.expert.mcp, 'getOrCreatePlatformToken')
            const injectSpy = sinon.spy(app, 'inject')
            const nonceSpy = sinon.spy(app.nonceStore, 'createSourceNonce')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                mcpSessionId: 'session-with-token',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            platformTokenSpy.called.should.be.false()
            injectSpy.firstCall.args[0].headers.authorization.should.equal(`Bearer ${callerToken}`)
            nonceSpy.firstCall.args[0].should.have.property('source', 'mcp')
        })

        it('mints a platform token and marks source mcp:expert when the session has no recorded token', async function () {
            const platformTokenSpy = sinon.spy(app.expert.mcp, 'getOrCreatePlatformToken')
            const nonceSpy = sinon.spy(app.nonceStore, 'createSourceNonce')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                mcpSessionId: 'session-without-token',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            platformTokenSpy.calledOnce.should.be.true()
            nonceSpy.firstCall.args[0].should.have.property('source', 'mcp:expert')
        })

        it('rejects a third-party call whose token was not recorded instead of minting a platform token', async function () {
            const platformTokenSpy = sinon.spy(app.expert.mcp, 'getOrCreatePlatformToken')
            const injectSpy = sinon.spy(app, 'inject')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                mcpSessionId: 'session-without-token',
                meta: { toolDefinition: { annotations: tool.annotations }, scope: { readOnly: true, teams: [] } }
            })

            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_SESSION_TOKEN_MISSING')
            platformTokenSpy.called.should.be.false()
            injectSpy.called.should.be.false()
        })

        it("does not use a token recorded under another user's session", async function () {
            await setMcpSessionToken(app, 'another-user', 'session-with-token', 'another-users-token')

            const injectSpy = sinon.spy(app, 'inject')
            const tool = handler.findTool('platform_list_teams')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_list_teams',
                mcpSessionId: 'session-with-token',
                meta: { toolDefinition: { annotations: tool.annotations }, scope: { readOnly: false, teams: [] } }
            })

            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_SESSION_TOKEN_MISSING')
            injectSpy.called.should.be.false()
        })
    })

    describe('platform_get_remote_instance_status', function () {
        let device
        before(async function () {
            device = await app.factory.createDevice({ name: 'status-device' }, app.team)
        })
        after(async function () {
            await device.destroy()
        })
        afterEach(function () {
            delete app.comms
        })

        it('forwards device comms to the tool so it can query live state', async function () {
            app.comms = {
                devices: {
                    sendCommandAwaitReply: sinon.stub().resolves({ state: 'running', health: 'ok', snapshot: 'snapshot-1' })
                }
            }
            const tool = handler.findTool('platform_get_remote_instance_status')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_get_remote_instance_status',
                args: { teamId: app.team.hashid, remoteInstanceId: device.hashid },
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            res.result.should.have.property('state', 'running')
            app.comms.devices.sendCommandAwaitReply.calledOnce.should.be.true()
            app.comms.devices.sendCommandAwaitReply.firstCall.args[0].should.equal(app.team.hashid)
            app.comms.devices.sendCommandAwaitReply.firstCall.args[1].should.equal(device.hashid)
        })

        it('returns a structured error, not a false "comms unavailable", when no comms is configured', async function () {
            delete app.comms
            const tool = handler.findTool('platform_get_remote_instance_status')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_get_remote_instance_status',
                args: { teamId: app.team.hashid, remoteInstanceId: device.hashid },
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            // A missing comms stack is a real failure, so it must arrive as an error envelope.
            // Returned as a bare { error } object it had no statusCode, so formatResponse
            // passed it through as a successful result.
            res.ok.should.be.true()
            res.result.should.have.property('isError', true)
            res.result.should.have.property('code', 503)
            res.result.content.code.should.equal('unexpected_error')
            res.result.content.error.should.match(/Device communications are not available/)
        })
    })

    describe('empty success reply', function () {
        it('reports a route that answers success with an empty body as okay', async function () {
            const tool = handler.findTool('platform_instance_action')
            // The test instance was never started, so skip the stop part of restartStack
            await app.project.update({ state: 'suspended' })

            // The restartStack route replies with a bare reply.send()
            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_instance_action',
                args: { instanceId: app.project.id, instanceType: 'hosted', action: 'restartStack' },
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()
            res.result.should.eql({ status: 'okay' })
        })
    })

    describe('unknown user', function () {
        it('errors instead of reporting a silent empty success', async function () {
            const tool = handler.findTool('platform_get_active_user')

            const res = await invokeToolCall({
                userId: 'not-a-real-user-hashid',
                toolName: 'platform_get_active_user',
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            // The tool-call branch used to be wrapped in a bare `if (user)` with no else, so an
            // unresolvable userId left result as {} and fired onSuccess - a call that appeared to
            // succeed while doing nothing at all.
            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_USER_NOT_FOUND')
        })
    })

    describe('caller scope', function () {
        const mcpSessionId = 'caller-scope-session'

        // A scope only comes with a third-party call, which runs under the PAT the door recorded
        beforeEach(async function () {
            const { token } = await app.expert.mcp.getOrCreatePlatformToken(app.adminUser)
            await setMcpSessionToken(app, app.adminUser.hashid, mcpSessionId, token)
        })

        afterEach(async function () {
            await app.caches.getCache('mcp-session-token').del(`${app.adminUser.hashid}:${mcpSessionId}`)
        })

        function callActiveUser (message) {
            const tool = handler.findTool('platform_get_active_user')
            return invokeToolCall({
                ...message,
                userId: app.adminUser.hashid,
                toolName: 'platform_get_active_user',
                meta: { toolDefinition: { annotations: tool.annotations }, ...message.meta }
            })
        }

        it('passes the caller scope through to the tool handler', async function () {
            const res = await callActiveUser({ mcpSessionId, scope: { readOnly: true, teams: [app.team.hashid] } })

            res.ok.should.be.true()
            res.result.should.have.property('username', app.adminUser.username)
            res.result.token.should.eql({ readOnly: true, allTeams: false, teams: [app.team.hashid] })
        })

        it('accepts the caller scope on meta', async function () {
            const res = await callActiveUser({ mcpSessionId, meta: { scope: { readOnly: true, teams: [] } } })

            res.ok.should.be.true()
            res.result.token.should.eql({ readOnly: true, allTeams: true, teams: [] })
        })

        it('treats a call with no scope as full user access', async function () {
            const res = await callActiveUser({})

            res.ok.should.be.true()
            res.result.token.should.eql({ readOnly: false, allTeams: true, teams: [] })
        })
    })

    describe('mcp-get-features', function () {
        it('returns the tool list along with a catalogHash', async function () {
            const res = await invokeGetFeatures()

            res.ok.should.be.true()
            res.result.should.have.property('tools').which.is.an.Array()
            res.result.tools.length.should.be.greaterThan(0)
            res.result.should.have.property('catalogHash').which.is.a.String()
            res.result.catalogHash.should.match(/^\d+-\d+-[0-9a-f]+$/)
        })

        it('returns only the catalogHash when hashOnly is set, omitting tools', async function () {
            const res = await invokeGetFeatures({ hashOnly: true })

            res.ok.should.be.true()
            res.result.should.have.property('catalogHash').which.is.a.String()
            res.result.should.not.have.property('tools')
        })

        it('returns the same catalogHash for both hashOnly and full requests', async function () {
            const full = await invokeGetFeatures()
            const hashOnly = await invokeGetFeatures({ hashOnly: true })

            full.result.catalogHash.should.equal(hashOnly.result.catalogHash)
        })

        it('returns a deterministic catalogHash across repeated calls', async function () {
            const first = await invokeGetFeatures()
            const second = await invokeGetFeatures()

            first.result.catalogHash.should.equal(second.result.catalogHash)
        })

        it('returns the same catalogHash from a freshly constructed handler for the same catalog', async function () {
            const otherHandler = PlatformAutomationHandler(app, mockClient())

            const res = await invokeGetFeatures()
            const otherHash = otherHandler.getCatalogHash()

            res.result.catalogHash.should.equal(otherHash)
        })

        it('getCatalogHash() matches the catalogHash returned over the event handler', async function () {
            const res = await invokeGetFeatures()

            handler.getCatalogHash().should.equal(res.result.catalogHash)
        })
    })

    describe('agent-action-pending', function () {
        const CACHE_NAME = 'agent-action-pending'
        const usedKeys = []

        function cache () {
            return app.caches.getCache(CACHE_NAME)
        }

        function keyFor ({ entityType = 'p', entityId = app.project.id, action, module }) {
            const base = `${app.adminUser.hashid}:${entityType}:${entityId}:${action}`
            return module ? `${base}:${module}` : base
        }

        afterEach(async function () {
            await Promise.all(usedKeys.splice(0).map((key) => cache().del(key)))
        })

        it('stores the pending action keyed by user, entity and action', async function () {
            const key = keyFor({ action: 'deploy' })
            usedKeys.push(key)

            const res = await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'set',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id,
                toolName: 'deploy_flows'
            })

            res.ok.should.be.true()
            res.result.should.eql({ ok: true })

            const stored = await cache().get(key)
            should.exist(stored)
            stored.should.have.property('source', 'mcp:expert')
            stored.should.have.property('toolName', 'deploy_flows')
        })

        it('stores source mcp when the session has a recorded third-party token', async function () {
            const { token: callerToken } = await app.expert.mcp.getOrCreatePlatformToken(app.adminUser)
            const sessionCache = app.caches.getCache('mcp-session-token')
            await setMcpSessionToken(app, app.adminUser.hashid, 'agent-action-pending-session', callerToken)

            const key = keyFor({ action: 'install', module: '@flowfuse/newmodule' })
            usedKeys.push(key)

            try {
                const res = await invokeAgentActionPending({
                    userId: app.adminUser.hashid,
                    op: 'set',
                    action: 'install',
                    entityType: 'p',
                    entityId: app.project.id,
                    module: '@flowfuse/newmodule',
                    toolName: 'install_package',
                    mcpSessionId: 'agent-action-pending-session'
                })

                res.ok.should.be.true()
                const stored = await cache().get(key)
                stored.should.have.property('source', 'mcp')

                // a different module for the same user/entity/action must not collide
                const otherKey = keyFor({ action: 'install', module: '@flowfuse/othermodule' })
                should.not.exist(await cache().get(otherKey))
            } finally {
                await sessionCache.del(`${app.adminUser.hashid}:agent-action-pending-session`)
            }
        })

        it('removes a pending entry on op clear', async function () {
            const key = keyFor({ action: 'deploy' })

            await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'set',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id,
                toolName: 'deploy_flows'
            })
            should.exist(await cache().get(key))

            const res = await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'clear',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id
            })

            res.ok.should.be.true()
            should.not.exist(await cache().get(key))
        })

        it('clearing a pending entry that was never set is a no-op, not an error', async function () {
            const res = await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'clear',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id
            })

            res.ok.should.be.true()
        })

        it('errors instead of silently storing an incomplete entry when a required field is missing', async function () {
            const res = await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'set',
                action: 'deploy',
                entityType: 'p'
                // entityId omitted
            })

            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_AGENT_ACTION_PENDING_INVALID')
        })

        it('rejects a call with no userId', async function () {
            const res = await invokeAgentActionPending({
                op: 'set',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id
            })

            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_AGENT_ACTION_PENDING_INVALID')
        })

        it('rejects a call with an invalid op', async function () {
            const res = await invokeAgentActionPending({
                userId: app.adminUser.hashid,
                op: 'delete',
                action: 'deploy',
                entityType: 'p',
                entityId: app.project.id
            })

            res.ok.should.be.false()
            res.code.should.equal('MCP_PLATFORM_AGENT_ACTION_PENDING_INVALID')
        })
    })

    describe('end-to-end audit trail', function () {
        it('tool call produces audit entry with source mcp:expert and toolName', async function () {
            const tool = handler.findTool('platform_create_application')

            const res = await invokeToolCall({
                userId: app.adminUser.hashid,
                toolName: 'platform_create_application',
                args: { name: 'audit-trail-test-app', teamId: app.team.hashid },
                meta: { toolDefinition: { annotations: tool.annotations } }
            })

            res.ok.should.be.true()

            const entry = await app.db.models.AuditLog.findOne({
                where: { event: 'application.created' },
                order: [['createdAt', 'DESC']]
            })
            should.exist(entry)
            entry.source.should.equal('mcp:expert')
            const body = JSON.parse(entry.body)
            body.sourceContext.should.have.property('toolName', 'platform_create_application')
        })

        it('tool call from a session with a recorded token produces an audit entry with source mcp', async function () {
            const { token: callerToken } = await app.expert.mcp.getOrCreatePlatformToken(app.adminUser)
            const cache = app.caches.getCache('mcp-session-token')
            await setMcpSessionToken(app, app.adminUser.hashid, 'audit-trail-third-party-session', callerToken)

            try {
                const tool = handler.findTool('platform_create_application')

                const res = await invokeToolCall({
                    userId: app.adminUser.hashid,
                    toolName: 'platform_create_application',
                    mcpSessionId: 'audit-trail-third-party-session',
                    args: { name: 'audit-trail-third-party-app', teamId: app.team.hashid },
                    meta: { toolDefinition: { annotations: tool.annotations } }
                })

                res.ok.should.be.true()

                const entry = await app.db.models.AuditLog.findOne({
                    where: { event: 'application.created' },
                    order: [['createdAt', 'DESC']]
                })
                should.exist(entry)
                entry.source.should.equal('mcp')
                const body = JSON.parse(entry.body)
                body.sourceContext.should.have.property('toolName', 'platform_create_application')
            } finally {
                await cache.del(`${app.adminUser.hashid}:audit-trail-third-party-session`)
            }
        })
    })
})
