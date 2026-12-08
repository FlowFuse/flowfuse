/**
 * Remembers the Personal Access Token a third-party MCP session authenticated with.
 *
 * The MCP endpoint records the token when a request arrives, and the platform automation
 * handler reads it back when the gateway asks for a tool to be run, so the tool runs under
 * the caller's own token.
 *
 * Both sides go through this module so the cache is always created with the same expiry and
 * size, whichever of them touches it first.
 */
const CACHE_NAME = 'mcp-session-token'
const CACHE_TTL = 1000 * 60 * 60 // 1 hour
const CACHE_MAX = 10000

function getCache (app) {
    return app.caches?.getCache?.(CACHE_NAME, { ttl: CACHE_TTL, max: CACHE_MAX })
}

// The session id is chosen by the client, so the user is part of the key: a session id
// borrowed from another user finds nothing.
function keyFor (userId, mcpSessionId) {
    return `${userId}:${mcpSessionId}`
}

/**
 * @param {import('../../forge').ForgeApplication} app
 * @param {string} userId The hashid of the user the session belongs to
 * @param {string} mcpSessionId
 * @param {string} token The caller's Personal Access Token
 */
async function setMcpSessionToken (app, userId, mcpSessionId, token) {
    const cache = getCache(app)
    await cache?.set(keyFor(userId, mcpSessionId), token)
    await cache?.set(mcpSessionId, token) // TODO: remove once replicas have all been upgraded to this release
}

/**
 * @param {import('../../forge').ForgeApplication} app
 * @param {string} userId The hashid of the user making the request
 * @param {string} mcpSessionId
 * @returns {Promise<string|null>} The recorded token, or null if there is none
 */
async function getMcpSessionToken (app, userId, mcpSessionId) {
    if (!userId || !mcpSessionId) {
        return null
    }
    return (await getCache(app)?.get(keyFor(userId, mcpSessionId))) ?? null
}

module.exports = { getMcpSessionToken, setMcpSessionToken }
