import { defineSubscriberSingleton } from './subscriber.factory'
import { SubscriberRoute, TeamSubscriber } from './team-subscriber.contract'

import { useDataFarmTimeseriesStore } from '@/stores/data-farm-timeseries'
import type { TimeseriesDatabaseSummary } from '@/types'
import type { CreateSubscriberOptions, TeamSubscriberI } from '@/types/subscribers/subscriber.types'

const TIMESERIES_LIFECYCLE_TOPIC_REGEX = /^ff\/v1\/[^/]+\/ts\/[^/]+\/(?:created|updated|deleted)$/

class TimeseriesSubscriber extends TeamSubscriber implements TeamSubscriberI {
    constructor ({ app, router, transport, subscribers }: CreateSubscriberOptions) {
        super({
            name: 'timeseries',
            app,
            router,
            transport,
            subscribers
        })
    }

    protected _topics (teamId: string): string[] {
        return [
            `ff/v1/${teamId}/ts/+/created`,
            `ff/v1/${teamId}/ts/+/updated`,
            `ff/v1/${teamId}/ts/+/deleted`
        ]
    }

    protected _routes (): SubscriberRoute[] {
        return [
            { pattern: TIMESERIES_LIFECYCLE_TOPIC_REGEX, handle: (payload) => this._onLifecycle(payload) }
        ]
    }

    protected _onLifecycle (payload: { id?: string, action?: string, data?: TimeseriesDatabaseSummary }): void {
        if (!payload?.id || !payload.action) return
        try {
            useDataFarmTimeseriesStore().applyRealtimeEvent(payload)
        } catch {}
    }
}

const { create: createTimeseriesSubscriber, destroy: destroyTimeseriesSubscriber } = defineSubscriberSingleton(TimeseriesSubscriber)

export { createTimeseriesSubscriber, destroyTimeseriesSubscriber }

export default createTimeseriesSubscriber
