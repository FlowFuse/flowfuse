<template>
    <div id="ff-app" class="flex flex-col" :class="{'hidden-left-drawer': hiddenLeftDrawer}">
        <template v-if="offline">
            <main class="ff-offline grow flex flex-col">
                <div class="w-full max-w-(--breakpoint-2xl) mx-auto my-2 sm:my-8 grow flex flex-col">
                    <Offline />
                </div>
            </main>
        </template>
        <!-- nothing of the app is drawn while it loads, the loader below covers the window -->
        <template v-else-if="appLoader" />
        <!-- Platform Entry Point -->
        <template v-else-if="isLoggedIn">
            <template v-if="pageLayout === 'platform'">
                <ff-layout-platform>
                    <LicenseBanner />
                    <router-view />
                </ff-layout-platform>
            </template>
            <template v-else-if="pageLayout === 'modal'">
                <ff-layout-box :class="{ 'ff--center-box': $route.meta?.centerBox }">
                    <router-view />
                </ff-layout-box>
            </template>
            <template v-else-if="pageLayout === 'docs'">
                <ff-layout-docs>
                    <router-view />
                </ff-layout-docs>
            </template>
            <template v-else-if="pageLayout === 'immersive'">
                <ff-layout-immersive>
                    <router-view />
                </ff-layout-immersive>
            </template>
            <template v-else-if="pageLayout === 'plain'">
                <ff-layout-plain>
                    <!-- The build routes share one page, keyed so moving between them starts a new chat -->
                    <router-view :key="$route.name" />
                </ff-layout-plain>
            </template>
            <EducationModal />
        </template>
        <!-- Password Reset Required -->
        <template v-else-if="user && user.password_expired">
            <PasswordExpired />
        </template>
        <!-- Email Verification Required (Show "Resend")-->
        <template v-else-if="user && user.email_verified === false && !isEmailVerificationPage">
            <UnverifiedEmail />
        </template>
        <!-- T+Cs Acceptance Required -->
        <template v-else-if="user && termsAndConditionsRequired">
            <TermsAndConditions />
        </template>
        <template v-else-if="!loginRequired">
            <router-view />
        </template>
        <!-- Authentication Screen -->
        <template v-else>
            <Login />
        </template>
        <CookieConsent />
        <!-- Covers the window while the app loads. It is an overlay and not a branch of the v-if chain
             above on purpose: once the app is ready it renders underneath, so it is fully there when
             the loader fades away, with no second wait -->
        <transition name="ff-area-swap">
            <div v-if="!offline && appLoaderVisible" class="ff-app-loader">
                <ff-loader size="large" :message="appLoaderMessage || 'Loading FlowFuse'" />
            </div>
        </transition>
    </div>
</template>

<script>
import { mapActions, mapState } from 'pinia'

import CookieConsent from './components/CookieConsent.vue'
import Offline from './components/Offline.vue'
import LicenseBanner from './components/banners/LicenseBanner.vue'
import EducationModal from './components/dialogs/EducationModal.vue'
import Loader from './components/loader/Loader.vue'
import { createLoaderGate } from './components/loader/gate.js'
import FFLayoutBox from './layouts/Box.vue'
import FFLayoutDocs from './layouts/Docs.vue'
import FFLayoutImmersiveEditor from './layouts/ImmersiveEditor.vue'
import FFLayoutPlain from './layouts/Plain.vue'
import FFLayoutPlatform from './layouts/Platform.vue'

import Login from './pages/Login.vue'
import PasswordExpired from './pages/PasswordExpired.vue'
import TermsAndConditions from './pages/TermsAndConditions.vue'
import UnverifiedEmail from './pages/UnverifiedEmail.vue'

import product from '@/services/product.js'
import { useAccountAuthStore } from '@/stores/account-auth.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'
import { useCookieConsentStore } from '@/stores/cookie-consent'
import { useProductBrokersStore } from '@/stores/product-brokers.js'
import { useUxDrawersStore } from '@/stores/ux-drawers.js'
import { useUxLoadingStore } from '@/stores/ux-loading.js'
import { computePageTitle, isEditorRoute } from '@/utils/page-title'

export default {
    name: 'App',
    components: {
        CookieConsent,
        EducationModal,
        Login,
        PasswordExpired,
        UnverifiedEmail,
        TermsAndConditions,
        LicenseBanner,
        Offline,
        // registered here as well as globally: the root component can render before main.js
        // has added the global components, and the app loader is the first thing it shows
        'ff-loader': Loader,
        'ff-layout-platform': FFLayoutPlatform,
        'ff-layout-box': FFLayoutBox,
        'ff-layout-docs': FFLayoutDocs,
        'ff-layout-immersive': FFLayoutImmersiveEditor,
        'ff-layout-plain': FFLayoutPlain
    },
    computed: {
        ...mapState(useUxDrawersStore, ['hiddenLeftDrawer']),
        ...mapState(useAccountAuthStore, ['user']),
        ...mapState(useUxLoadingStore, ['appLoader', 'appLoaderMessage', 'appLoaderVisible', 'offline', 'pageWaiting']),
        // Once the app loader is up it also waits for the page the app opens on, so the user gets
        // one loader and then a finished app, not an app loader followed by a page loader
        needsAppLoader () {
            return this.appLoader || (this.appLoaderVisible && this.pageWaiting)
        },
        ...mapState(useAccountSettingsStore, ['settings']),
        ...mapState(useContextStore, ['instance', 'device', 'team']),
        pageTitleSignal () {
            return [this.instance?.id, this.instance?.name, this.device?.id, this.device?.name, this.$route.name]
        },
        loginRequired () {
            return this.$route.meta.requiresLogin !== false
        },
        isEmailVerificationPage () {
            // This is the one page a user with email_verified === false is allowed
            // to access (so that they can get verified)
            return this.$route.name === 'VerifyEmail'
        },
        termsAndConditionsRequired () {
            if (!this.user || !this.settings || !this.settings['user:tcs-required']) {
                return false
            }
            const platformTcsDate = this.settings['user:tcs-date']
            const userTcsDate = this.user.tcs_accepted
            if (!userTcsDate && !platformTcsDate) {
                // assume existing installation, don't ask existing user unless platformTcsDate has been updated
                return false
            }
            if (!userTcsDate && platformTcsDate) {
                // platform has T&C date, user has not - needs to (re) accept
                return true
            }
            return platformTcsDate > userTcsDate
        },
        isLoggedIn () {
            return this.user && !this.user.password_expired && !this.termsAndConditionsRequired && this.user.email_verified !== false
        },
        pageLayout () {
            const layout = this.$route.meta?.layout
            return ['platform', 'modal', 'docs', 'immersive', 'plain'].includes(layout) ? layout : 'platform'
        }
    },
    watch: {
        needsAppLoader: {
            immediate: true,
            handler (needsAppLoader) {
                // decides when the loader really shows and how long it stays, see components/loader/gate.js
                this.loaderGate = this.loaderGate || createLoaderGate(visible => useUxLoadingStore().setAppLoaderVisible(visible))
                this.loaderGate(needsAppLoader)
            }
        },
        $route: {
            immediate: true,
            handler (to) {
                this.updateRoute(to)
            }
        },
        pageTitleSignal: {
            immediate: true,
            handler () {
                if (isEditorRoute(this.$route)) return
                const title = computePageTitle(this.$route, { instance: this.instance, device: this.device })
                if (title) document.title = title
            }
        },
        'team.id': {
            immediate: true,
            handler (teamId, oldTeamId) {
                // PostHog evaluates its flags as soon as it initialises, before we know
                // which team the user is in - so anything targeting the team group comes
                // back false. On a hard refresh the team is rehydrated from sessionStorage
                // and account.setTeam early-returns, so nothing ever tells PostHog about
                // it. Registering the group here triggers a re-evaluation. First team of
                // this page load only: real team switches already go through
                // product.setTeam.
                if (!oldTeamId && teamId) {
                    product.setTeam(this.team)
                }
            }
        }
    },
    mounted () {
        useCookieConsentStore().applyDecision()
        useAccountAuthStore().checkState()
        useProductBrokersStore().checkFlags()
        useAccountSettingsStore().loadPosthogFlags()
    },
    methods: {
        ...mapActions(useContextStore, ['updateRoute'])
    }
}
</script>

<style lang="scss">
@use "./stylesheets/common.scss" as *;
</style>
