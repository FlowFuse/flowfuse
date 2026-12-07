import client from './client'

import type { TimeseriesDatabaseConnection, TimeseriesDatabaseSummary } from '@/types'

export interface TimeseriesPlatform { managed: boolean, shared: boolean }

export type TimeseriesDatabase = TimeseriesDatabaseSummary & Pick<TimeseriesDatabaseConnection, 'connection'>

const baseUrl = (teamId: string) => `/api/v1/teams/${teamId}/timeseries`
const databaseUrl = (teamId: string, databaseId: string) => `${baseUrl(teamId)}/${databaseId}`

const listDatabases = async (teamId: string): Promise<{ databases: TimeseriesDatabaseSummary[], platform: TimeseriesPlatform }> => {
    return client.get(baseUrl(teamId)).then(res => res.data)
}

const getDatabase = async (teamId: string, databaseId: string): Promise<TimeseriesDatabase> => {
    return client.get(databaseUrl(teamId, databaseId)).then(res => res.data)
}

const createDatabase = async (teamId: string, payload: { name?: string } = {}): Promise<TimeseriesDatabaseSummary> => {
    return client.post(baseUrl(teamId), payload).then(res => res.data.database)
}

const renameDatabase = async (teamId: string, databaseId: string, name: string): Promise<TimeseriesDatabaseSummary> => {
    return client.put(databaseUrl(teamId, databaseId), { name }).then(res => res.data)
}

const rotateCredentials = async (teamId: string, databaseId: string): Promise<TimeseriesDatabaseSummary> => {
    return client.post(`${databaseUrl(teamId, databaseId)}/rotate-credentials`).then(res => res.data)
}

const resumeDatabase = async (teamId: string, databaseId: string): Promise<TimeseriesDatabaseSummary> => {
    return client.post(`${databaseUrl(teamId, databaseId)}/resume`).then(res => res.data)
}

const deleteDatabase = async (teamId: string, databaseId: string): Promise<void> => {
    await client.delete(databaseUrl(teamId, databaseId))
}

export default {
    listDatabases,
    getDatabase,
    createDatabase,
    renameDatabase,
    rotateCredentials,
    resumeDatabase,
    deleteDatabase
}
