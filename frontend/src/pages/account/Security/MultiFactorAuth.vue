<template>
    <!-- saving concerns the whole form, so it is shown by the area under the tabs (hand-to) -->
    <ff-loading-area hand-to="tab" :loading="loading" message="Updating Two-factor Authentication">
        <template v-if="loading" />
        <form v-else class="space-y-6">
            <FormHeading>Two-factor Authentication</FormHeading>
            <div class="flex flex-col space-y-4 max-w-2xl lg:flex-row lg:items-center lg:space-y-0">
                <div class="grow">
                    <div class="max-w-sm">
                        Two-factor authentication helps to secure your account by requiring a second
                        layer of identification.
                    </div>
                    <div v-if="user.sso_enabled" class="max-w-sm mt-2">
                        Note: when signing in via your SSO provider, you will not be challenged for your two-factor authentication code
                    </div>
                </div>
                <div class="min-w-fit shrink-0">
                    <ff-button v-if="!user.mfa_enabled" data-action="enable-mfa" kind="primary" @click="setupMFA()">Enable two-factor authentication</ff-button>
                    <ff-button v-else data-action="disable-mfa" kind="danger" @click="disableMFA()">Disable two-factor authentication</ff-button>
                </div>
            </div>
        </form>
    </ff-loading-area>
    <MFASetupDialog ref="mfaSetupDialog" @user-updated="userUpdated" />
</template>

<script>
import { mapState } from 'pinia'

import userApi from '../../../api/user.js'
import FormHeading from '../../../components/FormHeading.vue'

import Dialog from '../../../services/dialog.js'

import MFASetupDialog from './dialogs/MFASetupDialog.vue'

import { useAccountAuthStore } from '@/stores/account-auth.js'

export default {
    name: 'AccountSecurityChangePassword',
    components: {
        FormHeading,
        MFASetupDialog
    },
    data () {
        return {
            loading: false
        }
    },
    computed: {
        ...mapState(useAccountAuthStore, ['user'])
    },
    methods: {
        // runs after two-factor was switched on or off: the form is busy until the user is read again
        async userUpdated () {
            this.loading = true
            try {
                const user = await userApi.getUser()
                useAccountAuthStore().setUser(user)
            } finally {
                this.loading = false
            }
        },
        setupMFA () {
            this.$refs.mfaSetupDialog.show()
        },
        disableMFA () {
            Dialog.show({
                header: 'Disable Two-Factor Authentication',
                kind: 'danger',
                text: 'Are you sure you want to disable two-factor authentication?',
                confirmLabel: 'Disable'
            }, async () => {
                await userApi.disableMFA()
                return this.userUpdated()
            })
        }
    }
}
</script>
