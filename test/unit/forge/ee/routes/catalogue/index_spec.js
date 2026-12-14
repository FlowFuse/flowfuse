const should = require('should')
const sinon = require('sinon')

const setup = require('../../setup')

const FF_UTIL = require('flowforge-test-utils')
const { Roles } = FF_UTIL.require('forge/lib/roles')

describe('Team Catalogue', function () {
    describe('Enabled', function () {
        let app
        const TestObjects = { tokens: {} }
        let httpServer
        // Packages the fake registry serves one at a time, keyed by full name
        let registryPackages = {}
        // Registry requests received, so tests can check what the platform sent
        let registryRequests = []
        let registryRejectDeletes = false
        // Verdaccio can answer 404 to a delete that worked
        let registryDeleteStatus = 200
        before(async function () {
            const license = 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6ImZkNDFmNmRjLTBmM2QtNGFmNy1hNzk0LWIyNWFhNGJmYTliZCIsInZlciI6IjIwMjQtMDMtMDQiLCJpc3MiOiJGbG93Rm9yZ2UgSW5jLiIsInN1YiI6IkZsb3dGdXNlIERldmVsb3BtZW50IiwibmJmIjoxNzMwNjc4NDAwLCJleHAiOjIwNzc3NDcyMDAsIm5vdGUiOiJEZXZlbG9wbWVudC1tb2RlIE9ubHkuIE5vdCBmb3IgcHJvZHVjdGlvbiIsInVzZXJzIjoxMCwidGVhbXMiOjEwLCJpbnN0YW5jZXMiOjEwLCJtcXR0Q2xpZW50cyI6NiwidGllciI6ImVudGVycHJpc2UiLCJkZXYiOnRydWUsImlhdCI6MTczMDcyMTEyNH0.02KMRf5kogkpH3HXHVSGprUm0QQFLn21-3QIORhxFgRE9N5DIE8YnTH_f8W_21T6TlYbDUmf4PtWyj120HTM2w'
            app = await setup({
                license,
                npmRegistry: {
                    enabled: true,
                    url: 'http://localhost:9752',
                    admin: {
                        username: 'admin',
                        password: 'secret'
                    }
                }
            })

            await login('alice', 'aaPassword')

            const userBob = await app.db.models.User.create({ username: 'bob', name: 'Bob Solo', email: 'bob@example.com', email_verified: true, password: 'bbPassword' })
            app.userBob = userBob
            await app.team.addUser(userBob, { through: { role: Roles.Owner } })
            // Run all the tests with bob - non-admin Team Owner
            await login('bob', 'bbPassword')
            app.bob = userBob

            const userChris = await app.db.models.User.create({ username: 'chris', name: 'Chris Kenobi', email: 'chris@example.com', email_verified: true, password: 'ccPassword' })
            await app.team.addUser(userChris, { through: { role: Roles.Member } })
            await login('chris', 'ccPassword')
            app.chris = userChris

            const defaultTeamType = await app.db.models.TeamType.findOne({ where: { id: 1 } })
            const defaultTeamTypeProperties = defaultTeamType.properties

            if (defaultTeamTypeProperties.features) {
                defaultTeamTypeProperties.features.npm = true
            } else {
                defaultTeamTypeProperties.features = {
                    npm: true
                }
            }

            app.device = await app.factory.createDevice({
                name: 'device1',
                mode: 'developer'
            }, app.team, app.instance)

            app.defaultTeamType.properties = defaultTeamTypeProperties
            await app.defaultTeamType.save()

            httpServer = require('http').createServer((req, res) => {
                if (/^\/-\/all/.test(req.url)) {
                    res.writeHead(200, { 'Content-Type': 'application/json' })
                    const retVal = {
                        _updated: 99999
                    }
                    retVal[`@flowfuse-${app.team.hashid}/one`] = {
                        name: `@flowfuse-${app.team.hashid}/one`,
                        'dist-tags': {
                            latest: '1.0.0'
                        },
                        time: {
                            modified: '2025-02-18T10:13:18.950Z'
                        },
                        license: 'Apache-2.0',
                        versions: {
                            '1.0.0': 'latest'
                        }
                    }
                    retVal[`@flowfuse-${app.team.hashid}/two`] = {
                        name: `@flowfuse-${app.team.hashid}/two`,
                        'dist-tags': {
                            latest: '1.0.0'
                        },
                        time: {
                            modified: '2025-02-18T10:13:18.950Z'
                        },
                        license: 'Apache-2.0',
                        versions: {
                            '1.0.0': 'latest'
                        }
                    }
                    retVal['@flowfuse-foo/two'] = {
                        name: '@flowfuse-foo/two',
                        'dist-tags': {
                            latest: '1.0.0'
                        },
                        time: {
                            modified: '2025-02-18T10:13:18.950Z'
                        },
                        license: 'Apache-2.0',
                        versions: {
                            '1.0.0': 'latest'
                        }
                    }
                    res.end(JSON.stringify(retVal))
                } else {
                    // Single package lookups and deletes, as made by the delete package route
                    registryRequests.push(`${req.method} ${req.url}`)
                    const match = /^\/(@flowfuse-[^/]+%2f[^/?]+)(?:\/-rev\/([^/?]+))?/.exec(req.url)
                    const pkg = match && registryPackages[decodeURIComponent(match[1])]
                    if (pkg && req.method === 'GET') {
                        res.writeHead(200, { 'Content-Type': 'application/json' })
                        res.end(JSON.stringify(pkg))
                    } else if (pkg && req.method === 'DELETE' && registryRejectDeletes) {
                        res.writeHead(403, { 'Content-Type': 'application/json' })
                        res.end('{}')
                    } else if (pkg && req.method === 'DELETE' && match[2] === pkg._rev) {
                        delete registryPackages[pkg.name]
                        res.writeHead(registryDeleteStatus, { 'Content-Type': 'application/json' })
                        res.end('{}')
                    } else {
                        res.writeHead(404, { 'Content-Type': 'application/json' })
                        res.end('{}')
                    }
                }
            })
            httpServer.listen(9752)
        })

        after(async function () {
            httpServer.close()
            await app.close()
        })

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
        it('Get Team Catalogue (instance)', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/catalogue?instance=${app.instance.id}`
            })
            response.statusCode.should.equal(200)
            const result = response.json()
            result.should.have.property('name', `FlowFuse Team ${app.team.name} catalogue`)
            result.should.have.property('modules')
            result.modules.should.have.a.lengthOf(2)
            result.modules[0].should.have.property('id', `@flowfuse-${app.team.hashid}/one`)
        })
        it('Get Team Catalogue (device)', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/catalogue?device=${app.device.hashid}`
            })
            response.statusCode.should.equal(200)
            const result = response.json()
            result.should.have.property('name', `FlowFuse Team ${app.team.name} catalogue`)
            result.should.have.property('modules')
            result.modules.should.have.a.lengthOf(2)
            result.modules[0].should.have.property('id', `@flowfuse-${app.team.hashid}/one`)
        })
        it('Get Team Packages by Owner', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/packages`,
                cookies: { sid: TestObjects.tokens.bob }
            })
            response.statusCode.should.equal(200)
            const result = response.json()
            result.should.have.property(`@flowfuse-${app.team.hashid}/one`)
            result[`@flowfuse-${app.team.hashid}/one`].should.have.property('name', `@flowfuse-${app.team.hashid}/one`)
            result[`@flowfuse-${app.team.hashid}/one`].should.have.property('license', 'Apache-2.0')
        })
        it('Get Team Packages by Member', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/packages`,
                cookies: { sid: TestObjects.tokens.chris }
            })
            response.statusCode.should.equal(200)
        })
        describe('NPM Authentication', function () {
            it('generate Project token', async function () {
                const user = `p-${app.project.id}@${app.team.hashid}`
                const result = await app.db.controllers.AccessToken.createTokenForNPM(app.project, app.team)

                const token = await app.db.controllers.AccessToken.getOrExpire(result.token)
                should.exist(token)
                token.should.have.property('scope', ['team:packages:read'])
                token.should.have.property('ownerType', 'npm')
                token.should.have.property('ownerId', user)
                const authResult = await app.inject({
                    method: 'GET',
                    url: `/account/check/npm/${user}`,
                    headers: {
                        Authorization: `Bearer ${result.token}`
                    }
                })
                authResult.statusCode.should.equal(200)
                const newToken = await app.db.controllers.AccessToken.createTokenForNPM(app.project, app.team)
                newToken.token.should.not.equal(result.token)
            })
            it('generate Device token', async function () {
                const user = `d-${app.device.hashid}@${app.team.hashid}`
                const result = await app.db.controllers.AccessToken.createTokenForNPM(app.device, app.team)

                const token = await app.db.controllers.AccessToken.getOrExpire(result.token)
                should.exist(token)
                token.should.have.property('scope', ['team:packages:read'])
                token.should.have.property('ownerType', 'npm')
                token.should.have.property('ownerId', user)
                const authResult = await app.inject({
                    method: 'GET',
                    url: `/account/check/npm/${user}`,
                    headers: {
                        Authorization: `Bearer ${result.token}`
                    }
                })
                authResult.statusCode.should.equal(200)
            })
            it('generate User token', async function () {
                let testResponse = await app.inject({
                    method: 'GET',
                    url: `/api/v1/teams/${app.team.hashid}/npm/userToken`,
                    cookies: {
                        sid: TestObjects.tokens.bob
                    }
                })
                testResponse.statusCode.should.equal(404)

                const response = await app.inject({
                    method: 'POST',
                    url: `/api/v1/teams/${app.team.hashid}/npm/userToken`,
                    cookies: {
                        sid: TestObjects.tokens.bob
                    }
                })
                response.statusCode.should.equal(201)
                const result = response.json()
                const user = 'bob'
                result.should.have.property('username', user)

                testResponse = await app.inject({
                    method: 'GET',
                    url: `/api/v1/teams/${app.team.hashid}/npm/userToken`,
                    cookies: {
                        sid: TestObjects.tokens.bob
                    }
                })
                testResponse.statusCode.should.equal(200)

                const token = await app.db.controllers.AccessToken.getOrExpire(result.token)
                should.exist(token)
                token.should.have.property('scope', ['team:packages:manage'])
                token.should.have.property('ownerType', 'npm')
                token.should.have.property('ownerId', user)

                const authResult = await app.inject({
                    method: 'GET',
                    url: `/account/check/npm/${user}`,
                    headers: {
                        Authorization: `Bearer ${result.token}`
                    }
                })
                authResult.statusCode.should.equal(200)
                const body = authResult.json()
                body.should.have.property('teams')
                body.teams.should.have.length(1)
                body.teams[0].should.equal(`${app.team.hashid}:50`)
            })
            it('suspending a user revokes their User token', async function () {
                const userDave = await app.db.models.User.create({ username: 'dave', name: 'Dave Vader', email: 'dave@example.com', email_verified: true, password: 'ddPassword' })
                await app.team.addUser(userDave, { through: { role: Roles.Owner } })
                const result = await app.db.controllers.AccessToken.createTokenForNPM(userDave, app.team, ['team:packages:manage'])

                const suspend = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/users/${userDave.hashid}`,
                    cookies: { sid: TestObjects.tokens.alice },
                    payload: { suspended: true }
                })
                suspend.statusCode.should.equal(200)

                const token = await app.db.models.AccessToken.findOne({ where: { ownerType: 'npm', ownerId: 'dave' } })
                should.not.exist(token)
                const authResult = await app.inject({
                    method: 'GET',
                    url: '/account/check/npm/dave',
                    headers: { Authorization: `Bearer ${result.token}` }
                })
                authResult.statusCode.should.equal(401)
            })
            it('rejects a User token for a suspended user', async function () {
                const userEve = await app.db.models.User.create({ username: 'eve', name: 'Eve', email: 'eve@example.com', email_verified: true, password: 'eePassword' })
                await app.team.addUser(userEve, { through: { role: Roles.Owner } })
                const result = await app.db.controllers.AccessToken.createTokenForNPM(userEve, app.team, ['team:packages:manage'])
                userEve.suspended = true
                await userEve.save()

                const authResult = await app.inject({
                    method: 'GET',
                    url: '/account/check/npm/eve',
                    headers: { Authorization: `Bearer ${result.token}` }
                })
                authResult.statusCode.should.equal(401)
            })
        })
        describe('Instance/Device settings', function () {
            it('Instance', async function () {
                const projectTokens = await app.project.refreshAuthTokens()
                const response = await app.inject({
                    method: 'GET',
                    url: `/api/v1/projects/${app.project.id}/settings`,
                    headers: {
                        Authorization: `Bearer ${projectTokens.token}`
                    }
                })
                response.statusCode.should.equal(200)
                const result = response.json()
                result.should.have.property('settings')
                result.settings.should.have.property('palette')
                result.settings.palette.should.have.property('npmrc')
                result.settings.palette.should.have.property('catalogue')
                const palette = result.settings.palette
                palette.npmrc.should.startWith(`@flowfuse-${app.team.hashid}:registry=http://localhost:9752`)
                palette.catalogue.should.containEql(`http://localhost:3000/api/v1/teams/${app.team.hashid}/npm/catalogue?instance=${app.project.id}`)
            })
            it('Device', async function () {
                const deviceToken = await app.db.controllers.AccessToken.createTokenForDevice(app.device)
                const response = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/live/settings`,
                    headers: {
                        Authorization: `Bearer ${deviceToken.token}`
                    }
                })
                response.statusCode.should.equal(200)
                const result = response.json()
                result.should.have.property('palette')
                result.palette.should.have.property('npmrc')
                result.palette.should.have.property('catalogues')
                const palette = result.palette
                palette.npmrc.should.startWith(`@flowfuse-${app.team.hashid}:registry=http://localhost:9752`)
                palette.catalogues.should.containEql(`http://localhost:3000/api/v1/teams/${app.team.hashid}/npm/catalogue?device=${app.device.hashid}`)
            })
        })
        describe('Subflow Upload', function () {
            let projectTokens
            before(async function () {
                projectTokens = await app.project.refreshAuthTokens()
            })
            beforeEach(function () {
                this.sandbox = sinon.createSandbox()
            })
            afterEach(function () {
                this.sandbox.restore()
            })
            it('should upload a valid subflow package', async function () {
                const pkg = {
                    name: `@flowfuse-${app.team.hashid}/mysubflow`,
                    version: '1.0.0',
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                // Mock axios.put to simulate Verdaccio success
                const axios = require('axios')
                const putStub = this.sandbox.stub(axios, 'put')
                putStub.resolves({ status: 204 })
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${projectTokens.token}` }
                })
                response.statusCode.should.equal(204)
            })

            it('should fail if required name property is missing (400)', async function () {
                const pkg = {
                    version: '1.0.0',
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${projectTokens.token}` }
                })
                response.statusCode.should.equal(400)
            })

            it('should fail if required version is missing (400)', async function () {
                const pkg = {
                    name: `@flowfuse-${app.team.hashid}/mysubflow`,
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${projectTokens.token}` }
                })
                response.statusCode.should.equal(400)
            })

            it('should fail with wrong package name (403)', async function () {
                const pkg = {
                    name: '@flowfuse-badteamhash/mysubflow',
                    version: '1.0.0',
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${projectTokens.token}` }
                })
                response.statusCode.should.equal(403)
                response.json().should.have.property('error', 'not_authorized')
            })

            it('should fail if version is invalid (422)', async function () {
                const pkg = {
                    name: `@flowfuse-${app.team.hashid}/mysubflow`,
                    version: 'not-a-version',
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${projectTokens.token}` }
                })
                response.statusCode.should.equal(422)
                response.json().should.have.property('error', 'bad_version')
            })

            it('should fail if not a project token (401)', async function () {
                const deviceToken = await app.db.controllers.AccessToken.createTokenForDevice(app.device)
                const pkg = {
                    name: `@flowfuse-${app.team.hashid}/mysubflow`,
                    version: '1.0.0',
                    description: 'A test subflow'
                }
                const subflow = { foo: 'bar' }
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/teams/${app.team.hashid}/npm/subflow`,
                    payload: { package: pkg, subflow },
                    headers: { Authorization: `Bearer ${deviceToken.token}` }
                })
                response.statusCode.should.equal(401)
                response.json().should.have.property('code', 'unauthorized')
            })
        })
        describe('Delete Package', function () {
            let packageName
            beforeEach(function () {
                registryRequests = []
                registryRejectDeletes = false
                registryDeleteStatus = 200
                packageName = `@flowfuse-${app.team.hashid}/three`
                registryPackages = {
                    [packageName]: {
                        _id: packageName,
                        name: packageName,
                        _rev: '3-abc123',
                        'dist-tags': { latest: '1.1.0' },
                        versions: {
                            '1.0.0': { name: packageName, version: '1.0.0' },
                            '1.1.0': { name: packageName, version: '1.1.0' }
                        }
                    }
                }
            })
            it('Owner can delete a package and the deletion is audit logged', async function () {
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/three`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                response.statusCode.should.equal(200)
                response.json().should.have.property('status', 'okay')
                registryPackages.should.not.have.property(packageName)
                // One lookup, then one delete that carries the revision the lookup returned
                registryRequests.should.eql([
                    `GET /${packageName.replace('/', '%2f')}`,
                    `DELETE /${packageName.replace('/', '%2f')}/-rev/3-abc123`
                ])

                const log = await app.db.models.AuditLog.findOne({
                    where: { event: 'team.package.unpublished' },
                    order: [['id', 'DESC']]
                })
                should.exist(log)
                log.entityId.should.equal(app.team.id.toString())
                JSON.parse(log.body).should.have.property('pkg', { name: packageName })
            })
            it('Treats a 404 answer to the delete as deleted', async function () {
                registryDeleteStatus = 404
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/three`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                response.statusCode.should.equal(200)
                response.json().should.have.property('status', 'okay')
                registryPackages.should.not.have.property(packageName)
            })
            it('Returns 500 and does not audit log when the registry refuses the delete', async function () {
                registryRejectDeletes = true
                const before = await app.db.models.AuditLog.count({ where: { event: 'team.package.unpublished' } })
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/three`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                response.statusCode.should.equal(500)
                response.json().should.have.property('code', 'unexpected_error')
                registryPackages.should.have.property(packageName)
                const after = await app.db.models.AuditLog.count({ where: { event: 'team.package.unpublished' } })
                after.should.equal(before)
            })
            it('Member cannot delete a package', async function () {
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/three`,
                    cookies: { sid: TestObjects.tokens.chris }
                })
                response.statusCode.should.equal(403)
                registryPackages.should.have.property(packageName)
            })
            it('Returns 404 for a package that does not exist', async function () {
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/missing`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                response.statusCode.should.equal(404)
                response.json().should.have.property('code', 'not_found')
                registryPackages.should.have.property(packageName)
            })
            it('Rejects a name that reaches outside the team scope', async function () {
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/teams/${app.team.hashid}/npm/packages/${encodeURIComponent('@flowfuse-foo/two')}`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                response.statusCode.should.equal(400)
            })
        })
    })
    describe('Not enabled for Platform', function () {
        let app
        const TestObjects = { tokens: {} }
        before(async function () {
            const license = 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6ImZkNDFmNmRjLTBmM2QtNGFmNy1hNzk0LWIyNWFhNGJmYTliZCIsInZlciI6IjIwMjQtMDMtMDQiLCJpc3MiOiJGbG93Rm9yZ2UgSW5jLiIsInN1YiI6IkZsb3dGdXNlIERldmVsb3BtZW50IiwibmJmIjoxNzMwNjc4NDAwLCJleHAiOjIwNzc3NDcyMDAsIm5vdGUiOiJEZXZlbG9wbWVudC1tb2RlIE9ubHkuIE5vdCBmb3IgcHJvZHVjdGlvbiIsInVzZXJzIjoxMCwidGVhbXMiOjEwLCJpbnN0YW5jZXMiOjEwLCJtcXR0Q2xpZW50cyI6NiwidGllciI6ImVudGVycHJpc2UiLCJkZXYiOnRydWUsImlhdCI6MTczMDcyMTEyNH0.02KMRf5kogkpH3HXHVSGprUm0QQFLn21-3QIORhxFgRE9N5DIE8YnTH_f8W_21T6TlYbDUmf4PtWyj120HTM2w'
            app = await setup({
                license,
                npmRegistry: {
                    enabled: true
                }
            })
            await login('alice', 'aaPassword')

            const userBob = await app.db.models.User.create({ username: 'bob', name: 'Bob Solo', email: 'bob@example.com', email_verified: true, password: 'bbPassword' })
            app.userBob = userBob
            await app.team.addUser(userBob, { through: { role: Roles.Owner } })
            // Run all the tests with bob - non-admin Team Owner
            await login('bob', 'bbPassword')

            const defaultTeamType = await app.db.models.TeamType.findOne({ where: { id: 1 } })
            const defaultTeamTypeProperties = defaultTeamType.properties

            if (defaultTeamTypeProperties.features) {
                defaultTeamTypeProperties.features.npm = true
            } else {
                defaultTeamTypeProperties.features = {
                    npm: true
                }
            }
            app.defaultTeamType.properties = defaultTeamTypeProperties
            await app.defaultTeamType.save()
        })
        after(async function () {
            await app.close()
        })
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

        it('Should not return a catalogue', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/packages`,
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(412)
        })
    })
    describe('Not Enabled for Team', function () {
        let app
        const TestObjects = { tokens: {} }
        before(async function () {
            const license = 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6ImZkNDFmNmRjLTBmM2QtNGFmNy1hNzk0LWIyNWFhNGJmYTliZCIsInZlciI6IjIwMjQtMDMtMDQiLCJpc3MiOiJGbG93Rm9yZ2UgSW5jLiIsInN1YiI6IkZsb3dGdXNlIERldmVsb3BtZW50IiwibmJmIjoxNzMwNjc4NDAwLCJleHAiOjIwNzc3NDcyMDAsIm5vdGUiOiJEZXZlbG9wbWVudC1tb2RlIE9ubHkuIE5vdCBmb3IgcHJvZHVjdGlvbiIsInVzZXJzIjoxMCwidGVhbXMiOjEwLCJpbnN0YW5jZXMiOjEwLCJtcXR0Q2xpZW50cyI6NiwidGllciI6ImVudGVycHJpc2UiLCJkZXYiOnRydWUsImlhdCI6MTczMDcyMTEyNH0.02KMRf5kogkpH3HXHVSGprUm0QQFLn21-3QIORhxFgRE9N5DIE8YnTH_f8W_21T6TlYbDUmf4PtWyj120HTM2w'
            app = await setup({
                license,
                npmRegistry: {
                    enabled: true,
                    url: 'http://localhost:9752',
                    admin: {
                        username: 'admin',
                        password: 'secret'
                    }
                }
            })
            await login('alice', 'aaPassword')

            const userBob = await app.db.models.User.create({ username: 'bob', name: 'Bob Solo', email: 'bob@example.com', email_verified: true, password: 'bbPassword' })
            app.userBob = userBob
            await app.team.addUser(userBob, { through: { role: Roles.Owner } })
            // Run all the tests with bob - non-admin Team Owner
            await login('bob', 'bbPassword')

            const defaultTeamTypeProperties = app.defaultTeamType.properties
            defaultTeamTypeProperties.enableAllFeatures = false
            app.defaultTeamType.properties = defaultTeamTypeProperties
            await app.defaultTeamType.save()
        })
        after(async function () {
            await app.close()
        })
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

        it('Get Team Catalogue', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/catalogue?teamId=${app.team.hashid}`
            })
            response.statusCode.should.equal(404)
        })
        it('Get Team Packages by Owner', async function () {
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/teams/${app.team.hashid}/npm/packages`,
                cookies: { sid: TestObjects.tokens.bob }
            })
            response.statusCode.should.equal(404)
        })
    })
})
