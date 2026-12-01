/**
 * Validation of external server details entered by team owners, and the connection details
 * the config endpoint returns to instances and devices.
 *
 * Every server is reached over the QuestDB Wire Protocol (QWP): a WebSocket on the HTTP port,
 * `/write/v4` for ingest and `/read/v1` for queries, authenticated with HTTP basic or bearer.
 */

const SAFE_HOST = /^[A-Za-z0-9.-]{1,253}$/
const PROTOCOLS = ['ws', 'wss']
const AUTH_TYPES = ['none', 'basic', 'bearer']

class ValidationError extends Error {
    constructor (message) {
        super(message)
        this.code = 'invalid_request'
    }
}

function port (value, label) {
    const number = Number(value)
    if (!Number.isInteger(number) || number < 1 || number > 65535) {
        throw new ValidationError(`${label} must be a port number`)
    }
    return number
}

function optionalString (value, label, max = 16384) {
    if (value === undefined || value === null || value === '') {
        return undefined
    }
    if (typeof value !== 'string' || value.length > max) {
        throw new ValidationError(`${label} is invalid`)
    }
    return value
}

/**
 * Splits external server details into the stored endpoints and the encrypted credentials.
 * Every field is checked here because these values end up in Node-RED settings on instances
 * and devices.
 * @param {{qwp: Object}} input
 * @returns {{endpoints: Object, credentials: Object}}
 */
function parseExternal (input) {
    const qwp = input?.qwp
    if (!qwp || typeof qwp !== 'object') {
        throw new ValidationError('qwp settings are required')
    }
    if (!PROTOCOLS.includes(qwp.protocol)) {
        throw new ValidationError('qwp.protocol must be ws or wss')
    }
    if (!SAFE_HOST.test(qwp.host ?? '')) {
        throw new ValidationError('qwp.host is invalid')
    }
    const authType = qwp.authType ?? 'none'
    if (!AUTH_TYPES.includes(authType)) {
        throw new ValidationError('qwp.authType must be none, basic or bearer')
    }
    if (authType === 'basic' && !qwp.username) {
        throw new ValidationError('qwp.username is required for basic auth')
    }
    if (authType === 'bearer' && !qwp.token) {
        throw new ValidationError('qwp.token is required for bearer auth')
    }

    return {
        endpoints: {
            qwp: {
                protocol: qwp.protocol,
                host: qwp.host,
                port: port(qwp.port ?? 9000, 'qwp.port'),
                tlsVerify: qwp.tlsVerify !== false,
                tlsCa: optionalString(qwp.tlsCa, 'qwp.tlsCa')
            }
        },
        credentials: {
            authType,
            username: optionalString(qwp.username, 'qwp.username', 256),
            password: optionalString(qwp.password, 'qwp.password', 1024),
            token: optionalString(qwp.token, 'qwp.token', 16384)
        }
    }
}

/**
 * Builds the `qwp` block, leaving out the fields that do not apply to the protocol and
 * authentication type
 */
function qwpConnection ({ protocol, host, port, authType = 'none', username, password, token, tlsVerify, tlsCa }) {
    const qwp = { protocol, host, port, authType }
    if (authType === 'basic') {
        qwp.username = username
        qwp.password = password
    } else if (authType === 'bearer') {
        qwp.token = token
    }
    if (protocol === 'wss') {
        qwp.tlsVerify = tlsVerify !== false
        if (tlsCa) {
            qwp.tlsCa = tlsCa
        }
    }
    return Object.fromEntries(Object.entries(qwp).filter(([, value]) => value !== undefined && value !== ''))
}

/**
 * @param {Object} database TimeseriesDatabase instance
 * @param {'internal'|'external'} audience internal for hosted instances, external for devices
 * @returns {{qwp: Object}}
 */
function connectionFor (database, audience) {
    const credentials = database.getCredentials()
    if (database.kind === 'external') {
        return { qwp: qwpConnection({ ...database.endpoints.qwp, ...credentials }) }
    }

    const { internal, external } = database.endpoints
    const endpoint = audience === 'internal' ? { protocol: 'ws', host: internal.host, port: internal.port } : external
    return {
        qwp: qwpConnection({ ...endpoint, authType: 'basic', username: credentials.username, password: credentials.password })
    }
}

/**
 * The one server of `timeseries.shared`, used by teams without a database of their own.
 * Devices get the `external` overrides, for example a public hostname with TLS.
 * @param {Object} shared the `timeseries.shared` config
 * @param {'internal'|'external'} audience
 * @returns {{qwp: Object}}
 */
function sharedConnection (shared, audience) {
    const { external, ...internal } = shared
    const settings = audience === 'external' ? { ...internal, ...external } : internal
    return {
        qwp: qwpConnection({
            ...settings,
            protocol: settings.protocol || 'ws',
            host: settings.host || 'localhost',
            port: settings.port || 9000,
            authType: settings.authType || 'none'
        })
    }
}

module.exports = {
    parseExternal,
    connectionFor,
    sharedConnection,
    qwpConnection,
    ValidationError
}
