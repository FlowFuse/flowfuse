<template>
    <VersionView v-if="version" :version="version" data-el="schema-version">
        <BackToVersions />
        <template #tools>
            <ff-button kind="secondary" data-action="validate-version" :to="{ name: 'team-schema-validate', query: { against: version.version } }">Validate</ff-button>
        </template>
    </VersionView>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BackToVersions from './components/BackToVersions.vue'
import VersionView from './components/VersionView.vue'

import Alerts from '@/services/alerts.js'
import { useDataFarmSchemasStore } from '@/stores/data-farm-schemas'
import type { DataSchemaVersion } from '@/types'

// the schema page hands every tab the editor's state, which this one has no use for
defineOptions({ name: 'SchemaVersion', inheritAttrs: false })

const route = useRoute()
const router = useRouter()
const schemasStore = useDataFarmSchemasStore()

const version = ref<DataSchemaVersion | null>(null)

// Waits for the schema page to have its schema, as a version is asked for by the schema it belongs to
watch([() => route.params.version, () => schemasStore.activeSchema?.id], async ([wanted, schemaId]) => {
    version.value = null
    if (!wanted || !schemaId) return
    try {
        const loaded = await schemasStore.fetchVersion(wanted as string)
        if (route.params.version === wanted && schemasStore.activeSchema?.id === schemaId) version.value = loaded
    } catch (err) {
        if (route.params.version !== wanted) return
        Alerts.emit(err.response?.data?.error || 'Failed to load the version.', 'warning')
        router.replace({ name: 'team-schema-versions' })
    }
}, { immediate: true })
</script>
