const sleep = require('util').promisify(setTimeout)

const should = require('should') // eslint-disable-line
const sinon = require('sinon')
const WebSocket = require('ws')

const setup = require('../../setup')

const FF_UTIL = require('flowforge-test-utils')

const { Roles } = FF_UTIL.require('forge/lib/roles')

describe('Device Editor API', function () {
    let app
    const TestObjects = { tokens: {} }

    before(async function () {
        app = await setup({ })
        await login('alice', 'aaPassword')

        app.device = await app.factory.createDevice({
            name: 'device1',
            mode: 'developer'
        }, app.team, app.instance)

        app.failingDevice = await app.factory.createDevice({
            name: 'failingDevice'
        }, app.team, app.instance)

        const userBob = await app.factory.createUser({
            username: 'bob',
            name: 'Bob',
            email: 'bob@example.com',
            password: 'bbPassword'
        })
        await login('bob', 'bbPassword')

        const team2 = await app.factory.createTeam({ name: 'BTeam' })
        await team2.addUser(userBob, { through: { role: Roles.Owner } })

        const userChris = await app.factory.createUser({ username: 'chris', name: 'Chris', email: 'chris@example.com', password: 'ccPassword' })
        await app.team.addUser(userChris, { through: { role: Roles.Viewer } })
        await login('chris', 'ccPassword')

        const userDave = await app.factory.createUser({ username: 'dave', name: 'Dave', email: 'dave@example.com', password: 'ddPassword' })
        await app.team.addUser(userDave, { through: { role: Roles.Dashboard } })
        await login('dave', 'ddPassword')

        sinon.stub(app.comms.devices, 'enableEditor').callsFake(async function (teamId, deviceId, accessToken) {
            if (deviceId === app.failingDevice.hashid) {
                return {
                    error: true
                }
            }
            TestObjects.tokens[deviceId] = accessToken
            return {}
        })

        sinon.stub(app.comms.devices, 'disableEditor').callsFake(async function (teamId, deviceId) {
            delete TestObjects.tokens[deviceId]
            return {}
        })

        // Need to actually listen on a port so we can test websockets
        await app.listen({ port: 0 })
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

    async function getDeviceEditorStatus (device, token) {
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/devices/${device}`,
            cookies: { sid: token }
        })
        response.statusCode.should.equal(200)
        return JSON.parse(response.body).editor || { enabled: false }
    }

    async function setDeviceEditorStatus (device, token, enabled) {
        const response = await app.inject({
            method: 'PUT',
            url: `/api/v1/devices/${device}/editor`,
            payload: {
                enabled
            },
            cookies: { sid: token }
        })
        response.statusCode.should.equal(200)
        return JSON.parse(response.body)
    }
    describe('editor mode', function () {
        it('get the device editor status', async function () {
            const result = await getDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice)
            result.should.have.property('enabled', false)
        })

        it('enable editor mode fails if device does not respond', async function () {
            const response = await app.inject({
                method: 'PUT',
                url: `/api/v1/devices/${app.failingDevice.hashid}/editor`,
                payload: {
                    enabled: true
                },
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(503)
            const result = JSON.parse(response.body)
            result.should.have.property('enabled', false)
            result.should.have.property('error')
            result.should.have.property('code')
        })

        it('Recreates the tunnel upon enablement when the tunnel is open but connected state is `false', async function () {
            // first enable the tunnel
            const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            result.should.have.property('enabled', true)
            result.should.have.property('connected', false)
            // now watch for `tunnelManager.closeTunnel` then `tunnelManager.newTunnel` being called
            const closeTunnelSpy = sinon.spy(app.comms.devices.tunnelManager, 'closeTunnel')
            // now enable the tunnel again
            const result2 = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            result2.should.have.property('enabled', true)
            // check that the tunnel was closed and re-created
            closeTunnelSpy.calledWith(app.device.hashid).should.equal(true)
        })

        it('enable editor mode', async function () {
            const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            result.should.have.property('enabled', true)
            result.should.have.property('connected', false)
            result.should.have.property('url')
            TestObjects.tokens.should.have.property(app.device.hashid)
        })

        it('can enable an already enabled editor mode', async function () {
            const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            result.should.have.property('enabled', true)
            result.should.have.property('connected', false)
            result.should.have.property('url')
            TestObjects.tokens.should.have.property(app.device.hashid)
        })

        it('disable editor mode', async function () {
            const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
            result.should.have.property('enabled', false)
            result.should.not.have.property('connected')
            result.should.not.have.property('url')
            TestObjects.tokens.should.not.have.property(app.device.hashid)
        })

        it('can disable and already disabled editor mode', async function () {
            const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
            result.should.have.property('enabled', false)
            result.should.not.have.property('connected')
            result.should.not.have.property('url')
            TestObjects.tokens.should.not.have.property(app.device.hashid)
        })
    })

    describe('device comms ws', function () {
        it('device websocket cannot connect if device editor not enabled', async function () {
            const result = await getDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice)
            result.should.have.property('enabled', false)

            const ws = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/comms/ABCED`)

            let closeReason, closeCode

            ws.on('error', function () { })
            ws.on('close', function (code, reason) {
                closeCode = code
                closeReason = reason?.toString() || ''
            })

            await sleep(200)

            ws.readyState.should.equal(WebSocket.CLOSED)
            closeCode.should.equal(4004)
            closeReason.should.equal('No tunnel')
        })
        it('device websocket cannot connect with incorrect token', async function () {
            const enableResult = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            enableResult.should.have.property('enabled', true)

            const ws = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/comms/ABCED`)

            let closeReason, closeCode

            ws.on('error', function () { })
            ws.on('close', function (code, reason) {
                closeCode = code
                closeReason = reason?.toString() || ''
            })

            await sleep(200)

            ws.readyState.should.equal(WebSocket.CLOSED)
            closeCode.should.equal(4001)
            closeReason.should.equal('Invalid token')
        })
        it('Proxy HTTP GET - fails if device ws not connected', async function () {
            const status = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            status.should.have.property('connected', false)
            const response = await app.inject({
                method: 'GET',
                url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(502)
        })
        it('Proxy HTTP PUT - fails if device ws not connected', async function () {
            // Only checking PUT as it shares the same route handler as the other
            // non-GET methods
            const response = await app.inject({
                method: 'PUT',
                url: `/api/v1/devices/${app.device.hashid}/editor/proxy/PUT`,
                payload: { a: 1 },
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(502)
        })
        it('Proxy WS - closes the editor websocket if there is no local tunnel', async function () {
            // editorConnected is persisted, but this forge process has no tunnel for the device
            const device = await app.factory.createDevice({
                name: 'device-no-local-tunnel',
                mode: 'developer',
                editorToken: 'editor-token',
                editorConnected: true
            }, app.team, app.instance)

            const ws = await app.injectWS(`/api/v1/devices/${device.hashid}/editor/proxy/comms`, {
                headers: { cookie: `sid=${TestObjects.tokens.alice}` }
            })
            const [closeCode, closeReason] = await new Promise(resolve => {
                ws.on('close', (code, reason) => resolve([code, reason.toString()]))
            })

            closeCode.should.equal(4000)
            closeReason.should.equal('No tunnel established')
        })

        describe('device websocket can connect with correct token', async function () {
            let ws
            it('connects the websocket', async function () {
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                // We should still have the valid token from the previous test
                TestObjects.tokens.should.have.property(app.device.hashid)
                const token = TestObjects.tokens[app.device.hashid]
                ws = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/comms/${token}`)

                ws.on('error', function () { })
                ws.on('message', payload => {
                    const msg = JSON.parse(payload.toString())
                    ws.send(JSON.stringify({
                        id: msg.id,
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(msg),
                        status: 200
                    }))
                })

                await sleep(200)

                ws.readyState.should.equal(WebSocket.OPEN)

                const result = await getDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice)
                result.should.have.property('enabled', true)
                result.should.have.property('connected', true)
            })

            it('Proxy HTTP GET - fails without valid user token', async function () {
                const noCookieResponse = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`
                })
                noCookieResponse.statusCode.should.equal(303)
                const wrongTeamResponse = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                    cookies: { sid: TestObjects.tokens.bob }
                })
                wrongTeamResponse.statusCode.should.equal(303)
            })
            it('Proxy HTTP PUT - fails without valid user token', async function () {
                const noCookieResponse = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/PUT`,
                    payload: { a: 1 }
                })
                noCookieResponse.statusCode.should.equal(303)
                const wrongTeamResponse = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/PUT`,
                    payload: { a: 1 },
                    cookies: { sid: TestObjects.tokens.bob }
                })
                wrongTeamResponse.statusCode.should.equal(303)
            })

            it('Proxy HTTP GET and POST - forbidden for Viewer and Dashboard roles', async function () {
                for (const user of ['chris', 'dave']) {
                    const getResponse = await app.inject({
                        method: 'GET',
                        url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                        cookies: { sid: TestObjects.tokens[user] }
                    })
                    getResponse.statusCode.should.equal(403)
                    const postResponse = await app.inject({
                        method: 'POST',
                        url: `/api/v1/devices/${app.device.hashid}/editor/proxy/POST`,
                        payload: { a: 1 },
                        cookies: { sid: TestObjects.tokens[user] }
                    })
                    postResponse.statusCode.should.equal(403)
                }
            })

            it('Proxy websocket comms - forbidden for Viewer and Dashboard roles', async function () {
                for (const user of ['chris', 'dave']) {
                    const statusCode = await new Promise((resolve, reject) => {
                        const ws = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/proxy/comms`, {
                            headers: { cookie: `sid=${TestObjects.tokens[user]}` }
                        })
                        ws.on('unexpected-response', (req, res) => resolve(res.statusCode))
                        ws.on('open', () => {
                            ws.close()
                            reject(new Error(`websocket opened for ${user}`))
                        })
                        ws.on('error', () => {})
                    })
                    statusCode.should.equal(403)
                }
            })

            it('Proxy HTTP GET - succeeds', async function () {
                const response = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                    cookies: { sid: TestObjects.tokens.alice }
                })
                response.statusCode.should.equal(200)
                const result = JSON.parse(response.body)
                result.should.have.property('method', 'GET')
                result.should.have.property('headers')
                result.should.have.property('url', '/GET')
            })
            it('Proxy HTTP PUT - succeeds', async function () {
                const response = await app.inject({
                    method: 'PUT',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/PUT`,
                    payload: { a: 1 },
                    cookies: { sid: TestObjects.tokens.alice }
                })
                response.statusCode.should.equal(200)
                const result = JSON.parse(response.body)
                result.should.have.property('method', 'PUT')
                result.should.have.property('headers')
                result.should.have.property('url', '/PUT')
                result.should.have.property('body', '{"a":1}')
            })
            it('Proxy HTTP POST - succeeds', async function () {
                const response = await app.inject({
                    method: 'POST',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/POST`,
                    payload: { a: 1 },
                    cookies: { sid: TestObjects.tokens.alice }
                })
                response.statusCode.should.equal(200)
                const result = JSON.parse(response.body)
                result.should.have.property('method', 'POST')
                result.should.have.property('headers')
                result.should.have.property('url', '/POST')
                result.should.have.property('body', '{"a":1}')
            })
            it('Proxy HTTP DELETE - succeeds', async function () {
                const response = await app.inject({
                    method: 'DELETE',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/DELETE`,
                    cookies: { sid: TestObjects.tokens.alice }
                })
                response.statusCode.should.equal(200)
                const result = JSON.parse(response.body)
                result.should.have.property('method', 'DELETE')
                result.should.have.property('headers')
                result.should.have.property('url', '/DELETE')
            })

            it('disconnects the websocket when device mode disabled', async function () {
                const result = await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
                result.should.have.property('enabled', false)
                await sleep(100)
                ws.readyState.should.equal(WebSocket.CLOSED)
            })

            it.skip('editor websocket handling')
        })

        describe('device websocket reconnects', function () {
            const sockets = []

            /** Connect as the device, answering proxied requests like the device agent does */
            async function connectDevice (token) {
                const ws = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/comms/${token}`)
                sockets.push(ws)
                ws.on('error', function () { })
                ws.on('message', payload => {
                    const msg = JSON.parse(payload.toString())
                    ws.send(JSON.stringify({ id: msg.id, headers: { 'content-type': 'application/json' }, body: JSON.stringify(msg), status: 200 }))
                })
                await new Promise((resolve, reject) => {
                    ws.once('open', resolve)
                    ws.once('close', () => reject(new Error('device websocket closed before opening')))
                })
                await sleep(50) // let initTunnel finish saving the device
                return ws
            }

            async function proxyGet () {
                return app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                    cookies: { sid: TestObjects.tokens.alice }
                })
            }

            afterEach(async function () {
                sockets.splice(0).forEach(ws => ws.terminate())
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
            })

            it('keeps the new connection when the device reconnects before the old one has closed', async function () {
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                const token = TestObjects.tokens[app.device.hashid]
                const oldSocket = await connectDevice(token)

                await connectDevice(token)
                await sleep(200) // the old socket closes after the new one is in use
                oldSocket.readyState.should.equal(WebSocket.CLOSED)

                const result = await getDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice)
                result.should.have.property('connected', true)
                ;(await proxyGet()).statusCode.should.equal(200)
            })

            it('closes open editor connections when the device reconnects', async function () {
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                const token = TestObjects.tokens[app.device.hashid]
                await connectDevice(token)

                const editor = new WebSocket(`ws://localhost:${app.server.address().port}/api/v1/devices/${app.device.hashid}/editor/proxy/comms`, {
                    headers: { cookie: `sid=${TestObjects.tokens.alice}` }
                })
                sockets.push(editor)
                editor.on('error', function () { })
                await new Promise(resolve => editor.once('open', resolve))

                // the device drops its side of the editor connection when it reconnects
                await connectDevice(token)
                await sleep(200)

                editor.readyState.should.equal(WebSocket.CLOSED)
            })

            it('keeps the new tunnel when the old connection closes after the editor is re-enabled', async function () {
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                const oldSocket = await connectDevice(TestObjects.tokens[app.device.hashid])
                // stop reading, so forge only sees the old connection close when it is terminated below
                oldSocket._socket.pause()

                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                await connectDevice(TestObjects.tokens[app.device.hashid])
                oldSocket.terminate()
                await sleep(200)

                const result = await getDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice)
                result.should.have.property('connected', true)
                ;(await proxyGet()).statusCode.should.equal(200)
            })

            it('marks the device disconnected when the editor is disabled', async function () {
                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
                const socket = await connectDevice(TestObjects.tokens[app.device.hashid])

                await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
                await sleep(200)
                socket.readyState.should.equal(WebSocket.CLOSED)

                await app.device.reload()
                app.device.editorConnected.should.equal(false)
            })
        })
        it.skip('GET /api/v1/devices/:deviceId/editor/token')
    })

    describe('editor url visibility', function () {
        let appDevice

        before(async function () {
            appDevice = await app.factory.createDevice({ name: 'appDevice', mode: 'developer' }, app.team, null, app.application)
            await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, true)
            await setDeviceEditorStatus(appDevice.hashid, TestObjects.tokens.alice, true)
            await app.device.reload()
            await app.device.update({ state: 'running' })
            await appDevice.reload()
            await appDevice.update({ state: 'running' })

            await app.factory.createUser({ username: 'erin', name: 'Erin', email: 'erin@example.com', password: 'eePassword', admin: true })
            await login('erin', 'eePassword')

            const userMia = await app.factory.createUser({ username: 'mia', name: 'Mia', email: 'mia@example.com', password: 'mmPassword' })
            await app.team.addUser(userMia, { through: { role: Roles.Member } })
            await login('mia', 'mmPassword')
        })

        after(async function () {
            await setDeviceEditorStatus(app.device.hashid, TestObjects.tokens.alice, false)
            await setDeviceEditorStatus(appDevice.hashid, TestObjects.tokens.alice, false)
        })

        async function get (url, user) {
            const response = await app.inject({ method: 'GET', url, cookies: { sid: TestObjects.tokens[user] } })
            response.statusCode.should.equal(200)
            return response.json()
        }

        function editorsOf (devices) {
            return devices.filter(d => d.editor?.enabled).map(d => d.editor)
        }

        it('GET /devices/:id hides the url from a Viewer', async function () {
            const viewer = await get(`/api/v1/devices/${app.device.hashid}`, 'chris')
            viewer.editor.should.have.property('enabled', true)
            viewer.editor.should.not.have.property('url')

            const owner = await get(`/api/v1/devices/${app.device.hashid}`, 'alice')
            owner.editor.should.have.property('url')
        })

        it('routes that return the url are forbidden to a Dashboard user', async function () {
            const urls = [
                `/api/v1/devices/${app.device.hashid}`,
                `/api/v1/teams/${app.team.hashid}/devices`,
                `/api/v1/applications/${app.application.hashid}/devices`,
                `/api/v1/projects/${app.instance.id}/devices`,
                `/api/v1/teams/${app.team.hashid}/applications/status`
            ]
            for (const url of urls) {
                const response = await app.inject({ method: 'GET', url, cookies: { sid: TestObjects.tokens.dave } })
                response.statusCode.should.equal(403, url)
            }
        })

        it('GET /devices/:id hides the url from an admin outside the team', async function () {
            const admin = await get(`/api/v1/devices/${app.device.hashid}`, 'erin')
            admin.editor.should.have.property('enabled', true)
            admin.editor.should.not.have.property('url')
        })

        it('PUT /devices/:id returns the url to an Owner', async function () {
            const response = await app.inject({
                method: 'PUT',
                url: `/api/v1/devices/${app.device.hashid}`,
                payload: { name: 'device1' },
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(200)
            response.json().editor.should.have.property('url')
        })

        it('GET /teams/:id/devices hides the url from a Viewer', async function () {
            const viewer = editorsOf((await get(`/api/v1/teams/${app.team.hashid}/devices`, 'chris')).devices)
            viewer.length.should.be.above(0)
            viewer.forEach(editor => editor.should.not.have.property('url'))

            const member = editorsOf((await get(`/api/v1/teams/${app.team.hashid}/devices`, 'mia')).devices)
            member.length.should.be.above(0)
            member.forEach(editor => editor.should.have.property('url'))
        })

        it('GET /applications/:id/devices hides the url from a Viewer', async function () {
            const viewer = editorsOf((await get(`/api/v1/applications/${app.application.hashid}/devices`, 'chris')).devices)
            viewer.length.should.be.above(0)
            viewer.forEach(editor => editor.should.not.have.property('url'))

            const member = editorsOf((await get(`/api/v1/applications/${app.application.hashid}/devices`, 'mia')).devices)
            member.length.should.be.above(0)
            member.forEach(editor => editor.should.have.property('url'))
        })

        it('GET /projects/:id/devices hides the url from a Viewer', async function () {
            const viewer = editorsOf((await get(`/api/v1/projects/${app.instance.id}/devices`, 'chris')).devices)
            viewer.length.should.be.above(0)
            viewer.forEach(editor => editor.should.not.have.property('url'))

            const member = editorsOf((await get(`/api/v1/projects/${app.instance.id}/devices`, 'mia')).devices)
            member.length.should.be.above(0)
            member.forEach(editor => editor.should.have.property('url'))
        })

        it('GET /teams/:id/applications/status hides the url from a Viewer', async function () {
            const viewerApps = (await get(`/api/v1/teams/${app.team.hashid}/applications/status`, 'chris')).applications
            const viewer = editorsOf(viewerApps.flatMap(a => a.devices))
            viewer.length.should.be.above(0)
            viewer.forEach(editor => editor.should.not.have.property('url'))

            const memberApps = (await get(`/api/v1/teams/${app.team.hashid}/applications/status`, 'mia')).applications
            const member = editorsOf(memberApps.flatMap(a => a.devices))
            member.length.should.be.above(0)
            member.forEach(editor => editor.should.have.property('url'))
        })

        describe('application role overrides', function () {
            before(async function () {
                app.config.features.register('rbacApplication', true, false)

                const userNina = await app.factory.createUser({ username: 'nina', name: 'Nina', email: 'nina@example.com', password: 'nnPassword' })
                await app.team.addUser(userNina, { through: { role: Roles.Member } })
                const ninaMembership = await app.db.models.TeamMember.findOne({ where: { TeamId: app.team.id, UserId: userNina.id } })
                ninaMembership.permissions = { applications: { [app.application.hashid]: Roles.Viewer } }
                await ninaMembership.save()
                await login('nina', 'nnPassword')

                const userOscar = await app.factory.createUser({ username: 'oscar', name: 'Oscar', email: 'oscar@example.com', password: 'ooPassword' })
                await app.team.addUser(userOscar, { through: { role: Roles.Viewer } })
                const oscarMembership = await app.db.models.TeamMember.findOne({ where: { TeamId: app.team.id, UserId: userOscar.id } })
                oscarMembership.permissions = { applications: { [app.application.hashid]: Roles.Member } }
                await oscarMembership.save()
                await login('oscar', 'ooPassword')
            })

            it('proxy forbids a Member downgraded to Viewer on the instance\'s application', async function () {
                const response = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                    cookies: { sid: TestObjects.tokens.nina }
                })
                response.statusCode.should.equal(403)
            })

            it('proxy allows a Viewer upgraded to Member on the instance\'s application', async function () {
                const response = await app.inject({
                    method: 'GET',
                    url: `/api/v1/devices/${app.device.hashid}/editor/proxy/GET`,
                    cookies: { sid: TestObjects.tokens.oscar }
                })
                response.statusCode.should.equal(502)
            })

            it('GET /teams/:id/devices uses the instance\'s application role for an instance-owned device', async function () {
                const editorFor = async (user) => {
                    const devices = (await get(`/api/v1/teams/${app.team.hashid}/devices`, user)).devices
                    const device = devices.find(d => d.id === app.device.hashid)
                    device.should.have.property('instance')
                    return device.editor
                }

                const downgraded = await editorFor('nina')
                downgraded.should.have.property('enabled', true)
                downgraded.should.not.have.property('url')

                const upgraded = await editorFor('oscar')
                upgraded.should.have.property('url')
            })
        })
    })
})
