import { defineStore } from 'pinia'
import { ref } from 'vue'

import timeseriesApi, { type TimeseriesDatabase, type TimeseriesPlatform } from '@/api/timeseries'
import { useContextStore } from '@/stores/context.js'
import { createPollTimer } from '@/utils/timers'

const POLL_INTERVAL = 5000
const SETTLING_STATES = ['provisioning', 'deleting']

export const useDataFarmTimeseriesStore = defineStore('data-farm-timeseries', () => {
    const database = ref<TimeseriesDatabase | null>(null)
    const platform = ref<TimeseriesPlatform | null>(null)
    const hydrated = ref(false)

    const teamId = () => useContextStore().team?.id as string
    const databaseId = () => database.value!.id

    // Bumped by every load, applied change and reset, so an older load's answer is dropped
    let loadToken = 0
    // Bumped on reset, so a change that answers after the page was left is not applied
    let generation = 0

    const poll = createPollTimer(() => { loadDatabase().catch(() => {}) }, POLL_INTERVAL, false)

    function setDatabase (value: TimeseriesDatabase | null) {
        database.value = value
        if (value && SETTLING_STATES.includes(value.state)) {
            poll.start()
        } else {
            poll.stop()
        }
    }

    async function loadDatabase (): Promise<void> {
        const current = ++loadToken
        try {
            const { databases, platform: loadedPlatform } = await timeseriesApi.listDatabases(teamId())
            const loaded = databases[0] ? await timeseriesApi.getDatabase(teamId(), databases[0].id) : null
            if (current !== loadToken) return
            platform.value = loadedPlatform
            hydrated.value = true
            setDatabase(loaded)
        } catch (err) {
            if (current === loadToken) throw err
        }
    }

    async function change<T> (request: () => Promise<T>, toDatabase: (result: T) => TimeseriesDatabase): Promise<void> {
        const current = generation
        const result = await request()
        if (current !== generation) return
        loadToken++
        setDatabase(toDatabase(result))
    }

    const createDatabase = (name?: string) => change(
        () => timeseriesApi.createDatabase(teamId(), name ? { name } : {}),
        created => created
    )

    const renameDatabase = (name: string) => change(
        () => timeseriesApi.renameDatabase(teamId(), databaseId(), name),
        renamed => ({ ...database.value!, ...renamed })
    )

    const rotateCredentials = () => change(
        () => timeseriesApi.rotateCredentials(teamId(), databaseId()),
        rotating => rotating
    )

    const resumeDatabase = () => change(
        () => timeseriesApi.resumeDatabase(teamId(), databaseId()),
        resuming => resuming
    )

    const deleteDatabase = () => change(
        () => timeseriesApi.deleteDatabase(teamId(), databaseId()),
        () => ({ ...database.value!, connection: undefined, state: 'deleting' })
    )

    function reset () {
        loadToken++
        generation++
        poll.stop()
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
        reset
    }
})
