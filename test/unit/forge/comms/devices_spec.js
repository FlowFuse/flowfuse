const sleep = require('util').promisify(setTimeout)

const should = require('should') // eslint-disable-line
const sinon = require('sinon')

const setup = require('../routes/setup')

const FF_UTIL = require('flowforge-test-utils')
const { DeviceCommsHandler } = FF_UTIL.require('forge/comms/devices')

describe('DeviceCommsHandler', function () {
    let app
    const TestObjects = {}

    async function setupCE () {
        app = await setup()
        await setupTestObjects()
    }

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

    async function setupTestObjects () {
        // alice : admin
        // ATeam ( alice  (owner) )

        // Alice create in setup()
        TestObjects.alice = await app.db.models.User.byUsername('alice')
        // ATeam create in setup()
        TestObjects.ATeam = await app.db.models.Team.byName('ATeam')
        // Alice set as ATeam owner in setup()

        TestObjects.ProjectA = app.project
        TestObjects.ProjectACredentials = await TestObjects.ProjectA.refreshAuthTokens()

        TestObjects.device = await app.factory.createDevice({
            name: 'device1'
        }, TestObjects.ATeam)

        TestObjects.applicationDevice = await app.factory.createDevice({
            name: 'device2',
            ownerType: 'application'
        }, TestObjects.ATeam)

        TestObjects.tokens = {}
        await login('alice', 'aaPassword')
    }

    before(async function () {
        return setupCE()
    })

    after(async function () {
        await app.close()
    })
    /**
     * Get a mocked websocket/socket object. They are 99% the same for the purposes
     * of our tests - only different being one uses 'publish' and one uses 'send'
     */
    function mockSocket () {
        let received = []
        const handlers = {}
        return {
            platformId: 'test-platform-id',
            publish: (topic, payload, opts, callback) => {
                received.push({ topic, payload })
                if (callback) {
                    setImmediate(() => callback())
                }
            },
            send: (data) => {
                received.push(data)
            },
            on: (event, callback) => {
                handlers[event] = callback
            },
            emit: function () {
                const evt = arguments[0]
                const args = Array.prototype.slice.call(arguments, 1)
                handlers[evt].apply(null, args)
            },
            received: () => received,
            clearReceived: () => { received = [] }
        }
    }

    describe('Device Logs', function () {
        it('provide MQTT credentials for Device logs', async function () {
            const response = await app.inject({
                method: 'POST',
                url: `/api/v1/devices/${TestObjects.applicationDevice.hashid}/logs`,
                cookies: { sid: TestObjects.tokens.alice }
            })
            response.statusCode.should.equal(200)
            const body = response.json()
            body.should.have.property('url', ':test:')
            body.should.have.property('username')
            body.should.have.property('password')
            body.username.should.startWith('frontend:')
            body.password.should.startWith('ffbf_')
        })
    })

    describe('Device Status', function () {
        let oldHandler
        let client
        beforeEach(function () {
            client = mockSocket()
            const commsHandler = DeviceCommsHandler(app, client)

            oldHandler = app.comms.devices
            app.comms.devices = commsHandler
        })

        after(function () {
            app.comms.devices = oldHandler
        })

        afterEach(function () {
            app.comms.devices.stopLogWatcher()
        })

        it('handles the device is not found', async function () {
            client.emit('status/device', {
                id: 'bad-device-id',
                status: 'online'
            })

            // Task happens async
            await sleep(100)
        })

        it('handles receiving a status payload with unknown objects', async function () {
            client.emit('status/device', {
                id: TestObjects.device.hashid,
                status: JSON.stringify({
                    state: 'online',
                    project: 'unknown-project',
                    application: 'unknown-application',
                    snapshot: 'unknown-snapshot',
                    settings: 'incorrect-settings'
                })
            })

            // Task happens async
            await sleep(100)

            // Should have received update command
            client.received().should.have.length(1)

            const msg = client.received()[0]
            msg.should.have.property('topic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/command`)
            msg.should.have.property('payload')
            const payload = JSON.parse(msg.payload)
            payload.should.have.property('command', 'update')
        })

        it('updates the active snapshot ID if it is found in the database', async function () {
            TestObjects.device.Team = await TestObjects.device.getTeam() // .Team is not loaded in the tests

            const knownSnapshot = await app.db.models.ProjectSnapshot.create({
                name: 'Test Snapshot',
                description: 'Test Description',
                flows: {},
                ApplicationId: TestObjects.device.ApplicationId,
                DeviceId: TestObjects.applicationDevice.id,
                UserId: TestObjects.alice.id
            })

            client.emit('status/device', {
                id: TestObjects.applicationDevice.hashid,
                status: JSON.stringify({
                    state: 'online',
                    snapshot: knownSnapshot.hashid
                })
            })

            // Task happens async
            await sleep(100)

            await TestObjects.applicationDevice.reload()

            TestObjects.applicationDevice.activeSnapshotId.should.equal(knownSnapshot.id)
        })

        it('sends update to clear application device configuration if device agent is older than 1.11.0', async function () {
            client.emit('status/device', {
                id: TestObjects.applicationDevice.hashid,
                status: JSON.stringify({
                    state: 'online',
                    application: 'an-application',
                    snapshot: 'an-snapshot',
                    settings: 'some-settings',
                    agentVersion: '1.14.0'
                })
            })

            // Task happens async
            await sleep(100)

            // Should have received update command
            client.received().should.have.length(1)

            const msg = client.received()[0]
            msg.should.have.property('topic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.applicationDevice.hashid}/command`)
            msg.should.have.property('payload')
            const payload = JSON.parse(msg.payload)
            payload.should.have.property('command', 'update')
            payload.should.have.property('project', null)
            payload.should.have.property('snapshot', null)
        })

        it('forwards a team status notification only when the device state changes', async function () {
            const device = await app.factory.createDevice({ name: 'status-forward-device' }, TestObjects.ATeam)
            // Seed a known online baseline so the first emit is a pure state change, not an offline->online flip (which also broadcasts)
            device.state = 'stopped'
            device.lastSeenAt = new Date()
            await device.save()
            const notifySpy = sinon.spy(app.comms.team, 'notifyDeviceState')
            try {
                // state changes -> notifies with { teamHash, deviceHashid, state }
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()
                notifySpy.firstCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'running', onlineStatus: 'online' }])

                // same state again -> no further notification
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()

                // state changes again -> notifies again
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'stopped' }) })
                await sleep(100)
                notifySpy.calledTwice.should.be.true()
                notifySpy.secondCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'stopped', onlineStatus: 'online' }])
            } finally {
                notifySpy.restore()
            }
        })

        it('forwards an online-status flip even when the device state is unchanged', async function () {
            const device = await app.factory.createDevice({ name: 'online-flip-device' }, TestObjects.ATeam)
            // Seed a long-gone (offline) device with a known state; a same-state check-in should still broadcast the online flip
            device.state = 'running'
            device.lastSeenAt = new Date(Date.now() - (31 * 60 * 1000))
            await device.save()
            const notifySpy = sinon.spy(app.comms.team, 'notifyDeviceState')
            try {
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()
                notifySpy.firstCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'running', onlineStatus: 'online' }])
            } finally {
                notifySpy.restore()
                await device.destroy()
            }
        })

        it('suppresses the transient stopped broadcast while restarting, but still records the state', async function () {
            const device = await app.factory.createDevice({ name: 'restart-mask-device' }, TestObjects.ATeam)
            const notifySpy = sinon.spy(app.comms.team, 'notifyDeviceState')
            // a restarting device is connected, so keep it recently-seen (online) to isolate the mask from the online-flip broadcast
            const setRestarting = async () => { device.state = 'restarting'; device.lastSeenAt = new Date(); await device.save() }
            try {
                await setRestarting()
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'stopped' }) })
                await sleep(100)
                // no UI broadcast (avoids the restarting → stopped flash)...
                notifySpy.called.should.be.false()
                await device.reload()
                // ...but the real state is still persisted, so a genuinely-stopped device self-corrects
                device.state.should.equal('stopped')

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()
                notifySpy.firstCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'running', onlineStatus: 'online' }])
                await device.reload()
                device.state.should.equal('running')

                await setRestarting()
                notifySpy.resetHistory()
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'crashed' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()
                notifySpy.firstCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'crashed', onlineStatus: 'online' }])
                await device.reload()
                device.state.should.equal('crashed')

                await setRestarting()
                notifySpy.resetHistory()
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'warning' }) })
                await sleep(100)
                notifySpy.calledOnce.should.be.true()
                notifySpy.firstCall.args.should.eql([TestObjects.ATeam.hashid, device.hashid, { state: 'warning', onlineStatus: 'online' }])
                await device.reload()
                device.state.should.equal('warning')
            } finally {
                notifySpy.restore()
            }
        })

        describe('editor tunnel', function () {
            // The suite is at the unlicensed device limit, so these tests reuse TestObjects.device
            let original
            before(async function () {
                await TestObjects.device.reload()
                original = {
                    mode: TestObjects.device.mode,
                    editorToken: TestObjects.device.editorToken,
                    editorConnected: TestObjects.device.editorConnected
                }
            })

            afterEach(async function () {
                await TestObjects.device.reload()
                Object.assign(TestObjects.device, original)
                await TestObjects.device.save()
            })

            async function setEditorState ({ editorToken, editorConnected }) {
                const device = TestObjects.device
                await device.reload()
                device.mode = 'developer'
                device.editorToken = editorToken
                device.editorConnected = editorConnected
                await device.save()
                return device
            }

            // The platform only asks once the tunnel was seen down on an earlier status update, 30s before
            function seenDownEarlier (device, entry = {}) {
                app.comms.devices.editorTunnelRestarts.set(device.hashid, { lastAttempt: 0, failures: 0, ...entry, downSince: Date.now() - 31000 })
            }

            function startEditorCommands () {
                return client.received()
                    .map(msg => JSON.parse(msg.payload))
                    .filter(payload => payload.command === 'startEditor')
            }

            it('asks the device to restart its editor tunnel when the editor is enabled but not connected', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device)

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                const commands = startEditorCommands()
                commands.should.have.length(1)
                commands[0].should.have.property('deviceId', device.hashid)
                commands[0].should.have.property('payload')
                commands[0].payload.should.have.property('token', 'ffde_editor-token')

                // reply so the pending command does not wait for its timeout
                client.emit('response/device', {
                    id: device.hashid,
                    message: JSON.stringify({
                        command: 'startEditor',
                        correlationData: commands[0].correlationData,
                        payload: { connected: true, token: 'ffde_editor-token' }
                    })
                })
            })

            it('asks the device to restart its editor tunnel at most once per interval', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device)

                for (let i = 0; i < 3; i++) {
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                }

                const commands = startEditorCommands()
                commands.should.have.length(1)

                client.emit('response/device', {
                    id: device.hashid,
                    message: JSON.stringify({
                        command: 'startEditor',
                        correlationData: commands[0].correlationData,
                        payload: { connected: true, token: 'ffde_editor-token' }
                    })
                })
            })

            it('waits until the tunnel has been down on an earlier status update before asking', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)
                startEditorCommands().should.have.length(0)
                app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('downSince').which.is.a.Number()

                // the same status update 30s later
                app.comms.devices.editorTunnelRestarts.get(device.hashid).downSince = Date.now() - 31000
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                const commands = startEditorCommands()
                commands.should.have.length(1)
                client.emit('response/device', {
                    id: device.hashid,
                    message: JSON.stringify({
                        command: 'startEditor',
                        correlationData: commands[0].correlationData,
                        payload: { connected: true, token: 'ffde_editor-token' }
                    })
                })
            })

            it('does not ask a device that has just started Node-RED', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device, { failures: 1 })

                // an agent starting up reports Node-RED not running, then running as it starts its own tunnel
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'stopped', mode: 'developer' }) })
                await sleep(100)
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                startEditorCommands().should.have.length(0)
                app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 1)
            })

            it('does not ask an agent that started in the last 20 seconds', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device)

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer', health: { uptime: 5 } }) })
                await sleep(100)

                startEditorCommands().should.have.length(0)
                app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('downSince', null)
            })

            it('does not ask agents that retry their own editor tunnel', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device)

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer', agentVersion: '4.3.1' }) })
                await sleep(100)
                startEditorCommands().should.have.length(0)

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer', agentVersion: '4.3.0' }) })
                await sleep(100)
                const commands = startEditorCommands()
                commands.should.have.length(1)
                client.emit('response/device', {
                    id: device.hashid,
                    message: JSON.stringify({
                        command: 'startEditor',
                        correlationData: commands[0].correlationData,
                        payload: { connected: true, token: 'ffde_editor-token' }
                    })
                })
            })

            it('does not restart the editor tunnel while the editor is being enabled', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })

                const enabling = app.comms.devices.enableEditor(TestObjects.ATeam.hashid, device.hashid, 'ffde_editor-token')
                await sleep(5)
                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                const commands = startEditorCommands()
                commands.should.have.length(1)

                client.emit('response/device', {
                    id: device.hashid,
                    message: JSON.stringify({
                        command: 'startEditor',
                        correlationData: commands[0].correlationData,
                        payload: { connected: true, token: 'ffde_editor-token' }
                    })
                })
                await enabling
            })

            it('counts a failed restart and waits twice as long before asking again', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device)
                const stub = sinon.stub(app.comms.devices, 'sendCommandAwaitReply').rejects(new Error('Command timed out'))
                try {
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(1)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 1)
                    app.comms.devices.editorTunnelRestartInterval(device.hashid).should.equal(20000)

                    // 15s later is past the base interval but not the doubled one
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).lastAttempt = Date.now() - 15000
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(1)

                    // 25s later it asks again, and a second failure doubles the interval again
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).lastAttempt = Date.now() - 25000
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(2)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 2)
                    app.comms.devices.editorTunnelRestartInterval(device.hashid).should.equal(40000)
                } finally {
                    stub.restore()
                }
            })

            it('stops asking after five failed restarts in a row', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                const stub = sinon.stub(app.comms.devices, 'sendCommandAwaitReply').rejects(new Error('Command timed out'))
                const warnSpy = sinon.spy(app.log, 'warn')
                try {
                    seenDownEarlier(device, { failures: 4 })
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(1)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 5)
                    warnSpy.calledWithMatch({ msg: 'Device editor tunnel restart abandoned', device: device.hashid }).should.be.true()

                    // long past any interval, it still does not ask again
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).lastAttempt = 0
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(1)
                } finally {
                    stub.restore()
                    warnSpy.restore()
                }
            })

            it('starts counting again when a user enables the editor', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                app.comms.devices.editorTunnelRestarts.set(device.hashid, { lastAttempt: 0, failures: 5 })
                const stub = sinon.stub(app.comms.devices, 'sendCommandAwaitReply').rejects(new Error('Command timed out'))
                try {
                    await app.comms.devices.enableEditor(TestObjects.ATeam.hashid, device.hashid, 'ffde_editor-token').should.be.rejected()
                    stub.callCount.should.equal(1)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 1)
                } finally {
                    stub.restore()
                }
            })

            it('resets the failure count when a restart succeeds', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })
                seenDownEarlier(device, { failures: 3 })
                const stub = sinon.stub(app.comms.devices, 'sendCommandAwaitReply').resolves(true)
                try {
                    client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                    await sleep(100)
                    stub.callCount.should.equal(1)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('failures', 0)
                    app.comms.devices.editorTunnelRestarts.get(device.hashid).should.have.property('downSince', null)
                    app.comms.devices.editorTunnelRestartInterval(device.hashid).should.equal(10000)
                } finally {
                    stub.restore()
                }
            })

            it('forgets failed restarts once the tunnel is connected', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: true })
                app.comms.devices.editorTunnelRestarts.set(device.hashid, { lastAttempt: Date.now(), failures: 4 })

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                app.comms.devices.editorTunnelRestarts.has(device.hashid).should.be.false()
                app.comms.devices.editorTunnelRestartInterval(device.hashid).should.equal(10000)
            })

            it('does not restart the editor tunnel when it is connected', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: true })
                app.comms.devices.editorTunnelRestarts.set(device.hashid, { lastAttempt: Date.now(), failures: 0 })

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                startEditorCommands().should.have.length(0)
                app.comms.devices.editorTunnelRestarts.has(device.hashid).should.be.false()
            })

            it('does not start the editor tunnel when the editor is not enabled', async function () {
                const device = await setEditorState({ editorToken: '', editorConnected: false })

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'running', mode: 'developer' }) })
                await sleep(100)

                startEditorCommands().should.have.length(0)
            })

            it('does not start the editor tunnel when Node-RED is not running', async function () {
                const device = await setEditorState({ editorToken: 'ffde_editor-token', editorConnected: false })

                client.emit('status/device', { id: device.hashid, status: JSON.stringify({ state: 'stopped', mode: 'developer' }) })
                await sleep(100)

                startEditorCommands().should.have.length(0)
            })
        })
    })

    describe('sendCommandAwaitReply', async function () {
        let commsHandler
        let client
        before(function () {
            client = mockSocket()
            commsHandler = DeviceCommsHandler(app, client)
        })
        afterEach(function () {
            client.clearReceived()
        })
        after(function () {
            commsHandler.stopLogWatcher()
        })

        it('Times out command', async function () {
            const start = Date.now()
            return commsHandler.sendCommandAwaitReply(TestObjects.ATeam.hashid, TestObjects.device.hashid, 'command', { a: 123 }, { timeout: 200 }).catch(err => {
                // Expect this to reject
                (Date.now() - start).should.be.approximately(200, 30)
                err.message.should.match(/Command timed out/)
            })
        })

        it('sends command to device and blocks until response received', async function () {
            const commandPromise = commsHandler.sendCommandAwaitReply(TestObjects.ATeam.hashid, TestObjects.device.hashid, 'command', { a: 123 }, { timeout: 200 })
            await sleep(5)
            client.received().should.have.length(1)
            const message = client.received()[0]
            message.should.have.property('topic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/command`)
            const payload = JSON.parse(message.payload)
            payload.should.have.property('command', 'command')
            payload.should.have.property('deviceId', TestObjects.device.hashid)
            payload.should.have.property('teamId', TestObjects.ATeam.hashid)
            payload.should.have.property('correlationData')
            payload.should.have.property('createdAt')
            payload.should.have.property('expiresAt')
            payload.should.have.property('responseTopic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/response/test-platform-id`)

            client.emit('response/device', {
                id: TestObjects.device.hashid,
                message: JSON.stringify({
                    command: 'command',
                    correlationData: payload.correlationData,
                    payload: { a: 123 }
                })
            })
            return commandPromise.then(result => {
                result.should.have.property('a', 123)
                return true
            })
        })

        it('sends command to enable device editor', async function () {
            const commandPromise = commsHandler.enableEditor(TestObjects.ATeam.hashid, TestObjects.device.hashid, 'random-token')
            await sleep(5)
            client.received().should.have.length(1)
            const message = client.received()[0]
            message.should.have.property('topic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/command`)
            const payload = JSON.parse(message.payload)
            payload.should.have.property('command', 'startEditor')
            payload.should.have.property('deviceId', TestObjects.device.hashid)
            payload.should.have.property('teamId', TestObjects.ATeam.hashid)
            payload.should.have.property('correlationData')
            payload.should.have.property('createdAt')
            payload.should.have.property('expiresAt')
            payload.should.have.property('responseTopic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/response/test-platform-id`)
            payload.should.have.property('payload')
            payload.payload.should.have.property('token', 'random-token')

            client.emit('response/device', {
                id: TestObjects.device.hashid,
                message: JSON.stringify({
                    command: 'startEditor',
                    correlationData: payload.correlationData,
                    payload: { token: payload.token }
                })
            })
            return commandPromise
        })

        it('sends command to disabled device editor without blocking on response', async function () {
            const commandPromise = commsHandler.disableEditor(TestObjects.ATeam.hashid, TestObjects.device.hashid)
            await sleep(5)
            client.received().should.have.length(1)
            const message = client.received()[0]
            message.should.have.property('topic', `ff/v1/${TestObjects.ATeam.hashid}/d/${TestObjects.device.hashid}/command`)
            const payload = JSON.parse(message.payload)
            payload.should.have.property('command', 'stopEditor')
            return commandPromise
        })
    })
})
