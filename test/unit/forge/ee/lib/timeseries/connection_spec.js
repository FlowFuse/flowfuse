const should = require('should') // eslint-disable-line

const { parseExternal, connectionFor, sharedConnection, ValidationError } = require('../../../../../../forge/ee/lib/timeseries/connection.js')
const { generateManagedCredentials } = require('../../../../../../forge/ee/lib/timeseries/credentials.js')

function database (properties) {
    return { getCredentials: () => properties.credentials, ...properties }
}

describe('Timeseries: connection details', function () {
    describe('parseExternal', function () {
        const input = { qwp: { protocol: 'wss', host: 'questdb.example.com', port: 9000, authType: 'basic', username: 'writer', password: 'secret' } }

        it('splits the endpoint from the credentials', function () {
            const { endpoints, credentials } = parseExternal(input)
            endpoints.should.eql({ qwp: { protocol: 'wss', host: 'questdb.example.com', port: 9000, tlsVerify: true, tlsCa: undefined } })
            credentials.should.match({ authType: 'basic', username: 'writer', password: 'secret' })
        })

        it('defaults the port and authentication', function () {
            const { endpoints, credentials } = parseExternal({ qwp: { protocol: 'ws', host: 'questdb' } })
            endpoints.qwp.port.should.equal(9000)
            credentials.authType.should.equal('none')
        })

        const invalid = [
            ['no qwp block', {}, /qwp settings are required/],
            ['a protocol that is not ws or wss', { qwp: { protocol: 'http', host: 'questdb' } }, /qwp.protocol/],
            ['a host with unsafe characters', { qwp: { protocol: 'ws', host: 'bad host;' } }, /qwp.host/],
            ['a port out of range', { qwp: { protocol: 'ws', host: 'questdb', port: 70000 } }, /qwp.port/],
            ['an unknown auth type', { qwp: { protocol: 'ws', host: 'questdb', authType: 'digest' } }, /qwp.authType/],
            ['basic auth without a user name', { qwp: { protocol: 'ws', host: 'questdb', authType: 'basic' } }, /qwp.username/],
            ['bearer auth without a token', { qwp: { protocol: 'ws', host: 'questdb', authType: 'bearer' } }, /qwp.token/],
            ['the old ILP and PGWire blocks', { ilp: { protocol: 'http', host: 'questdb' }, pgwire: { host: 'questdb', user: 'u' } }, /qwp settings are required/]
        ]
        for (const [name, body, message] of invalid) {
            it(`refuses ${name}`, function () {
                (() => parseExternal(body)).should.throw(ValidationError, { message })
            })
        }
    })

    describe('connectionFor', function () {
        const managed = database({
            kind: 'managed',
            credentials: { username: 't_abc', password: 'pw' },
            endpoints: {
                internal: { host: 'ts-abc.flowfuse-timeseries.svc', port: 9000 },
                external: { protocol: 'wss', host: 'abc.ts.example.com', port: 443 }
            }
        })

        it('gives hosted instances the internal endpoint over ws', function () {
            connectionFor(managed, 'internal').should.eql({
                qwp: { protocol: 'ws', host: 'ts-abc.flowfuse-timeseries.svc', port: 9000, authType: 'basic', username: 't_abc', password: 'pw' }
            })
        })

        it('gives devices the external endpoint', function () {
            connectionFor(managed, 'external').should.eql({
                qwp: { protocol: 'wss', host: 'abc.ts.example.com', port: 443, authType: 'basic', username: 't_abc', password: 'pw', tlsVerify: true }
            })
        })

        it('returns an external server as entered to both audiences, leaving out what does not apply', function () {
            const { endpoints, credentials } = parseExternal({ qwp: { protocol: 'ws', host: 'questdb', authType: 'bearer', token: 'tok', username: 'ignored', tlsCa: 'PEM' } })
            const external = database({ kind: 'external', endpoints, credentials })
            for (const audience of ['internal', 'external']) {
                connectionFor(external, audience).should.eql({ qwp: { protocol: 'ws', host: 'questdb', port: 9000, authType: 'bearer', token: 'tok' } })
            }
        })

        it('keeps the CA of an external wss server', function () {
            const { endpoints, credentials } = parseExternal({ qwp: { protocol: 'wss', host: 'questdb', tlsVerify: false, tlsCa: 'PEM' } })
            const connection = connectionFor(database({ kind: 'external', endpoints, credentials }), 'external')
            connection.qwp.should.match({ protocol: 'wss', authType: 'none', tlsVerify: false, tlsCa: 'PEM' })
        })
    })

    describe('sharedConnection', function () {
        const shared = {
            protocol: 'ws',
            host: 'questdb',
            port: 9000,
            authType: 'basic',
            username: 'admin',
            password: 'quest',
            external: { protocol: 'wss', host: 'questdb.example.com', port: 443 }
        }

        it('gives instances the shared server', function () {
            sharedConnection(shared, 'internal').should.eql({
                qwp: { protocol: 'ws', host: 'questdb', port: 9000, authType: 'basic', username: 'admin', password: 'quest' }
            })
        })

        it('gives devices the external overrides on top of it', function () {
            sharedConnection(shared, 'external').should.eql({
                qwp: { protocol: 'wss', host: 'questdb.example.com', port: 443, authType: 'basic', username: 'admin', password: 'quest', tlsVerify: true }
            })
        })

        it('defaults to an open server on localhost', function () {
            sharedConnection({}, 'internal').should.eql({ qwp: { protocol: 'ws', host: 'localhost', port: 9000, authType: 'none' } })
        })
    })

    describe('generateManagedCredentials', function () {
        it('is a user name and password only', function () {
            const credentials = generateManagedCredentials('abc123def456')
            credentials.should.have.keys('username', 'password')
            credentials.username.should.equal('t_abc123def456')
            credentials.password.should.have.length(24)
        })
    })
})
