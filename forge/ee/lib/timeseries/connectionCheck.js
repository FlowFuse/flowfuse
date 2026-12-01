/**
 * Checks that forge can reach an external QuestDB server: HTTP `/ping`, then a QWP query
 * (`select 1` on `/read/v1`), so the team owner sees straight away whether the details they
 * entered work.
 *
 * forge connects to hosts the team owner typed in, so this is a server-side request on their
 * behalf. Unless allowPrivateNetworks is set, every resolved address must be public: loopback,
 * private, link-local (including cloud metadata), CGNAT and similar ranges are refused. The
 * connection then goes to the address that was checked, so a second DNS answer can't redirect
 * it. Errors are reduced to a short code so the check can't be used to read internal responses.
 */
const dns = require('dns/promises')
const http = require('http')
const https = require('https')
const net = require('net')

const questdb = require('@questdb/nodejs-client')

const TIMEOUT = 5000

const blocked = new net.BlockList()
for (const [address, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4]
]) {
    blocked.addSubnet(address, prefix, 'ipv4')
}
for (const [address, prefix] of [
    ['::', 128],
    ['::1', 128],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8]
]) {
    blocked.addSubnet(address, prefix, 'ipv6')
}

// IPv4-mapped IPv6 addresses (::ffff:a.b.c.d, in any notation) are refused outright: public
// DNS doesn't hand them out, and they could carry a private IPv4 address. They live in their
// own list because a ::ffff:0:0/96 rule in the main list would also match every IPv4 lookup.
const mapped = new net.BlockList()
mapped.addSubnet('::ffff:0:0', 96, 'ipv6')

function isBlocked (address, family) {
    if (family === 6) {
        return mapped.check(address, 'ipv6') || blocked.check(address, 'ipv6')
    }
    return blocked.check(address, 'ipv4')
}

class CheckError extends Error {
    constructor (code) {
        super(code)
        this.code = code
    }
}

/**
 * @param {string} host
 * @param {boolean} allowPrivateNetworks
 * @returns {Promise<string>} the address to connect to
 */
async function resolveAllowed (host, allowPrivateNetworks) {
    let addresses
    try {
        addresses = await dns.lookup(host, { all: true, verbatim: true })
    } catch (_) {
        throw new CheckError('host_not_found')
    }
    if (addresses.length === 0) {
        throw new CheckError('host_not_found')
    }
    if (!allowPrivateNetworks) {
        for (const { address, family } of addresses) {
            if (isBlocked(address, family)) {
                throw new CheckError('private_address_not_allowed')
            }
        }
    }
    // Prefer IPv4, which more servers listen on
    const preferred = addresses.find(({ family }) => family === 4) || addresses[0]
    return preferred.address
}

function errorCode (err) {
    if (err instanceof CheckError) {
        return err.code
    }
    const cause = err?.cause?.code || err?.code
    if (err?.statusCode === 401 || err?.statusCode === 403 || err?.kind === 'authentication') {
        return 'authentication_failed'
    }
    if (err?.kind === 'timeout' || err?.name === 'QwpEgressQueryTimeoutError' || cause === 'ETIMEDOUT' || cause === 'timeout') {
        return 'timeout'
    }
    if (/certificate|self.signed|SSL|TLS/i.test(`${err?.message} ${err?.cause?.message}`) || /^(CERT_|ERR_TLS|DEPTH_ZERO|UNABLE_TO|ERR_SSL)/.test(cause || '')) {
        return 'tls_error'
    }
    if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN'].includes(cause)) {
        return 'unreachable'
    }
    return 'connection_failed'
}

function pinnedLookup (address) {
    return (_hostname, opts, callback) => {
        if (opts?.all) {
            callback(null, [{ address, family: net.isIP(address) }])
        } else {
            callback(null, address, net.isIP(address))
        }
    }
}

function authorizationHeader (qwp) {
    if (qwp.authType === 'basic') {
        return 'Basic ' + Buffer.from(`${qwp.username ?? ''}:${qwp.password ?? ''}`).toString('base64')
    }
    if (qwp.authType === 'bearer') {
        return `Bearer ${qwp.token ?? ''}`
    }
    return undefined
}

function tlsOptions (qwp) {
    const options = { servername: qwp.host, rejectUnauthorized: qwp.tlsVerify !== false }
    if (qwp.tlsCa) {
        options.ca = qwp.tlsCa
    }
    return options
}

function ping (qwp, address) {
    return new Promise((resolve, reject) => {
        const secure = qwp.protocol === 'wss'
        const authorization = authorizationHeader(qwp)
        const options = {
            method: 'GET',
            path: '/ping',
            port: qwp.port,
            headers: authorization ? { Authorization: authorization } : {},
            timeout: TIMEOUT,
            // Connect to the checked address, keep the hostname for Host and TLS
            host: qwp.host,
            lookup: pinnedLookup(address)
        }
        if (secure) {
            Object.assign(options, tlsOptions(qwp))
        }
        const req = (secure ? https : http).request(options, res => {
            res.resume()
            if (res.statusCode === 401 || res.statusCode === 403) {
                reject(new CheckError('authentication_failed'))
            } else if (res.statusCode >= 200 && res.statusCode < 300) {
                resolve()
            } else {
                reject(new CheckError('unexpected_response'))
            }
        })
        req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'timeout' })))
        req.on('error', reject)
        req.end()
    })
}

async function selectOne (qwp, address) {
    const secure = qwp.protocol === 'wss'
    const agentOptions = { lookup: pinnedLookup(address) }
    if (secure) {
        Object.assign(agentOptions, tlsOptions(qwp))
    }
    const agent = secure ? new https.Agent(agentOptions) : new http.Agent(agentOptions)
    const session = await questdb.connectQwpNodeEgress({
        url: `${qwp.protocol}://${qwp.host}:${qwp.port}/read/v1`,
        authorization: authorizationHeader(qwp),
        agent,
        connectTimeoutMs: TIMEOUT,
        queryTimeoutMs: TIMEOUT,
        reconnect: false
    })
    try {
        const query = await session.query('select 1')
        let rows = 0
        for await (const batch of query) {
            rows += [...batch.rows()].length
        }
        await query.completion
        if (rows !== 1) {
            throw new CheckError('unexpected_response')
        }
    } finally {
        await session.close().catch(() => {})
        agent.destroy()
    }
}

/**
 * @param {{protocol: string, host: string, port: number, authType?: string, username?: string, password?: string, token?: string, tlsVerify?: boolean, tlsCa?: string}} qwp
 *   full connection details, credentials included
 * @param {{allowPrivateNetworks?: boolean}} [options]
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
async function check (qwp, options = {}) {
    if (!qwp?.host) {
        return { ok: false, error: 'not_configured' }
    }
    try {
        const address = await resolveAllowed(qwp.host, options.allowPrivateNetworks === true)
        await ping(qwp, address)
        await selectOne(qwp, address)
        return { ok: true }
    } catch (err) {
        return { ok: false, error: errorCode(err) }
    }
}

module.exports = {
    check,
    resolveAllowed
}
