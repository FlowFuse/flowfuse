const should = require('should') // eslint-disable-line

const { connectionFor, sharedConnection } = require('../../../../../../forge/ee/lib/timeseries/connection.js')
const { generateManagedCredentials } = require('../../../../../../forge/ee/lib/timeseries/credentials.js')

function database (properties) {
    return { getCredentials: () => properties.credentials, ...properties }
}

describe('Timeseries: connection details', function () {
    describe('connectionFor', function () {
        const managed = database({
            credentials: { username: 't_abc', password: 'pw' },
            endpoints: {
                external: { protocol: 'wss', host: 'abc.ts.example.com', port: 443 }
            }
        })

        it('gives instances and devices the public endpoint', function () {
            connectionFor(managed).should.eql({
                qwp: { protocol: 'wss', host: 'abc.ts.example.com', port: 443, authType: 'basic', username: 't_abc', password: 'pw', tlsVerify: true }
            })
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
