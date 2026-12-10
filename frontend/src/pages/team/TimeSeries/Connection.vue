<template>
    <p v-if="!canEdit" data-el="timeseries-connection-hidden">Only team owners can see the connection details.</p>
    <p v-else-if="database?.state !== 'ready'" data-el="timeseries-connection-unavailable">The connection details are available once the database is ready.</p>
    <div v-else-if="connectionLoadFailed" class="ff-page-banner justify-between! gap-4" data-el="timeseries-connection-failed">
        <p>The connection details could not be loaded.</p>
        <ff-button kind="secondary" size="small" data-action="retry-load-connection" @click="timeseriesStore.loadConnection()">Try again</ff-button>
    </div>
    <ff-loading v-else-if="!qwp" message="Loading connection details..." />
    <div v-else id="timeseries-connection" class="space-y-6" data-el="timeseries-connection-details">
        <div class="flex gap-5">
            <section class="flex-1">
                <div class="title">
                    <LinkIcon class="ff-icon ff-icon-sm" />
                    <h3>Connection</h3>
                </div>
                <dl class="details">
                    <div class="item">
                        <dt>Protocol:</dt>
                        <dd><TextCopier :text="qwp.protocol" class="ff-text-copier" /></dd>
                    </div>
                    <div class="item">
                        <dt>Host:</dt>
                        <dd><TextCopier :text="qwp.host" class="ff-text-copier" /></dd>
                    </div>
                    <div class="item">
                        <dt>Port:</dt>
                        <dd><TextCopier :text="String(qwp.port)" class="ff-text-copier" /></dd>
                    </div>
                    <div v-if="qwp.tlsVerify !== undefined" class="item">
                        <dt>TLS verification:</dt>
                        <dd><TextCopier :text="String(qwp.tlsVerify)" class="ff-text-copier" /></dd>
                    </div>
                </dl>
            </section>
            <section class="flex-1">
                <div class="title">
                    <LockClosedIcon class="ff-icon ff-icon-sm" />
                    <h3>Credentials</h3>
                </div>
                <dl class="details">
                    <div class="item">
                        <dt>Username:</dt>
                        <dd><TextCopier :text="qwp.username" class="ff-text-copier" /></dd>
                    </div>
                    <div class="item">
                        <dt>Password:</dt>
                        <dd><PasswordField :password="qwp.password" :editable="false" can-be-copied can-be-revealed /></dd>
                    </div>
                </dl>
            </section>
        </div>
        <ff-button kind="secondary" data-action="rotate-credentials" :disabled="rotating" @click="rotate">Rotate credentials</ff-button>
    </div>
</template>

<script setup lang="ts">
import { LinkIcon, LockClosedIcon } from '@heroicons/vue/24/outline'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'

import TextCopier from '@/components/TextCopier.vue'
import usePermissions from '@/composables/Permissions.js'
import Alerts from '@/services/alerts.js'
import Dialog from '@/services/dialog.js'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'
import PasswordField from '@/ui-components/components/PasswordField.vue'

defineOptions({ name: 'TimeSeriesConnection' })

const timeseriesStore = useDataFarmTimeseriesStore()
const { database, connectionLoadFailed } = storeToRefs(timeseriesStore)
const { hasPermission } = usePermissions()

const canEdit = computed(() => hasPermission('team:timeseries:edit'))
const qwp = computed(() => database.value?.connection?.qwp)
const rotating = ref(false)

async function rotate () {
    const result = await Dialog.showAsync({
        header: 'Rotate credentials',
        text: 'The server restarts briefly with a new password. Your instances and devices reconnect on their own; any other clients need the new password.',
        confirmLabel: 'Rotate',
        kind: 'danger'
    })
    if (result !== 'confirm') return
    rotating.value = true
    try {
        await timeseriesStore.rotateCredentials()
    } catch (err) {
        Alerts.emit(err.response?.data?.error || 'Failed to rotate the credentials.', 'warning')
    } finally {
        rotating.value = false
    }
}
</script>

<style scoped lang="scss">
#timeseries-connection {
    .title {
        display: flex;
        gap: 5px;
        align-items: center;
        margin-bottom: 10px;

        h3 {
            margin: 0;
            padding: 0;
        }
    }

    .details {
        padding: 10px;
        background: var(--ff-color-bg-app);
        border: 1px solid var(--ff-color-border);
        border-radius: 5px;

        .item {
            display: flex;
            margin-bottom: 10px;

            dt {
                font-weight: 500;
                max-width: 30%;
                flex: 1;
            }

            dd {
                flex: 1;
            }
        }
    }
}
</style>
