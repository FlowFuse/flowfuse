import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import timeseriesApi from '@/api/timeseries'
import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'

vi.mock('@/api/timeseries', () => ({
    default: {
        listDatabases: vi.fn(),
        getDatabase: vi.fn(),
        createDatabase: vi.fn(),
        renameDatabase: vi.fn(),
        rotateCredentials: vi.fn(),
        resumeDatabase: vi.fn(),
        deleteDatabase: vi.fn()
    }
}))

vi.mock('@/stores/context.js', () => ({
    useContextStore: () => ({ team: { id: 'team-1' } })
}))

const PLATFORM = { managed: true, shared: false }
const summary = (state, extra = {}) => ({ id: 'db-1', name: 'Factory data', state, stateDetail: null, ...extra })
const CONNECTION = { qwp: { protocol: 'wss', host: 'abc.ts.example.com', port: 443, username: 't_abc', password: 'secret' } }

function serve (...states) {
    for (const state of states) {
        const databases = state ? [summary(state)] : []
        timeseriesApi.listDatabases.mockResolvedValueOnce({ databases, platform: PLATFORM })
        if (state) timeseriesApi.getDatabase.mockResolvedValueOnce(summary(state, state === 'ready' ? { connection: CONNECTION } : {}))
    }
}

describe('data-farm-timeseries store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        vi.useFakeTimers()
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('starts empty', () => {
        const store = useDataFarmTimeseriesStore()
        expect(store.database).toBeNull()
        expect(store.platform).toBeNull()
        expect(store.hydrated).toBe(false)
    })

    it('loads the team database with its connection details and what the platform supports', async () => {
        serve('ready')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        expect(timeseriesApi.listDatabases).toHaveBeenCalledWith('team-1')
        expect(timeseriesApi.getDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.connection).toEqual(CONNECTION)
        expect(store.platform).toEqual(PLATFORM)
        expect(store.hydrated).toBe(true)
    })

    it('loads no database when the team has none', async () => {
        serve(null)
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        expect(timeseriesApi.getDatabase).not.toHaveBeenCalled()
        expect(store.database).toBeNull()
        expect(store.hydrated).toBe(true)
    })

    it('polls while the database is provisioning and stops once it is ready', async () => {
        serve('provisioning', 'provisioning', 'ready')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        await vi.advanceTimersByTimeAsync(5000)
        expect(store.database.state).toBe('provisioning')
        await vi.advanceTimersByTimeAsync(5000)
        expect(store.database.state).toBe('ready')
        await vi.advanceTimersByTimeAsync(20000)
        expect(timeseriesApi.listDatabases).toHaveBeenCalledTimes(3)
    })

    it('does not poll a database that is ready, suspended or in error', async () => {
        serve('ready')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        for (const state of ['suspended', 'error']) {
            serve(state)
            await store.loadDatabase()
        }
        await vi.advanceTimersByTimeAsync(20000)
        expect(timeseriesApi.listDatabases).toHaveBeenCalledTimes(3)
    })

    it('keeps polling after a failed poll', async () => {
        serve('provisioning')
        timeseriesApi.listDatabases.mockRejectedValueOnce(new Error('offline'))
        serve('ready')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        await vi.advanceTimersByTimeAsync(10000)
        expect(store.database.state).toBe('ready')
    })

    it('creates a database and polls until it is ready', async () => {
        timeseriesApi.createDatabase.mockResolvedValue(summary('provisioning'))
        serve('ready')
        const store = useDataFarmTimeseriesStore()
        await store.createDatabase('Factory data')
        expect(timeseriesApi.createDatabase).toHaveBeenCalledWith('team-1', { name: 'Factory data' })
        expect(store.database.state).toBe('provisioning')
        await vi.advanceTimersByTimeAsync(5000)
        expect(store.database.state).toBe('ready')
    })

    it('creates a database without a name when none is given', async () => {
        timeseriesApi.createDatabase.mockResolvedValue(summary('provisioning'))
        const store = useDataFarmTimeseriesStore()
        await store.createDatabase()
        expect(timeseriesApi.createDatabase).toHaveBeenCalledWith('team-1', {})
    })

    it('renames the database and keeps its connection details', async () => {
        serve('ready')
        timeseriesApi.renameDatabase.mockResolvedValue(summary('ready', { name: 'Line 2' }))
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        await store.renameDatabase('Line 2')
        expect(timeseriesApi.renameDatabase).toHaveBeenCalledWith('team-1', 'db-1', 'Line 2')
        expect(store.database.name).toBe('Line 2')
        expect(store.database.connection).toEqual(CONNECTION)
    })

    it('drops the old connection details when credentials are rotated, and polls for the new ones', async () => {
        serve('ready')
        timeseriesApi.rotateCredentials.mockResolvedValue(summary('provisioning'))
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        serve('ready')
        await store.rotateCredentials()
        expect(timeseriesApi.rotateCredentials).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.connection).toBeUndefined()
        await vi.advanceTimersByTimeAsync(5000)
        expect(store.database.connection).toEqual(CONNECTION)
    })

    it('resumes a suspended database and polls until it is ready', async () => {
        serve('suspended')
        timeseriesApi.resumeDatabase.mockResolvedValue(summary('provisioning'))
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        serve('ready')
        await store.resumeDatabase()
        expect(timeseriesApi.resumeDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        await vi.advanceTimersByTimeAsync(5000)
        expect(store.database.state).toBe('ready')
    })

    it('deletes the database and polls until it is gone', async () => {
        serve('ready')
        timeseriesApi.deleteDatabase.mockResolvedValue()
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        serve('deleting', null)
        await store.deleteDatabase()
        expect(timeseriesApi.deleteDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.state).toBe('deleting')
        expect(store.database.connection).toBeUndefined()
        await vi.advanceTimersByTimeAsync(10000)
        expect(store.database).toBeNull()
        await vi.advanceTimersByTimeAsync(20000)
        expect(timeseriesApi.listDatabases).toHaveBeenCalledTimes(3)
    })

    it('stops polling and drops an answer still loading when reset', async () => {
        serve('provisioning')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        let answer
        timeseriesApi.listDatabases.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
        await vi.advanceTimersByTimeAsync(5000)
        store.reset()
        answer({ databases: [summary('ready')], platform: PLATFORM })
        await vi.advanceTimersByTimeAsync(20000)
        expect(store.database).toBeNull()
        expect(store.hydrated).toBe(false)
        expect(timeseriesApi.listDatabases).toHaveBeenCalledTimes(2)
    })

    it('keeps the newest answer when loads overlap', async () => {
        let first
        timeseriesApi.listDatabases.mockReturnValueOnce(new Promise(resolve => { first = resolve }))
        serve('ready')
        const store = useDataFarmTimeseriesStore()
        const stale = store.loadDatabase()
        await store.loadDatabase()
        timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready', { name: 'Old' }))
        first({ databases: [summary('ready')], platform: PLATFORM })
        await stale
        expect(store.database.name).toBe('Factory data')
    })

    it('keeps a rename made while a poll was loading the old name', async () => {
        serve('provisioning')
        const store = useDataFarmTimeseriesStore()
        await store.loadDatabase()
        let pollAnswer
        timeseriesApi.listDatabases.mockReturnValueOnce(new Promise(resolve => { pollAnswer = resolve }))
        timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready'))
        await vi.advanceTimersByTimeAsync(5000)
        timeseriesApi.renameDatabase.mockResolvedValue(summary('ready', { name: 'Line 2' }))
        await store.renameDatabase('Line 2')
        pollAnswer({ databases: [summary('ready')], platform: PLATFORM })
        await vi.advanceTimersByTimeAsync(0)
        expect(store.database.name).toBe('Line 2')
    })

    it('does not reject a load that failed after it was reset', async () => {
        let fail
        timeseriesApi.listDatabases.mockReturnValueOnce(new Promise((resolve, reject) => { fail = reject }))
        const store = useDataFarmTimeseriesStore()
        const loading = store.loadDatabase()
        store.reset()
        fail(new Error('offline'))
        await expect(loading).resolves.toBeUndefined()
    })

    it('does not apply a change that answers after it was reset', async () => {
        let answer
        timeseriesApi.createDatabase.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
        const store = useDataFarmTimeseriesStore()
        const creating = store.createDatabase()
        store.reset()
        answer(summary('provisioning'))
        await creating
        expect(store.database).toBeNull()
        await vi.advanceTimersByTimeAsync(20000)
        expect(timeseriesApi.listDatabases).not.toHaveBeenCalled()
    })
})
