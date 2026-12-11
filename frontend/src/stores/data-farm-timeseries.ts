import { defineStore } from 'pinia'
import { ref } from 'vue'

import timeseriesApi, { type TimeseriesDatabase } from '@/api/timeseries'
import { useContextStore } from '@/stores/context.js'
import type { TimeseriesDatabaseSummary } from '@/types'

export const useDataFarmTimeseriesStore = defineStore('data-farm-timeseries', () => {
    const database = ref<TimeseriesDatabase | null>(null)
    const hydrated = ref(false)
    const connectionLoadFailed = ref(false)

    const teamId = () => useContextStore().team?.id as string
    const databaseId = () => database.value!.id

    function upsertDatabase (summary: TimeseriesDatabaseSummary): void {
        const existing = database.value?.id === summary.id ? database.value : null
        const stillReady = summary.state === 'ready' && existing?.state === 'ready'
        database.value = { ...summary, connection: stillReady ? existing.connection : undefined }
        if (summary.state === 'ready' && !stillReady) {
            refreshConnection(summary.id)
        }
    }

    async function refreshConnection (id: string): Promise<void> {
        connectionLoadFailed.value = false
        try {
            const loaded = await timeseriesApi.getDatabase(teamId(), id)
            if (database.value?.id !== id) return
            database.value = loaded
        } catch {
            if (database.value?.id === id) connectionLoadFailed.value = true
        }
    }

    const loadConnection = () => refreshConnection(databaseId())

    async function loadDatabase (): Promise<void> {
        const team = teamId()
        const { databases } = await timeseriesApi.listDatabases(team)
        const found = databases[0] ? await timeseriesApi.getDatabase(team, databases[0].id) : null
        if (teamId() !== team) return
        database.value = found
        hydrated.value = true
    }

    const createDatabase = async (name?: string) => upsertDatabase(await timeseriesApi.createDatabase(teamId(), { name }))

    const renameDatabase = async (name: string) => upsertDatabase(await timeseriesApi.renameDatabase(teamId(), databaseId(), name))

    const rotateCredentials = async () => upsertDatabase(await timeseriesApi.rotateCredentials(teamId(), databaseId()))

    const resumeDatabase = async () => upsertDatabase(await timeseriesApi.resumeDatabase(teamId(), databaseId()))

    async function deleteDatabase (): Promise<void> {
        const id = databaseId()
        await timeseriesApi.deleteDatabase(teamId(), id)
        if (database.value?.id === id) upsertDatabase({ ...database.value, state: 'deleting' })
    }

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
        hydrated.value = false
        connectionLoadFailed.value = false
    }

    return {
        database,
        hydrated,
        connectionLoadFailed,
        loadDatabase,
        loadConnection,
        createDatabase,
        renameDatabase,
        rotateCredentials,
        resumeDatabase,
        deleteDatabase,
        applyRealtimeEvent,
        reset
    }
})
