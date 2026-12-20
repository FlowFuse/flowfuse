import Connection from './Connection.vue'
import Overview from './Overview.vue'
import Settings from './Settings.vue'
import TeamTimeSeries from './index.vue'

export default [
    {
        name: 'team-timeseries',
        path: 'timeseries',
        component: TeamTimeSeries,
        redirect: { name: 'team-timeseries-overview' },
        meta: {
            title: 'Team - Time-Series'
        },
        children: [
            {
                name: 'team-timeseries-overview',
                path: 'overview',
                component: Overview
            },
            {
                name: 'team-timeseries-connection',
                path: 'connection',
                component: Connection
            },
            {
                name: 'team-timeseries-settings',
                path: 'settings',
                component: Settings
            }
        ]
    }
]
