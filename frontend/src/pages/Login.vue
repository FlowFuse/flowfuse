<template>
    <ff-layout-box class="ff-login">
        <div v-if="!appLoader" data-form="login">
            <!-- each step of the form, and the loader between them, fades into the next one.
                 A transition needs one keyed element per state, hence the wrapping divs -->
            <transition name="ff-area-swap" mode="out-in" @after-enter="focusCurrentStep">
                <ff-loader v-if="loggingIn" key="loader" :message="passwordRequired || mfaRequired ? 'Logging in' : 'Checking your account'" />
                <div v-else-if="!mfaRequired" :key="passwordRequired ? 'password' : 'username'">
                    <label>Username / E-Mail</label>
                    <ff-text-input
                        ref="login-username"
                        v-model="input.username"
                        autocomplete="username"
                        label="username"
                        :error="errors.username"
                        data-el="login-username"
                        @enter="login"
                    />
                    <span class="ff-error-inline" data-el="errors-username">{{ errors.username }}</span>
                    <div v-if="passwordRequired">
                        <label>Password</label>
                        <ff-text-input
                            ref="login-password"
                            v-model="input.password"
                            label="password"
                            :error="errors.password"
                            type="password"
                            data-el="login-password"
                            @enter="login"
                        />
                        <span class="ff-error-inline" data-el="errors-password">{{ errors.password }}</span>
                    </div>
                    <label class="ff-error-inline" data-el="errors-general">{{ errors.general }}</label>
                    <div class="ff-actions">
                        <ff-button data-action="login" :disabled="loggingIn || tooManyRequests" @click="login()">
                            <span>Login</span>
                            <ff-loader v-if="loggingIn || tooManyRequests" size="inline" class="ml-3" />
                        </ff-button>
                        <ff-button v-if="settings['user:signup']" kind="tertiary" to="/account/create" data-action="sign-up">Sign Up</ff-button>
                        <ff-button v-if="passwordRequired && settings['user:reset-password']" kind="tertiary" :to="{'name': 'forgot-password'}" data-action="forgot-password">Forgot your password?</ff-button>
                        <GoogleLoginButton :disabled="loggingIn" />
                        <template v-if="directSSOEnabled">
                            <hr class="mb-4">
                            <ul>
                                <li v-for="{name, id} in settings['platform:sso:direct:list']" :key="id">
                                    <ff-button kind="secondary" :data-action="`direct-sso-${id}`" @click="directSSO(id)">
                                        <span>SIGN IN WITH {{ name.toUpperCase() }}</span>
                                    </ff-button>
                                </li>
                            </ul>
                        </template>
                    </div>
                </div>
                <div v-else key="token">
                    <label>Enter the 6-digit security code from your authenticator app</label>
                    <ff-text-input ref="login-mfa-token" v-model="input.token" maxlength="6" label="token" @enter="submitMFAToken" />
                    <div class="ff-actions">
                        <ff-button data-action="submit-token" :disabled="loggingIn || tokenInvalid" @click="submitMFAToken()">
                            <span>Continue</span>
                            <ff-loader v-if="loggingIn" size="inline" class="ml-3" />
                        </ff-button>
                    </div>
                </div>
            </transition>
        </div>
        <div v-else>
            <div class="flex justify-center">
                <div class="w-1/2"><Logo /></div>
            </div>
        </div>
    </ff-layout-box>
</template>

<script>
import { mapState } from 'pinia'

import GoogleLoginButton from '../components/GoogleLoginButton.vue'
import Logo from '../components/Logo.vue'

import FFLayoutBox from '../layouts/Box.vue'

import { useAccountAuthStore } from '@/stores/account-auth.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

// how long the loader stays between the username and the password step, in ms
const STEP_LOADER_MINIMUM = 2000

export default {
    name: 'LoginPage',
    components: {
        GoogleLoginButton,
        Logo,
        'ff-layout-box': FFLayoutBox
    },
    data () {
        return {
            loggingIn: false,
            // when the form was last submitted, for the minimum loader time between steps
            submittedAt: 0,
            mfaRequired: false,
            passwordRequired: false,
            tooManyRequests: false,
            input: {
                username: '',
                password: '',
                token: ''
            },
            errors: {
                general: null,
                username: null,
                password: null
            }
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['settings']),
        ...mapState(useUxLoadingStore, ['appLoader']),
        ...mapState(useAccountAuthStore, ['loginError', 'redirectUrlAfterLogin']),
        tokenInvalid () {
            return this.mfaRequired && !/^\d{6}$/.test(this.input.token)
        },
        directSSOEnabled () {
            return !!this.settings['platform:sso:direct:list'] &&
                Array.isArray(this.settings['platform:sso:direct:list']) &&
                this.settings['platform:sso:direct:list'].length >= 1
        }
    },
    watch: {
        async loginError (newError, oldError) {
            this.errors.general = ''
            this.errors.username = ''
            this.errors.password = ''
            this.input.password = ''
            if (newError.code === 'password_required') {
                // POC: the username check comes back almost instantly, so the loader between the
                // username and password steps is held for STEP_LOADER_MINIMUM or it would only flash
                const remaining = STEP_LOADER_MINIMUM - (Date.now() - this.submittedAt)
                if (remaining > 0) {
                    await new Promise(resolve => setTimeout(resolve, remaining))
                }
                this.loggingIn = false
                this.passwordRequired = true
                await this.$nextTick()
                this.focusPassword()
            } else if (newError.code === 'sso_required') {
                this.passwordRequired = false
                this.input.password = ''
                if (newError.redirect) {
                    let redirectPath = newError.redirect
                    if (this.redirectUrlAfterLogin !== '/') {
                        redirectPath += '&r=' + encodeURIComponent(this.redirectUrlAfterLogin)
                    }
                    window.location = redirectPath
                } else {
                    this.loggingIn = false
                    await this.$nextTick()
                    this.focusUsername()
                    this.errors.username = newError.error
                }
            } else if (newError.code === 'mfa_required') {
                this.input.token = ''
                this.mfaRequired = true
                this.loggingIn = false
                await this.$nextTick()
                this.focusToken()
            } else if (newError.code === 'unauthorized') {
                this.loggingIn = false
                this.mfaRequired = false
                await this.$nextTick()
                this.focusUsername()
                this.errors.general = 'Login failed'
            } else if (newError.statusCode === 429) {
                this.loggingIn = false
                await this.$nextTick()
                this.focusUsername()
                this.errors.general = 'Too many login attempts. Try again later.'
                this.tooManyRequests = true
                setTimeout(() => {
                    this.tooManyRequests = false
                }, 10000)
            } else {
                this.loggingIn = false
                await this.$nextTick()
                this.focusUsername()
                this.errors.general = newError?.error
            }
        }
    },
    async mounted () {
        await this.$nextTick()
        this.focusUsername()
        if (this.settings['platform:sso:only'] &&
            this.settings['platform:sso:only:provider'] &&
            !/^\/admin\//.test(this.redirectUrlAfterLogin)) {
            await this.directSSO(this.settings['platform:sso:only:provider'])
        }
    },
    methods: {
        login () {
            let valid = true
            this.errors.username = ''
            this.errors.password = ''
            if (this.input.username === '') {
                valid = false
                this.errors.username = 'Required field'
            }
            if (this.passwordRequired && this.input.password === '') {
                valid = false
                this.errors.password = 'Required field'
            }
            if (this.input.password.length > 1024) {
                valid = false
                this.errors.password = 'Too long'
            }
            if (valid) {
                this.loggingIn = true
                this.submittedAt = Date.now()
                useAccountAuthStore().loginWithCredentials({
                    username: this.input.username,
                    password: this.input.password
                })
            }
        },
        submitMFAToken () {
            this.loggingIn = true
            useAccountAuthStore().loginWithCredentials({
                token: this.input.token
            })
        },
        // The step only exists once the loader has faded out, which is after the watcher that asked
        // for focus has run, so the transition focuses the field of the step it just brought in
        focusCurrentStep () {
            if (this.loggingIn) return
            if (this.mfaRequired) {
                this.focusToken()
            } else if (this.passwordRequired) {
                this.focusPassword()
            } else {
                this.focusUsername()
            }
        },
        focusUsername () {
            this.$refs['login-username']?.focus()
        },
        focusPassword () {
            this.$refs['login-password']?.focus()
        },
        focusToken () {
            this.$refs['login-mfa-token']?.focus()
        },
        async directSSO (id) {
            const matched = this.redirectUrlAfterLogin?.match(/^\/account\/request\/([a-zA-Z0-9\-_]+)(\/editor)?$/)
            window.location = `/ee/sso/login?p=${id}${this.$route.query.r ? `&r=${this.$route.query.r}` : ''}${matched?.[1] ? `&t=${matched[1]}` : ''}`
        }
    }
}
</script>

<style lang="scss">
@use "../stylesheets/pages/login.scss" as *;
</style>
