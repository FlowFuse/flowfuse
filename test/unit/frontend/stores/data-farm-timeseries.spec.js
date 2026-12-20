import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

const context = vi.hoisted(() => ({ team: { id: 'team-1' } }))

vi.mock('@/stores/context.js', () => ({
    useContextStore: () => context
}))

const summary = (state, extra = {}) => ({ id: 'db-1', name: 'Factory data', state, stateDetail: null, ...extra })
const CONNECTION = { qwp: { protocol: 'wss', host: 'abc.ts.example.com', port: 443, username: 't_abc', password: 'secret' } }
const NEW_CONNECTION = { qwp: { ...CONNECTION.qwp, password: 'rotated' } }

function serve (state) {
    const databases = state ? [summary(state)] : []
    timeseriesApi.listDatabases.mockResolvedValueOnce({ databases })
    if (state) timeseriesApi.getDatabase.mockResolvedValueOnce(summary(state, state === 'ready' ? { connection: CONNECTION } : {}))
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

async function loaded (state) {
    serve(state)
    const store = useDataFarmTimeseriesStore()
    await store.loadDatabase()
    return store
}

const event = (action, data) => ({ id: 'db-1', action, data })

describe('data-farm-timeseries store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        context.team = { id: 'team-1' }
    })

    it('starts empty', () => {
        const store = useDataFarmTimeseriesStore()
        expect(store.database).toBeNull()
        expect(store.hydrated).toBe(false)
    })

    it('loads the team database with its connection details', async () => {
        const store = await loaded('ready')
        expect(timeseriesApi.listDatabases).toHaveBeenCalledWith('team-1')
        expect(timeseriesApi.getDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.connection).toEqual(CONNECTION)
        expect(store.hydrated).toBe(true)
    })

    it('drops a load that finishes after a team switch', async () => {
        let resolveRequest
        timeseriesApi.listDatabases.mockReturnValueOnce(new Promise(resolve => { resolveRequest = resolve }))
        timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready', { connection: CONNECTION }))
        const store = useDataFarmTimeseriesStore()
        const loading = store.loadDatabase()
        store.reset()
        context.team = { id: 'team-2' }
        resolveRequest({ databases: [summary('ready')] })
        await loading
        expect(store.database).toBeNull()
        expect(store.hydrated).toBe(false)
    })

    it('loads no database when the team has none', async () => {
        const store = await loaded(null)
        expect(timeseriesApi.getDatabase).not.toHaveBeenCalled()
        expect(store.database).toBeNull()
        expect(store.hydrated).toBe(true)
    })

    describe('live updates', () => {
        it('adds a database created elsewhere', async () => {
            const store = await loaded(null)
            store.applyRealtimeEvent(event('created', summary('provisioning')))
            expect(store.database).toMatchObject({ id: 'db-1', state: 'provisioning' })
        })

        it('fetches the connection details once the database becomes ready', async () => {
            const store = await loaded('provisioning')
            timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready', { connection: CONNECTION }))
            store.applyRealtimeEvent(event('updated', summary('ready')))
            expect(store.database.state).toBe('ready')
            await flush()
            expect(store.database.connection).toEqual(CONNECTION)
        })

        it('drops connection details that arrive after the database was deleted', async () => {
            const store = await loaded('provisioning')
            let resolveRequest
            timeseriesApi.getDatabase.mockReturnValueOnce(new Promise(resolve => { resolveRequest = resolve }))
            store.applyRealtimeEvent(event('updated', summary('ready')))
            store.applyRealtimeEvent({ id: 'db-1', action: 'deleted' })
            resolveRequest(summary('ready', { connection: CONNECTION }))
            await flush()
            expect(store.database).toBeNull()
        })

        it('drops connection details that arrive after a team switch', async () => {
            const store = await loaded('provisioning')
            let resolveRequest
            timeseriesApi.getDatabase.mockReturnValueOnce(new Promise(resolve => { resolveRequest = resolve }))
            store.applyRealtimeEvent(event('updated', summary('ready')))
            store.reset()
            resolveRequest(summary('ready', { connection: CONNECTION }))
            await flush()
            expect(store.database).toBeNull()
        })

        it('marks the connection details as failed when fetching them fails', async () => {
            const store = await loaded('provisioning')
            timeseriesApi.getDatabase.mockRejectedValueOnce(new Error('offline'))
            store.applyRealtimeEvent(event('updated', summary('ready')))
            await flush()
            expect(store.connectionLoadFailed).toBe(true)
            expect(store.database.connection).toBeUndefined()
        })

        it('loads the connection details again on retry', async () => {
            const store = await loaded('provisioning')
            timeseriesApi.getDatabase.mockRejectedValueOnce(new Error('offline'))
            store.applyRealtimeEvent(event('updated', summary('ready')))
            await flush()
            timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready', { connection: CONNECTION }))
            await store.loadConnection()
            expect(timeseriesApi.getDatabase).toHaveBeenLastCalledWith('team-1', 'db-1')
            expect(store.connectionLoadFailed).toBe(false)
            expect(store.database.connection).toEqual(CONNECTION)
        })

        it('keeps the connection details on an update that stays ready', async () => {
            const store = await loaded('ready')
            store.applyRealtimeEvent(event('updated', summary('ready', { name: 'Line 2' })))
            expect(store.database.name).toBe('Line 2')
            expect(store.database.connection).toEqual(CONNECTION)
            expect(timeseriesApi.getDatabase).toHaveBeenCalledTimes(1)
        })

        it('drops the connection details when the database leaves ready', async () => {
            const store = await loaded('ready')
            store.applyRealtimeEvent(event('updated', summary('suspended')))
            expect(store.database.connection).toBeUndefined()
        })

        it('removes the database when it is deleted', async () => {
            const store = await loaded('ready')
            store.applyRealtimeEvent({ id: 'db-1', action: 'deleted' })
            expect(store.database).toBeNull()
        })

        it('ignores a delete for another database', async () => {
            const store = await loaded('ready')
            store.applyRealtimeEvent({ id: 'db-2', action: 'deleted' })
            expect(store.database).not.toBeNull()
        })
    })

    it('creates a database', async () => {
        timeseriesApi.createDatabase.mockResolvedValue(summary('provisioning'))
        const store = await loaded(null)
        await store.createDatabase('Factory data')
        expect(timeseriesApi.createDatabase).toHaveBeenCalledWith('team-1', { name: 'Factory data' })
        expect(store.database.state).toBe('provisioning')
    })

    it('renames the database and keeps its connection details', async () => {
        const store = await loaded('ready')
        timeseriesApi.renameDatabase.mockResolvedValue(summary('ready', { name: 'Line 2' }))
        await store.renameDatabase('Line 2')
        expect(timeseriesApi.renameDatabase).toHaveBeenCalledWith('team-1', 'db-1', 'Line 2')
        expect(store.database.name).toBe('Line 2')
        expect(store.database.connection).toEqual(CONNECTION)
    })

    it('drops the old connection details when credentials are rotated, and fetches the new ones when ready', async () => {
        const store = await loaded('ready')
        timeseriesApi.rotateCredentials.mockResolvedValue(summary('provisioning'))
        await store.rotateCredentials()
        expect(timeseriesApi.rotateCredentials).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.connection).toBeUndefined()
        timeseriesApi.getDatabase.mockResolvedValueOnce(summary('ready', { connection: NEW_CONNECTION }))
        store.applyRealtimeEvent(event('updated', summary('ready')))
        await flush()
        expect(store.database.connection).toEqual(NEW_CONNECTION)
    })

    it('resumes a suspended database', async () => {
        const store = await loaded('suspended')
        timeseriesApi.resumeDatabase.mockResolvedValue(summary('provisioning'))
        await store.resumeDatabase()
        expect(timeseriesApi.resumeDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database.state).toBe('provisioning')
    })

    it('marks the database as deleting once the delete is accepted', async () => {
        const store = await loaded('ready')
        timeseriesApi.deleteDatabase.mockResolvedValue()
        await store.deleteDatabase()
        expect(timeseriesApi.deleteDatabase).toHaveBeenCalledWith('team-1', 'db-1')
        expect(store.database).toMatchObject({ id: 'db-1', state: 'deleting' })
        expect(store.database.connection).toBeUndefined()
    })

    it('does not bring back a database whose deleted event arrived first', async () => {
        const store = await loaded('ready')
        timeseriesApi.deleteDatabase.mockImplementation(async () => {
            store.applyRealtimeEvent({ id: 'db-1', action: 'deleted' })
        })
        await store.deleteDatabase()
        expect(store.database).toBeNull()
    })

    it('clears a failed connection fetch on reset', async () => {
        const store = await loaded('provisioning')
        timeseriesApi.getDatabase.mockRejectedValueOnce(new Error('offline'))
        store.applyRealtimeEvent(event('updated', summary('ready')))
        await flush()
        store.reset()
        expect(store.connectionLoadFailed).toBe(false)
    })

    it('clears the database when a load finds none', async () => {
        const store = await loaded('ready')
        serve(null)
        await store.loadDatabase()
        expect(store.database).toBeNull()
    })
})
