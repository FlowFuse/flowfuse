<template>
    <div class="w-full max-w-4xl flex flex-col flex-1" data-el="change-project">
        <ff-loading-area :loading="saving" message="Updating Instance">
            <InstanceForm
                :instance="instanceDetails || instance"
                :team="team"
                :billing-enabled="!!features.billing"
                :flow-blueprints-enabled="false"
                @on-submit="changeInstanceDefinition"
            />
        </ff-loading-area>
    </div>
</template>

<script>
import { mapState } from 'pinia'

import InstanceApi from '../../../api/instances.js'
import usePermissions from '../../../composables/Permissions.js'

import Alerts from '../../../services/alerts.js'
import InstanceForm from '../components/InstanceForm.vue'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useContextStore } from '@/stores/context.js'

export default {
    name: 'ChangeInstanceType',
    components: {
        InstanceForm
    },
    inheritAttrs: false,
    props: {
        instance: {
            required: true,
            type: Object
        }
    },
    emits: ['instance-updated'],
    setup () {
        const { hasPermission } = usePermissions()

        return { hasPermission }
    },
    data () {
        return {
            saving: false,
            instanceDetails: null
        }
    },
    computed: {
        ...mapState(useContextStore, ['team', 'isImmersiveEditor']),
        ...mapState(useAccountSettingsStore, ['features'])
    },
    mounted () {
        this.checkAccess()
    },
    methods: {
        checkAccess: function () {
            if (!this.hasPermission('project:edit', { application: this.instance.application })) {
                this.$router.push({ replace: true, path: 'general' })
            }
        },
        changeInstanceDefinition (instanceDetails) {
            if (typeof instanceDetails.projectType !== 'string' || instanceDetails.projectType === '') {
                Alerts.emit('No instance is selected. Try refreshing your browser and try again', 'warning', 3500)
                return
            }
            const changePayload = { ...instanceDetails, team: this.team.id }
            this.saving = true
            InstanceApi.updateInstance(this.instance.id, changePayload).then(() => {
                this.$emit('instance-updated')
                Alerts.emit('Instance successfully updated.', 'confirmation')
                this.$router.push({
                    name: this.isImmersiveEditor ? 'instance-editor-overview' : 'instance',
                    params: { id: this.instance.id }
                })
            }).catch(err => {
                console.warn(err)
                Alerts.emit('Instance update failed.', 'warning')
                this.instanceDetails = { ...instanceDetails, id: this.instance.id }
            }).finally(() => {
                this.saving = false
            })
        }
    }
}
</script>
