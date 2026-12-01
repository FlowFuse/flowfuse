const http = require('http')
const net = require('net')

const questdb = require('@questdb/nodejs-client')
const should = require('should')
const sinon = require('sinon')

const connectionCheck = require('../../../../../../forge/ee/lib/timeseries/connectionCheck.js')

describe('Timeseries: external connection check', function () {
    describe('resolveAllowed', function () {
        const refused = ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:8.8.8.8']
        for (const address of refused) {
            it(`refuses ${address}`, async function () {
                await connectionCheck.resolveAllowed(address, false).should.be.rejectedWith({ code: 'private_address_not_allowed' })
            })
        }

        it('allows a private address when private networks are allowed', async function () {
            const address = await connectionCheck.resolveAllowed('127.0.0.1', true)
            address.should.equal('127.0.0.1')
        })

        it('allows a public address', async function () {
            const address = await connectionCheck.resolveAllowed('8.8.8.8', false)
            address.should.equal('8.8.8.8')
        })

        it('reports a host that does not resolve', async function () {
            await connectionCheck.resolveAllowed('does-not-exist.invalid', true).should.be.rejectedWith({ code: 'host_not_found' })
        })
    })

    describe('check', function () {
        let server
        let port
        let lastAuth
        let upgradeStatus
        const basic = 'Basic ' + Buffer.from('writer:secret').toString('base64')

        before(async function () {
            server = http.createServer((req, res) => {
                lastAuth = req.headers.authorization
                if (req.url !== '/ping') {
                    res.writeHead(404).end()
                } else if (req.headers.authorization !== basic) {
                    res.writeHead(401).end()
                } else {
                    res.writeHead(204).end()
                }
            })
            server.on('upgrade', (req, socket) => {
                socket.end(`HTTP/1.1 ${upgradeStatus} Refused\r\nContent-Length: 0\r\n\r\n`)
            })
            await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
            port = server.address().port
        })

        after(function () {
            server.close()
        })

        beforeEach(function () {
            upgradeStatus = 401
            lastAuth = undefined
        })

        afterEach(function () {
            sinon.restore()
        })

        async function freePort () {
            const probe = net.createServer()
            await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
            const { port } = probe.address()
            await new Promise(resolve => probe.close(resolve))
            return port
        }

        function details (extra = {}) {
            return { protocol: 'ws', host: 'localhost', port, authType: 'basic', username: 'writer', password: 'secret', ...extra }
        }

        function fakeSession (rows) {
            const query = {
                completion: Promise.resolve(),
                async * [Symbol.asyncIterator] () {
                    yield { rows: () => rows }
                }
            }
            return { query: sinon.stub().resolves(query), close: sinon.stub().resolves() }
        }

        it('runs select 1 over QWP with the same credentials after a successful ping', async function () {
            const session = fakeSession([{ 1: 1 }])
            const connect = sinon.stub(questdb, 'connectQwpNodeEgress').resolves(session)
            const result = await connectionCheck.check(details(), { allowPrivateNetworks: true })
            result.should.eql({ ok: true })
            lastAuth.should.equal(basic)
            connect.firstCall.args[0].should.match({ url: `ws://localhost:${port}/read/v1`, authorization: basic })
            session.query.calledOnceWithExactly('select 1').should.be.true()
            session.close.calledOnce.should.be.true()
        })

        it('reports an unexpected query result', async function () {
            sinon.stub(questdb, 'connectQwpNodeEgress').resolves(fakeSession([]))
            const result = await connectionCheck.check(details(), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'unexpected_response' })
        })

        it('reports wrong credentials found by /ping', async function () {
            const connect = sinon.stub(questdb, 'connectQwpNodeEgress')
            const result = await connectionCheck.check(details({ password: 'wrong' }), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'authentication_failed' })
            connect.called.should.be.false()
        })

        it('reports a WebSocket upgrade refused with 401', async function () {
            const result = await connectionCheck.check(details(), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'authentication_failed' })
        })

        it('reports a WebSocket upgrade that is not served', async function () {
            upgradeStatus = 404
            const result = await connectionCheck.check(details(), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'connection_failed' })
        })

        it('reports a refused connection as unreachable', async function () {
            const result = await connectionCheck.check(details({ port: await freePort() }), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'unreachable' })
        })

        it('reports a TLS failure', async function () {
            const result = await connectionCheck.check(details({ protocol: 'wss' }), { allowPrivateNetworks: true })
            result.should.eql({ ok: false, error: 'tls_error' })
        })

        it('does not contact a private host unless allowed', async function () {
            const result = await connectionCheck.check(details())
            result.should.eql({ ok: false, error: 'private_address_not_allowed' })
            should.not.exist(lastAuth)
        })

        it('needs a host', async function () {
            const result = await connectionCheck.check({ protocol: 'ws', port })
            result.should.eql({ ok: false, error: 'not_configured' })
        })
    })
})
