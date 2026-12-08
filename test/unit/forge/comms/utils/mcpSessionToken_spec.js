const should = require('should')
const sinon = require('sinon')

const FF_UTIL = require('flowforge-test-utils')
const { getMcpSessionToken, setMcpSessionToken } = FF_UTIL.require('forge/comms/utils/mcpSessionToken')

describe('MCP session token cache', function () {
    function stubApp () {
        const store = new Map()
        const cache = {
            get: async (key) => store.get(key),
            set: async (key, value) => { store.set(key, value) }
        }
        return { caches: { getCache: sinon.stub().returns(cache) } }
    }

    it('returns the token recorded for the same user and session', async function () {
        const app = stubApp()
        await setMcpSessionToken(app, 'user-a', 'session-1', 'token-a')
        should(await getMcpSessionToken(app, 'user-a', 'session-1')).equal('token-a')
    })

    it("does not return a token recorded under another user's session", async function () {
        const app = stubApp()
        await setMcpSessionToken(app, 'user-a', 'session-1', 'token-a')
        should.not.exist(await getMcpSessionToken(app, 'user-b', 'session-1'))
    })

    it('returns nothing without a user or a session', async function () {
        const app = stubApp()
        await setMcpSessionToken(app, 'user-a', 'session-1', 'token-a')
        should.not.exist(await getMcpSessionToken(app, undefined, 'session-1'))
        should.not.exist(await getMcpSessionToken(app, 'user-a', undefined))
    })

    it('asks for the cache with the same expiry and size whether reading or writing', async function () {
        const app = stubApp()
        await getMcpSessionToken(app, 'user-a', 'session-1')
        await setMcpSessionToken(app, 'user-a', 'session-1', 'token-a')

        const [readName, readOptions] = app.caches.getCache.firstCall.args
        const [writeName, writeOptions] = app.caches.getCache.secondCall.args
        readName.should.equal('mcp-session-token')
        writeName.should.equal('mcp-session-token')
        readOptions.should.have.property('ttl', 1000 * 60 * 60)
        readOptions.should.have.property('max', 10000)
        writeOptions.should.eql(readOptions)
    })

    it('returns nothing when the platform has no cache', async function () {
        should.not.exist(await getMcpSessionToken({}, 'user-a', 'session-1'))
        await setMcpSessionToken({}, 'user-a', 'session-1', 'token-a')
    })
    
    // TODO: remove together with the session-id-only write in setMcpSessionToken
    it('also records the token under the session id alone for pods on the previous release', async function () {
        const app = stubApp()
        await setMcpSessionToken(app, 'user-a', 'session-1', 'token-a')
        const cache = app.caches.getCache('mcp-session-token')
        ;(await cache.get('session-1')).should.equal('token-a')
        ;(await cache.get('user-a:session-1')).should.equal('token-a')
    })
})
