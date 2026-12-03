const sinon = require('sinon')

const should = require('should')  // eslint-disable-line
const setup = require('../../setup')

const FF_UTIL = require('flowforge-test-utils')
const { Roles } = FF_UTIL.require('forge/lib/roles')

describe('Team API - with billing enabled', function () {
    const sandbox = sinon.createSandbox()

    const TestObjects = { tokens: {} }

    let app

    async function login (username, password) {
        const response = await app.inject({
            method: 'POST',
            url: '/account/login',
            payload: { username, password, remember: false }
        })
        response.cookies.should.have.length(1)
        const temp = { ...response.cookies[0] }
        temp.should.have.property('name', 'sid')
        TestObjects.tokens[username] = response.cookies[0].value
    }

    beforeEach(async function () {
        app = await setup()
        sandbox.stub(app.log, 'info')
        sandbox.stub(app.log, 'warn')
        sandbox.stub(app.log, 'error')
        sandbox.stub(app.billing, 'addProject')
        sandbox.stub(app.billing, 'removeProject')

        const userBob = await app.factory.createUser({
            admin: false,
            username: 'bob',
            name: 'Bob Solo',
            email: 'bob@example.com',
            password: 'bbPassword'
        })

        const userChris = await app.factory.createUser({
            admin: false,
            username: 'chris',
            name: 'Chris Kenobi',
            email: 'chris@example.com',
            password: 'ccPassword'
        })

        await app.team.addUser(userBob, { through: { role: Roles.Owner } })
        await app.team.addUser(userChris, { through: { role: Roles.Member } })

        await login('alice', 'aaPassword')
        await login('bob', 'bbPassword')
        await login('chris', 'ccPassword')
    })

    afterEach(async function () {
        await app.close()
        delete require.cache[require.resolve('stripe')]
        sandbox.restore()
    })

    describe('Create Team - trial mode', function () {
        beforeEach(async function () {
            const teamTypeProperties = app.defaultTeamType.properties
            teamTypeProperties.trial = { active: true, duration: 5, sendEmail: false }
            app.defaultTeamType.properties = teamTypeProperties
            await app.defaultTeamType.save()
            await app.settings.set('team:create', true)

            await app.factory.createUser({
                admin: false,
                username: 'dave',
                name: 'Dave Vader',
                email: 'dave@example.com',
                password: 'ddPassword'
            })
            await login('dave', 'ddPassword')
        })

        async function createTrialTeam () {
            const response = await app.inject({
                method: 'POST',
                url: '/api/v1/teams',
                cookies: { sid: TestObjects.tokens.dave },
                payload: { name: 'daves team', slug: 'daves-team', type: app.defaultTeamType.hashid, trial: true }
            })
            response.statusCode.should.equal(200)
            return app.db.models.Team.bySlug('daves-team')
        }

        it('auto-creates a default application and instance when the instanceType setting is on', async function () {
            await app.settings.set('user:team:auto-create:instanceType', app.projectType.hashid)
            const team = await createTrialTeam()

            const applications = await app.db.models.Application.byTeam(team.id)
            applications.should.have.length(1)
            applications[0].should.have.property('name', "Dave Vader's Application")

            const instances = await app.db.models.Project.byTeam(team.hashid)
            instances.should.have.length(1)
            instances[0].name.should.match(/^daves-team-dave-[0-9a-f]{8}$/)
        })

        it('does not auto-create anything when the instanceType setting is off', async function () {
            const team = await createTrialTeam()

            const applications = await app.db.models.Application.byTeam(team.id)
            applications.should.have.length(0)
            const instances = await app.db.models.Project.byTeam(team.hashid)
            instances.should.have.length(0)
        })
    })

    describe('Create Team - contact required', function () {
        let contactTeamType
        beforeEach(async function () {
            await app.settings.set('team:create', true)
            contactTeamType = await app.factory.createTeamType({
                name: 'contact-team-type',
                properties: {
                    billing: { requireContact: true },
                    trial: { active: true, duration: 5, sendEmail: false }
                }
            })
        })

        it('Non-admin cannot create a team of a contact-required team type', async function () {
            const response = await app.inject({
                method: 'POST',
                url: '/api/v1/teams',
                cookies: { sid: TestObjects.tokens.bob },
                payload: { name: 'bobs team', slug: 'bobs-team', type: contactTeamType.hashid }
            })
            response.statusCode.should.equal(403)
            response.json().should.have.property('code', 'contact_required')
            const team = await app.db.models.Team.bySlug('bobs-team')
            should.not.exist(team)
        })

        it('Non-admin cannot create a trial team of a contact-required team type', async function () {
            const response = await app.inject({
                method: 'POST',
                url: '/api/v1/teams',
                cookies: { sid: TestObjects.tokens.bob },
                payload: { name: 'bobs team', slug: 'bobs-team', type: contactTeamType.hashid, trial: true }
            })
            response.statusCode.should.equal(403)
            response.json().should.have.property('code', 'contact_required')
        })

        it('Admin can create a team of a contact-required team type', async function () {
            sandbox.stub(app.billing, 'createSubscriptionSession').resolves({ url: 'http://example.com/checkout' })
            const response = await app.inject({
                method: 'POST',
                url: '/api/v1/teams',
                cookies: { sid: TestObjects.tokens.alice },
                payload: { name: 'alices team', slug: 'alices-team', type: contactTeamType.hashid }
            })
            response.statusCode.should.equal(200)
            response.json().should.have.property('slug', 'alices-team')
        })
    })

    describe('Delete Team', function () {
        it('Delete team with expired trial and projects', async function () {
            const subscription = await app.team.getSubscription()
            subscription.status = 'trial'
            subscription.trialEndsAt = Date.now() - 3000
            subscription.trialStatus = 'created'
            await subscription.save()

            const response = await app.inject({
                method: 'DELETE',
                url: `/api/v1/teams/${app.team.hashid}`,
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(200)
        })
    })

    describe('Applications List', async function () {
        it('additionally includes the pipelineCount for each application', async function () {
            await login('alice', 'aaPassword')

            const TeamAApp = await app.factory.createApplication({ name: 'team-a-application' }, app.team)
            const TeamAApp2 = await app.factory.createApplication({ name: 'team-a-application-2' }, app.team)

            // 3/1 pipelines
            await app.factory.createPipeline({ name: 'pipeline 1' }, TeamAApp)
            await app.factory.createPipeline({ name: 'pipeline 2' }, TeamAApp)
            await app.factory.createPipeline({ name: 'pipeline 3' }, TeamAApp)

            await app.factory.createPipeline({ name: 'pipeline 4' }, TeamAApp2)

            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/applications?associationsLimit=3`,
                cookies: { sid: TestObjects.tokens.alice }
            })

            response.statusCode.should.equal(200)

            const result = response.json()
            result.applications.should.have.a.lengthOf(3)

            const applicationOne = result.applications.find((application) => application.name === TeamAApp.name)

            applicationOne.should.have.property('pipelineCount', 3)

            const applicationTwo = result.applications.find((application) => application.name === TeamAApp2.name)

            applicationTwo.should.have.property('pipelineCount', 1)
        })
    })

    describe('Applications Status List', async function () {
        it('includes device editor links if enabled', async function () {
            await login('alice', 'aaPassword')

            const device1 = await app.factory.createDevice({ name: 'device-1', type: 'test-device', lastSeenAt: new Date(), mode: 'developer', state: 'running' }, app.team, null, app.application)

            // app.comms.devices.tunnelManager.newTunnel(device1.hashid, 'token12e')
            sinon.stub(app.comms.devices.tunnelManager, 'getTunnelStatus').returns({
                enabled: true,
                url: `/api/v1/devices/${device1.hashid}/editor/proxy/?access_token=token12e`,
                connected: true
            })

            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/applications/status`,
                cookies: { sid: TestObjects.tokens.alice }
            })

            response.statusCode.should.equal(200)

            const result = response.json()

            const devices = result.applications[0].devices

            devices.should.have.lengthOf(1)

            const device = devices[0]

            device.should.have.property('status', 'running')
            device.should.have.property('mode', 'developer')
            device.should.have.property('editor')

            device.editor.should.have.property('url', `/api/v1/devices/${device1.hashid}/editor/proxy/?access_token=token12e`)
            device.editor.should.have.property('enabled', true)
            device.editor.should.have.property('connected', true)
        })
    })

    describe('Team BOM', async function () {
        beforeEach(async function () {
            // enable BOM
            const defaultTeamTypeProperties = app.defaultTeamType.properties
            defaultTeamTypeProperties.features.bom = true
            app.defaultTeamType.properties = defaultTeamTypeProperties
            await app.defaultTeamType.save()
        })

        it('Owner can get BOM', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/bom`,
                cookies: { sid: TestObjects.tokens.bob }
            })

            response.statusCode.should.equal(200)
            const result = response.json()
            result.should.have.lengthOf(1)
            result[0].name.should.equal('application-1')
        })
        it('Member can not get BOM', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/bom`,
                cookies: { sid: TestObjects.tokens.chris }
            })

            response.statusCode.should.equal(403)
        })
    })
})
