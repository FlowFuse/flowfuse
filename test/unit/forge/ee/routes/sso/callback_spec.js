const fs = require('fs')
const path = require('path')

const should = require('should')
const { SignedXml } = require('xml-crypto')

const setup = require('../../setup')

const FF_UTIL = require('flowforge-test-utils')
const { Roles } = FF_UTIL.require('forge/lib/roles')

const HOUR = 60 * 60 * 1000

const IDP = {
    a: {
        key: fs.readFileSync(path.join(__dirname, 'fixtures', 'idp-a.key'), 'utf8'),
        cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'idp-a.crt'), 'utf8')
    },
    b: {
        key: fs.readFileSync(path.join(__dirname, 'fixtures', 'idp-b.key'), 'utf8'),
        cert: fs.readFileSync(path.join(__dirname, 'fixtures', 'idp-b.crt'), 'utf8')
    }
}

function escapeXml (value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Build a SAML Response signed with the given IdP key
 * @param {object} opts
 * @param {string} opts.key the private key to sign the response with
 * @param {string} opts.audience the audience the assertion is for (the SP entityID)
 * @param {string} opts.nameID the nameID to assert
 * @param {string[]} [opts.groups] group assertions to include as 'ff-roles'
 */
function buildSignedResponse ({ key, audience, nameID, groups }) {
    const now = new Date()
    const notBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString()
    const notOnOrAfter = new Date(now.getTime() + 5 * 60 * 1000).toISOString()
    const id = '_' + Math.random().toString(36).slice(2)
    let attributes = ''
    if (groups) {
        attributes = '<saml:AttributeStatement><saml:Attribute Name="ff-roles">' +
            groups.map(g => `<saml:AttributeValue>${escapeXml(g)}</saml:AttributeValue>`).join('') +
            '</saml:Attribute></saml:AttributeStatement>'
    }
    const xml = '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ' +
        `ID="${id}" Version="2.0" IssueInstant="${now.toISOString()}">` +
        '<saml:Issuer>https://idp.test</saml:Issuer>' +
        '<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>' +
        `<saml:Assertion ID="${id}a" Version="2.0" IssueInstant="${now.toISOString()}">` +
        '<saml:Issuer>https://idp.test</saml:Issuer>' +
        `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${escapeXml(nameID)}</saml:NameID></saml:Subject>` +
        `<saml:Conditions NotBefore="${notBefore}" NotOnOrAfter="${notOnOrAfter}">` +
        `<saml:AudienceRestriction><saml:Audience>${escapeXml(audience)}</saml:Audience></saml:AudienceRestriction>` +
        '</saml:Conditions>' +
        attributes +
        '</saml:Assertion>' +
        '</samlp:Response>'
    const sig = new SignedXml({
        privateKey: key,
        canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
        signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'
    })
    sig.addReference({
        xpath: "/*[local-name(.)='Response']",
        digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
        transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#']
    })
    sig.computeSignature(xml, {
        location: { reference: "/*[local-name(.)='Response']/*[local-name(.)='Issuer']", action: 'after' }
    })
    return Buffer.from(sig.getSignedXml()).toString('base64')
}

describe('SSO login callback', function () {
    let app
    let providerA
    let providerB
    let team

    /**
     * POST a signed SAML response to the login callback
     * @param {object} opts
     * @param {string} opts.signWith the IdP ('a' or 'b') whose key signs the response
     * @param {object} opts.relayProvider the provider named in RelayState
     * @param {string} opts.nameID the nameID to assert
     * @param {string[]} [opts.groups] group assertions to include
     */
    async function postResponse ({ signWith, relayProvider, nameID, groups }) {
        const SAMLResponse = buildSignedResponse({
            key: IDP[signWith].key,
            audience: relayProvider.entityID,
            nameID,
            groups
        })
        const response = await app.inject({
            method: 'POST',
            url: '/ee/sso/login/callback',
            payload: {
                RelayState: JSON.stringify({ provider: relayProvider.hashid }),
                SAMLResponse
            }
        })
        response.statusCode.should.equal(302)
        const cookie = response.cookies.find(c => c.name === 'sid')
        // The session cookie is signed
        response.sid = cookie ? app.unsignCookie(cookie.value).value : undefined
        return response
    }

    async function updateProvider (provider, changes) {
        const { options, ...rest } = changes
        Object.assign(provider, rest)
        if (options) {
            provider.options = { ...provider.options, ...options }
        }
        await provider.save()
    }

    async function getSession (sid) {
        return app.db.models.Session.findOne({ where: { sid }, include: app.db.models.User })
    }

    function shouldExpireIn (session, hours) {
        const expected = Date.now() + hours * HOUR
        session.expiresAt.getTime().should.be.approximately(expected, 60 * 1000)
    }

    before(async function () {
        app = await setup({ billing: undefined })
        const baseOptions = { entryPoint: 'https://idp.test/entry' }
        providerA = await app.db.models.SAMLProvider.create({
            name: 'a.com',
            domainFilter: '@a.com',
            active: true,
            options: { ...baseOptions, cert: IDP.a.cert, sessionExpiry: 2 }
        })
        providerB = await app.db.models.SAMLProvider.create({
            name: 'b.com',
            domainFilter: '@b.com',
            active: true,
            options: { ...baseOptions, cert: IDP.b.cert, sessionExpiry: 5 }
        })
        const amy = await app.db.models.User.create({ username: 'amy', name: 'Amy', email: 'amy@a.com', email_verified: true, password: 'aaPassword' })
        const bob = await app.db.models.User.create({ username: 'bob', name: 'Bob', email: 'bob@b.com', email_verified: true, password: 'bbPassword' })
        await app.db.models.User.create({ username: 'boss', name: 'Boss', email: 'boss@b.com', email_verified: true, password: 'bbPassword', admin: true, mfa_enabled: true })
        await app.db.models.User.create({ username: 'dave', name: 'Dave', email: 'dave@b.com', email_verified: true, password: 'ddPassword' })
        team = await app.db.models.Team.byName('ATeam')
        await team.addUser(amy, { through: { role: Roles.Owner } })
        await team.addUser(bob, { through: { role: Roles.Owner } })
    })

    after(async function () {
        await app.close()
    })

    afterEach(async function () {
        await app.settings.set('platform:sso:only', false)
        await app.settings.set('platform:sso:only:provider', null)
        await updateProvider(providerA, {
            active: true,
            options: { groupMapping: false, provisionNewUsers: false, allowAnyDomain: false }
        })
        await updateProvider(providerB, { active: true })
    })

    it('logs in a user on the provider\'s own domain, using its session settings', async function () {
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'amy@a.com' })
        response.headers.location.should.equal('/')
        should.exist(response.sid)
        const session = await getSession(response.sid)
        session.User.email.should.equal('amy@a.com')
        shouldExpireIn(session, 2)
    })

    it('rejects a user on another provider\'s domain', async function () {
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'bob@b.com' })
        response.headers.location.should.equal('/')
        should.not.exist(response.sid)
    })

    it('does not change team membership for a user on another provider\'s domain', async function () {
        await updateProvider(providerA, {
            options: { groupMapping: true, groupAssertionName: 'ff-roles', groupAllTeams: true }
        })
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'bob@b.com', groups: [`ff-${team.slug}-member`] })
        should.not.exist(response.sid)
        const bob = await app.db.models.User.byEmail('bob@b.com')
        const membership = await app.db.models.TeamMember.findOne({ where: { UserId: bob.id, TeamId: team.id } })
        membership.role.should.equal(Roles.Owner)
    })

    it('does not provision a new user on another provider\'s domain', async function () {
        await updateProvider(providerA, { options: { provisionNewUsers: true } })
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'carol@b.com' })
        should.not.exist(response.sid)
        should.not.exist(await app.db.models.User.byEmail('carol@b.com'))
    })

    it('does not log in an MFA-enabled admin on another provider\'s domain', async function () {
        const boss = await app.db.models.User.byEmail('boss@b.com')
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'boss@b.com' })
        should.not.exist(response.sid)
        const sessions = await app.db.models.Session.count({ where: { UserId: boss.id } })
        sessions.should.equal(0)
    })

    it('rejects a response from a deactivated provider without changing team membership', async function () {
        await updateProvider(providerA, {
            active: false,
            options: { groupMapping: true, groupAssertionName: 'ff-roles', groupAllTeams: true }
        })
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'amy@a.com', groups: [`ff-${team.slug}-member`] })
        should.not.exist(response.sid)
        const amy = await app.db.models.User.byEmail('amy@a.com')
        const membership = await app.db.models.TeamMember.findOne({ where: { UserId: amy.id, TeamId: team.id } })
        membership.role.should.equal(Roles.Owner)
    })

    it('rejects a nameID that matches a username rather than an email', async function () {
        const response = await postResponse({ signWith: 'b', relayProvider: providerB, nameID: 'dave' })
        should.not.exist(response.sid)
    })

    it('matches the provider domain case-insensitively', async function () {
        const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'Amy@A.COM' })
        should.exist(response.sid)
        const session = await getSession(response.sid)
        session.User.email.should.equal('amy@a.com')
    })

    it('rejects a response not signed by the provider named in RelayState', async function () {
        const response = await postResponse({ signWith: 'b', relayProvider: providerA, nameID: 'amy@a.com' })
        should.not.exist(response.sid)
    })

    describe('allowAnyDomain', function () {
        it('allows the Automatic SSO Redirect provider to log in a user from any domain', async function () {
            await updateProvider(providerA, { options: { allowAnyDomain: true } })
            await app.settings.set('platform:sso:only', true)
            await app.settings.set('platform:sso:only:provider', providerA.hashid)
            const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'bob@b.com' })
            should.exist(response.sid)
            const session = await getSession(response.sid)
            session.User.email.should.equal('bob@b.com')
            shouldExpireIn(session, 2)
        })

        it('has no effect when Automatic SSO Redirect is disabled', async function () {
            await updateProvider(providerA, { options: { allowAnyDomain: true } })
            const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'bob@b.com' })
            should.not.exist(response.sid)
        })

        it('has no effect when the provider is not the Automatic SSO Redirect provider', async function () {
            await updateProvider(providerA, { options: { allowAnyDomain: true } })
            await app.settings.set('platform:sso:only', true)
            await app.settings.set('platform:sso:only:provider', providerB.hashid)
            const response = await postResponse({ signWith: 'a', relayProvider: providerA, nameID: 'bob@b.com' })
            should.not.exist(response.sid)
        })

        it('uses the Automatic SSO Redirect provider\'s session settings for a federated login', async function () {
            await app.settings.set('platform:sso:only', true)
            await app.settings.set('platform:sso:only:provider', providerA.hashid)
            const response = await postResponse({ signWith: 'b', relayProvider: providerB, nameID: 'bob@b.com' })
            should.exist(response.sid)
            const session = await getSession(response.sid)
            session.User.email.should.equal('bob@b.com')
            shouldExpireIn(session, 2)
        })
    })
})
