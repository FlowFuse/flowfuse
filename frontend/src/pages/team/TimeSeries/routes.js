import ChooseDatabase from './components/ChooseDatabase.vue'
import CreateDatabase from './components/CreateDatabase.vue'
import TeamTimeSeries from './index.vue'

export default [
    {
        name: 'team-timeseries',
        path: 'timeseries',
        component: TeamTimeSeries,
        meta: {
            title: 'Team - Time-Series'
        },
        children: [
            {
                name: 'team-timeseries-add',
                path: 'add',
                component: ChooseDatabase,
                meta: {
                    title: 'Team - Add Time-Series'
                }
            },
            {
                name: 'team-timeseries-create',
                path: 'create',
                component: CreateDatabase,
                meta: {
                    title: 'Team - Create Time-Series'
                }
            }
        ]
    }
]
