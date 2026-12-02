const crypto = require('crypto')

const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

function randomString (length, alphabet) {
    // Rejection sampling keeps every character equally likely
    const limit = 256 - (256 % alphabet.length)
    let result = ''
    while (result.length < length) {
        for (const byte of crypto.randomBytes(length * 2)) {
            if (byte < limit && result.length < length) {
                result += alphabet[byte % alphabet.length]
            }
        }
    }
    return result
}

/**
 * Name of a team's managed server, used for Kubernetes and Docker resource names and the
 * external hostname. It is the team's hashid, which never changes (the team slug can).
 * Hashids are mixed case and DNS and Kubernetes names are not, so it is lowercased.
 * @param {Object} team
 */
function serverId (team) {
    return team.hashid.toLowerCase()
}

/**
 * Credentials for a new managed server, used as its HTTP basic login
 * @param {string} id the server id, see serverId
 */
function generateManagedCredentials (id) {
    return {
        username: `t_${id}`,
        password: randomString(24, ALPHABET)
    }
}

/**
 * Ensures the platform secret used to encrypt credentials exists
 * @param {import('../../../forge').ForgeApplication} app
 */
async function ensureSecret (app) {
    if (!app.settings.get('timeseriesSecret')) {
        await app.settings.set('timeseriesSecret', crypto.randomBytes(32).toString('hex'))
    }
}

module.exports = {
    serverId,
    generateManagedCredentials,
    ensureSecret,
    randomString
}
