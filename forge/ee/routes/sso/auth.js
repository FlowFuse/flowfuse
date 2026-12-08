const { Authenticator } = require('@fastify/passport')
const { MultiSamlStrategy } = require('@node-saml/passport-saml')
const fp = require('fastify-plugin')

const { localPath } = require('../../../lib/redirect')
const { generateUsernameFromEmail, generatePassword, completeSSOSignIn, completeUserSignup } = require('../../../lib/userTeam')

/**
 * Work out where to send a user after a successful SSO login.
 * A redirect requested in the RelayState takes priority. Otherwise a newly
 * provisioned user goes to their account settings, and everyone else to '/'.
 * @param {string} [relayState] the RelayState returned by the IdP
 * @param {boolean} isNewUser whether the user was provisioned by this login
 * @param {object} [log] logger used to report a malformed RelayState
 */
function getLoginRedirect (relayState, isNewUser, log) {
    let state = {}
    if (relayState) {
        try {
            state = JSON.parse(relayState)
        } catch (err) {
            // The session is already established at this point, so fall back
            // to the default redirect rather than failing the login
            log?.warn(`SAML Login: ignoring malformed RelayState: ${err.toString()}`)
        }
    }
    if (state?.redirectTo) {
        return localPath(state.redirectTo)
    }
    return isNewUser ? '/account/settings' : '/'
}

module.exports = fp(async function (app, opts) {
    app.addHook('onRequest', async (request, reply) => {
        if (!request.session) {
            // passport expects request.session to exist and to be able to store
            // state. We don't need to use that, but we need to ensure we have
            // the api in place otherwise passport will complain.
            request.session = {
                get: key => { return null },
                set: (key, value) => { return null }
            }
        }
    })

    /**
     * Check whether a SAML provider is allowed to assert the given nameID.
     * A provider can only authenticate users whose email domain matches its
     * domainFilter - unless it is the Automatic SSO Redirect provider and has
     * been configured to allow any domain.
     * @param {string} nameID the nameID returned in the SAML response
     * @param {object} provider the SAMLProvider that verified the response
     */
    function isNameIDAllowedForProvider (nameID, provider) {
        if (provider.options?.allowAnyDomain && app.settings.get('platform:sso:only')) {
            const onlyProvider = app.settings.get('platform:sso:only:provider')
            if (onlyProvider === provider.hashid || onlyProvider === provider.id) {
                return true
            }
        }
        const emailParts = nameID.split('@')
        if (emailParts.length < 2) {
            return false
        }
        const domain = '@' + emailParts.pop().toLowerCase()
        return domain === provider.domainFilter
    }

    const fastifyPassport = new Authenticator()

    // We don't use @fastify/session, but this is needed to let passport think
    // we are using it
    fastifyPassport.registerUserSerializer(async (user, request) => user)

    app.register(require('@fastify/formbody'))
    // app.register(fastifySession, { secret: 'secret with minimum length of 32 characters' })
    app.register(fastifyPassport.initialize())
    app.register(fastifyPassport.secureSession())

    app.setErrorHandler(function (error, request, reply) {
        // TODO: how to surface errors properly
        app.log.error(`SAML Login error: ${error.toString()} ${error.stack}`)
        reply.redirect('/')
    })

    fastifyPassport.use(new MultiSamlStrategy({
        passReqToCallback: true, // makes req available in callback,
        disableRequestedAuthnContext: true, // Helps make things work with Entra
        wantAssertionsSigned: false, // TODO: allow this to be set per provider
        async getSamlOptions (request, done) {
            try {
                if (request.body?.RelayState) {
                    // This is an in-flight request. We previously stored the SAML provider
                    // id in RelayState - which should get returned to us here.
                    // Use that to get back the right SAML options
                    const state = JSON.parse(request.body.RelayState)
                    const opts = await app.sso.getProviderOptions(state.provider)
                    if (opts) {
                        done(null, opts)
                    } else {
                        done(new Error(`Unknown SAML provider: ${state.provider}`))
                    }
                    return
                }
                if (request.query.u) {
                    // This is an initial request to start a SAML flow. The user
                    // email is provided as a query parameter 'u'
                    const providerId = await app.sso.getProviderForEmail(request.query.u)
                    const opts = await app.sso.getProviderOptions(providerId)
                    if (opts) {
                        request.query.RelayState = JSON.stringify({
                            provider: providerId,
                            // Only set if a target was requested - otherwise the callback picks the default
                            redirectTo: request.query.r ? decodeURIComponent(request.query.r) : undefined
                        })
                        done(null, opts)
                        return
                    } else {
                        done(new Error(`No matching SAML provider for email ${request.query.u}`))
                        return
                    }
                } else if (request.query.p) {
                    const providerId = request.query.p
                    const opts = await app.sso.getProviderOptions(providerId)
                    if (opts) {
                        request.query.RelayState = JSON.stringify({
                            provider: providerId,
                            // Only set if a target was requested - otherwise the callback picks the default
                            redirectTo: request.query.r ? decodeURIComponent(request.query.r) : undefined
                        })

                        if (opts.sendIdpHint && request.query.t) {
                            const target = await app.db.models.OAuthSession.getAndRemoveById(request.query.t, false)
                            try {
                                const redirect = new URL(target.redirect_uri)
                                let hostname = redirect.host
                                if (opts.sendIdpHintShort) {
                                    hostname = redirect.host.split('.')[0]
                                }
                                opts.additionalAuthorizeParams = {
                                    kc_idp_hint: hostname
                                }
                            } catch (err) {
                                // ignore error in parsing URL and send no hint
                            }
                        }

                        done(null, opts)
                        return
                    } else {
                        done(new Error(`SAML provider for id ${request.query.p} not found`))
                        return
                    }
                }
                done(new Error('Missing u query parameter'))
            } catch (err) {
                // An error thrown after the awaits would otherwise be an unhandled rejection
                done(err)
            }
        }
    }, async (request, samlUser, done) => {
        let provider
        let providerOpts
        try {
            // The response signature has been verified against the provider
            // identified in RelayState. Make sure that provider is still valid
            // and is allowed to assert the identity it has returned.
            const state = JSON.parse(request.body.RelayState)
            provider = await app.db.models.SAMLProvider.byId(state.provider)
            if (!provider || !provider.active || provider.type !== 'saml') {
                done(new Error(`Unknown SAML provider: ${state.provider}`))
                return
            }
            providerOpts = await app.sso.getProviderOptions(provider.hashid)
        } catch (err) {
            done(err)
            return
        }
        if (samlUser.nameID) {
            if (!isNameIDAllowedForProvider(samlUser.nameID, provider)) {
                const domainError = new Error(`SAML provider ${provider.hashid} cannot authenticate user: ${samlUser.nameID}`)
                domainError.code = 'unknown_sso_user'
                const userInfo = app.auditLog.formatters.userObject({ email: samlUser.nameID })
                const resp = { code: 'unknown_sso_user', error: 'unauthorized' }
                await app.auditLog.User.account.login(userInfo, resp, userInfo)
                done(domainError)
                return
            }
            // Pass the verified provider through to the callback route
            request.ssoProvider = provider
            const user = await app.db.models.User.byEmail(samlUser.nameID)
            if (user) {
                if (providerOpts.groupMapping) {
                    // This SSO provider is configured to manage team membership.
                    try {
                        await app.sso.updateTeamMembership(samlUser, user, providerOpts)
                    } catch (err) {
                        done(err)
                        return
                    }
                }
                try {
                    if (providerOpts.exposeGroups) {
                        // get SAML groups
                        user.SSOGroups = app.sso.getUserGroups(samlUser, user, providerOpts)
                        await user.save()
                    } else {
                        user.SSOGroups = null
                        await user.save()
                    }
                } catch (err) {
                    app.log.error(`SAML SSOGroups error: ${err.toString()} ${err.stack}`)
                }
                done(null, user)
            } else {
                if (providerOpts.provisionNewUsers) {
                    // create new user from content of samlUser if available
                    const userProperties = {
                    //     username: request.body.username,
                    //     name: request.body.name,
                        email: samlUser.nameID,
                        // email_verified: true,
                        password: generatePassword(),
                        admin: false
                        // sso_enabled: true,
                        // Do not set tcs_accepted as the user hasn't accepted the T&Cs yet (if required)
                        // tcs_accepted: new Date()
                    }

                    if (samlUser['http://schemas.microsoft.com/identity/claims/displayname']) {
                        userProperties.name = samlUser['http://schemas.microsoft.com/identity/claims/displayname']
                    } else {
                        userProperties.name = samlUser.nameID.split('@')[0]
                    }

                    userProperties.username = await generateUsernameFromEmail(app, samlUser.nameID)

                    if (providerOpts.exposeGroups) {
                        userProperties.SSOGroups = app.sso.getUserGroups(samlUser, user, providerOpts)
                    }

                    try {
                        // create user
                        const newUser = await app.db.models.User.create(userProperties)

                        // check if we need to add teams from SSO
                        if (providerOpts.groupMapping) {
                            // This SSO provider is configured to manage team membership.
                            try {
                                await app.sso.updateTeamMembership(samlUser, newUser, providerOpts)
                            } catch (err) {
                                done(err)
                                return
                            }
                        } else {
                            // no SSO Group mapping so create team
                            await completeUserSignup(app, newUser)
                        }
                        request.session.newSSOUser = true
                        done(null, newUser)
                    } catch (err) {
                        // console.log(err)
                        done(err)
                    }
                } else {
                    const unknownError = new Error(`Unknown user: ${samlUser.nameID}`)
                    unknownError.code = 'unknown_sso_user'
                    const userInfo = app.auditLog.formatters.userObject({ email: samlUser.nameID })
                    const resp = { code: 'unknown_sso_user', error: 'unauthorized' }
                    await app.auditLog.User.account.login(userInfo, resp, userInfo)
                    done(unknownError)
                }
            }
        } else {
            const missingNameIDError = new Error('SAML response missing nameID')
            missingNameIDError.code = 'unknown_sso_user'
            done(missingNameIDError)
        }
    }))

    app.get('/ee/sso/login', {
        config: { allowAnonymous: true },
        preValidation: fastifyPassport.authenticate('saml', { session: false })
    }, async (request, reply, err, user, info, status) => {
        // Should never get here as passport will trigger the saml flow
        // and either result in the error handler, or a POST to /sso/login/callback below
        reply.redirect('/')
    })

    app.post('/ee/sso/login/callback', {
        config: { allowAnonymous: true },
        preValidation: fastifyPassport.authenticate('saml', { session: false })
    }, async (request, reply, err, user, info, status) => {
        if (request.user) {
            // Use the session settings of the provider that verified the response
            let provider = request.ssoProvider
            if (app.settings.get('platform:sso:only')) {
                // The Automatic SSO Redirect provider may have federated the login
                // to another provider - but its session settings apply to all logins
                provider = (await app.db.models.SAMLProvider.byId(app.settings.get('platform:sso:only:provider'))) || provider
            }
            const options = provider.options
            const result = await completeSSOSignIn(app, request.user, options.sessionExpiry, options.sessionIdle)
            if (result.cookie) {
                // Valid session
                reply.setCookie('sid', result.cookie.value, result.cookie.options)
                const isNewUser = !!request.session.newSSOUser
                delete request.session.newSSOUser
                reply.redirect(getLoginRedirect(request.body?.RelayState, isNewUser, app.log))
                return
            } else {
                // Invalid session - user is suspended or similar
                reply.redirect('/')
                return
            }
        }
        throw new Error('Invalid SAML response')
    })
}, { name: 'app.ee.routes.sso.auth' })

module.exports.getLoginRedirect = getLoginRedirect
