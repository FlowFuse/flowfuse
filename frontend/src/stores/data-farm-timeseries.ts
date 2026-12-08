import { defineStore } from 'pinia'
import { ref } from 'vue'

import timeseriesApi, { type TimeseriesDatabase, type TimeseriesPlatform } from '@/api/timeseries'
import { useContextStore } from '@/stores/context.js'
import type { TimeseriesDatabaseSummary } from '@/types'

export const useDataFarmTimeseriesStore = defineStore('data-farm-timeseries', () => {
    const database = ref<TimeseriesDatabase | null>(null)
    const platform = ref<TimeseriesPlatform | null>(null)
    const hydrated = ref(false)

    const teamId = () => useContextStore().team?.id as string
    const databaseId = () => database.value!.id

    function upsertDatabase (summary: TimeseriesDatabaseSummary): void {
        const existing = database.value?.id === summary.id ? database.value : null
        const stillReady = summary.state === 'ready' && existing?.state === 'ready'
        database.value = { ...summary, connection: stillReady ? existing.connection : undefined }
        if (summary.state === 'ready' && !stillReady) {
            refreshConnection(summary.id).catch(() => {})
        }
    }

    async function refreshConnection (id: string): Promise<void> {
        database.value = await timeseriesApi.getDatabase(teamId(), id)
    }

    async function loadDatabase (): Promise<void> {
        const { databases, platform: loadedPlatform } = await timeseriesApi.listDatabases(teamId())
        const found = databases[0] ? await timeseriesApi.getDatabase(teamId(), databases[0].id) : null
        platform.value = loadedPlatform
        database.value = found
        hydrated.value = true
    }

    const createDatabase = async (name?: string) => upsertDatabase(await timeseriesApi.createDatabase(teamId(), { name }))

    const renameDatabase = async (name: string) => upsertDatabase(await timeseriesApi.renameDatabase(teamId(), databaseId(), name))

    const rotateCredentials = async () => upsertDatabase(await timeseriesApi.rotateCredentials(teamId(), databaseId()))

    const resumeDatabase = async () => upsertDatabase(await timeseriesApi.resumeDatabase(teamId(), databaseId()))

    const deleteDatabase = () => timeseriesApi.deleteDatabase(teamId(), databaseId())

    function applyRealtimeEvent (event: { id?: string, action?: string, data?: TimeseriesDatabaseSummary }): void {
        if (!event?.id || !event.action) return
        if (event.action === 'deleted') {
            if (database.value?.id === event.id) database.value = null
            return
        }
        if (event.data) upsertDatabase(event.data)
    }

    function reset () {
        database.value = null
        platform.value = null
        hydrated.value = false
    }

    return {
        database,
        platform,
        hydrated,
        loadDatabase,
        createDatabase,
        renameDatabase,
        rotateCredentials,
        resumeDatabase,
        deleteDatabase,
        applyRealtimeEvent,
        reset
    }
})
