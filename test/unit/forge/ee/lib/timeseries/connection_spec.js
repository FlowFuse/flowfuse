const should = require('should') // eslint-disable-line

const { connectionFor } = require('../../../../../../forge/ee/lib/timeseries/connection.js')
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

    describe('generateManagedCredentials', function () {
        it('is a user name and password only', function () {
            const credentials = generateManagedCredentials('abc123def456')
            credentials.should.have.keys('username', 'password')
            credentials.username.should.equal('t_abc123def456')
            credentials.password.should.have.length(24)
        })
    })
})
