import { beforeEach, describe, expect, test, vi } from 'vitest'

import client from '../../../../frontend/src/api/client.ts'
import timeseriesApi from '../../../../frontend/src/api/timeseries.ts'

vi.mock('@/api/client', () => ({
    default: {
        get: vi.fn(() => Promise.resolve({ data: {} })),
        post: vi.fn(() => Promise.resolve({ data: { database: { id: 'db-1' } } })),
        put: vi.fn(() => Promise.resolve({ data: {} })),
        delete: vi.fn(() => Promise.resolve({ data: { status: 'okay' } }))
    }
}))

describe('Time-series API', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('lists the team databases', async () => {
        await timeseriesApi.listDatabases('team-1')
        expect(client.get).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries')
    })

    test('gets a database', async () => {
        await timeseriesApi.getDatabase('team-1', 'db-1')
        expect(client.get).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries/db-1')
    })

    test('creates a database and returns it', async () => {
        const database = await timeseriesApi.createDatabase('team-1', { name: 'Factory data' })
        expect(client.post).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries', { name: 'Factory data' })
        expect(database).toEqual({ id: 'db-1' })
    })

    test('renames a database', async () => {
        await timeseriesApi.renameDatabase('team-1', 'db-1', 'Line 2')
        expect(client.put).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries/db-1', { name: 'Line 2' })
    })

    test('rotates credentials', async () => {
        await timeseriesApi.rotateCredentials('team-1', 'db-1')
        expect(client.post).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries/db-1/rotate-credentials')
    })

    test('resumes a database', async () => {
        await timeseriesApi.resumeDatabase('team-1', 'db-1')
        expect(client.post).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries/db-1/resume')
    })

    test('deletes a database', async () => {
        await timeseriesApi.deleteDatabase('team-1', 'db-1')
        expect(client.delete).toHaveBeenCalledWith('/api/v1/teams/team-1/timeseries/db-1')
    })
})
