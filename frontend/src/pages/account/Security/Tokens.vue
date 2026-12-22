<template>
    <SectionTopMenu hero="Access Tokens" help-header="Access Tokens" info="A list of access tokens that can be used to interact with the platform API." />
    <ff-loading-area :loading="firstLoad" :reloading="reloading" message="Loading Access Tokens">
        <ff-data-table
            data-el="tokens-table"
            :rows="tokens" :columns="columns" :show-search="true" search-placeholder="Search Tokens..."
            :show-load-more="false"
        >
            <template #actions>
                <ff-button data-action="new-token" @click="newToken()">
                    <template #icon-left>
                        <PlusIcon />
                    </template>
                    Add Token
                </ff-button>
            </template>
            <template #context-menu="{row}">
                <!-- Auto-renewing (MCP OAuth) tokens are managed by revoke and re-consent only:
                     the edit dialog writes expiresAt but not the grant's real lifetime -->
                <ff-kebab-item v-if="!row.autoRenews" data-action="edit-token" label="Edit" @click="editToken(row)" />
                <ff-kebab-item data-action="delete-token" label="Delete" @click="deleteToken(row)" />
            </template>
            <template v-if="tokens.length === 0" #table>
                <div class="ff-no-data ff-no-data-large">
                    You don't have any tokens yet
                </div>
            </template>
        </ff-data-table>
    </ff-loading-area>
    <TokenDialog ref="tokenDialog" @token-created="newTokenDone" @token-updated="fetchData" />
    <TokenCreated ref="tokenCreated" />
</template>

<script>
import { PlusIcon } from '@heroicons/vue/24/outline'
import { markRaw } from 'vue'

import userApi from '../../../api/user.js'

import SectionTopMenu from '../../../components/SectionTopMenu.vue'
import ExpiryCell from '../components/ExpiryCell.vue'

import TokenCreated from './dialogs/TokenCreated.vue'
import TokenDialog from './dialogs/TokenDialog.vue'

import { pluralize } from '@/composables/strings/String.js'
import firstLoadMixin from '@/mixins/FirstLoad.js'
import { useAccountAuthStore } from '@/stores/account-auth.js'

const GROUPS = [
    { key: 'platform', label: 'Platform' },
    { key: 'flow_building', label: 'Flow Building' }
]

function levelOf (categories) {
    if (categories?.destructive) {
        return 'read + write + destructive'
    }
    if (categories?.write) {
        return 'read + write'
    }
    return categories?.read ? 'read only' : 'none'
}

export default {
    name: 'PersonalAccessTokens',
    components: {
        PlusIcon,
        SectionTopMenu,
        TokenDialog,
        TokenCreated
    },
    mixins: [firstLoadMixin],
    data () {
        return {
            loading: false,
            tokens: []
        }
    },
    computed: {
        isAdmin () {
            return useAccountAuthStore().isAdminUser
        },
        columns () {
            return [
                { label: 'Name', key: 'name', sortable: true },
                {
                    label: 'Teams',
                    key: 'teams',
                    sortable: false,
                    component: {
                        is: markRaw({
                            name: 'TeamsCell',
                            props: ['teams'],
                            template: '<span :title="tooltip" style="cursor:help">{{ label }}</span>',
                            computed: {
                                label () {
                                    if (!this.teams || this.teams.length === 0) {
                                        return 'All Teams'
                                    }
                                    return 'Team Scoped'
                                },
                                tooltip () {
                                    if (!this.teams || this.teams.length === 0) {
                                        return 'This token has access to all teams in your account'
                                    }
                                    return `This Token is scoped to the following ${pluralize('team', this.teams.length)}: \n${this.teams.map(t => t.name).join('\n')}`
                                }
                            }
                        })
                    }
                },
                {
                    label: 'Read Only',
                    key: 'readOnly',
                    sortable: false,
                    component: {
                        is: markRaw({
                            name: 'ReadOnlyCell',
                            props: ['readOnly', 'toolPermissions'],
                            template: `
                                <span v-if="toolPermissions" class="ff-badge ff-badge--info" v-ff-tooltip="tooltip" style="cursor:help">{{ summary }}</span>
                                <span v-else-if="readOnly" class="ff-badge ff-badge--info">Read Only</span>
                                <span v-else></span>
                            `,
                            computed: {
                                permissionSets () {
                                    return [this.toolPermissions.default, ...Object.values(this.toolPermissions.teams || {})]
                                },
                                summary () {
                                    const levels = new Set(this.permissionSets.flatMap(set => GROUPS.map(({ key }) => levelOf(set[key]))))
                                    if (levels.size === 1 && levels.has('read only')) {
                                        return 'Read only'
                                    }
                                    if (levels.size === 1 && levels.has('read + write')) {
                                        return 'Read + write'
                                    }
                                    return 'Custom'
                                },
                                tooltip () {
                                    const defaults = GROUPS.map(({ key, label }) => `${label}: ${levelOf(this.toolPermissions.default[key])}`).join(', ')
                                    const overrides = Object.keys(this.toolPermissions.teams || {}).length
                                    if (overrides === 0) {
                                        return defaults
                                    }
                                    return `${defaults}. ${overrides} ${pluralize('team', overrides)} with custom permissions`
                                }
                            }
                        })
                    }
                },
                {
                    label: 'Admin Access',
                    key: 'adminOptIn',
                    sortable: false,
                    hidden: !this.isAdmin,
                    component: {
                        is: markRaw({
                            name: 'AdminOptInCell',
                            props: ['adminOptIn'],
                            template: '<span v-if="adminOptIn" class="text-green-500">&#x2714;</span><span v-else class="text-red-500">&#x2718;</span>'
                        })
                    }
                },
                {
                    label: 'Expires',
                    key: 'expiresAt',
                    component: {
                        is: markRaw(ExpiryCell)
                    }
                }
            ].filter(col => !col.hidden)
        }
    },
    mounted () {
        this.fetchData()
    },
    methods: {
        fetchData: async function () {
            this.loading = true
            const tokenResponse = await userApi.getPersonalAccessTokens()
            this.tokens = tokenResponse.tokens
            this.loading = false
        },
        newToken () {
            this.$refs.tokenDialog.showCreate()
        },
        newTokenDone (token) {
            this.$refs.tokenCreated.showToken(token)
            this.fetchData()
        },
        editToken (row) {
            this.$refs.tokenDialog.showEdit(row)
        },
        deleteToken: async function (row) {
            await userApi.deletePersonalAccessToken(row.id)
            this.fetchData()
        }
    }
}
</script>
