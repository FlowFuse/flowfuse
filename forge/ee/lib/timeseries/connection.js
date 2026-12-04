/**
 * The connection details the config endpoint returns to instances and devices.
 *
 * Every server is reached over the QuestDB Wire Protocol (QWP): a WebSocket on the HTTP port,
 * `/write/v4` for ingest and `/read/v1` for queries, authenticated with HTTP basic or bearer.
 */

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
 * @returns {{qwp: Object}}
 */
function connectionFor (database) {
    const credentials = database.getCredentials()
    // Instances and devices use the same public address
    return {
        qwp: qwpConnection({ ...database.endpoints.external, authType: 'basic', username: credentials.username, password: credentials.password })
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
    connectionFor,
    sharedConnection,
    qwpConnection
}
