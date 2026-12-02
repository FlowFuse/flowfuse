import SchemaCompare from './Schema/Compare.vue'
import SchemaEditor from './Schema/Editor.vue'
import SchemaPublished from './Schema/Published.vue'
import SchemaSettings from './Schema/Settings.vue'
import SchemaValidate from './Schema/Validate.vue'
import SchemaVersion from './Schema/Version.vue'
import SchemaVersions from './Schema/Versions.vue'
import TeamSchema from './Schema/index.vue'
import TeamSchemas from './index.vue'

export default [
    {
        path: 'schemas',
        children: [
            {
                name: 'team-schemas',
                path: '',
                component: TeamSchemas,
                meta: {
                    title: 'Team - Schemas'
                }
            },
            {
                name: 'team-schema',
                path: ':schemaId',
                component: TeamSchema,
                redirect: { name: 'team-schema-published' },
                meta: {
                    title: 'Team - Schema'
                },
                children: [
                    {
                        name: 'team-schema-published',
                        path: 'published',
                        component: SchemaPublished
                    },
                    {
                        name: 'team-schema-draft',
                        path: 'draft',
                        component: SchemaEditor
                    },
                    {
                        name: 'team-schema-settings',
                        path: 'settings',
                        component: SchemaSettings
                    },
                    {
                        name: 'team-schema-validate',
                        path: 'validate',
                        component: SchemaValidate
                    },
                    {
                        name: 'team-schema-compare',
                        path: 'compare',
                        component: SchemaCompare
                    },
                    {
                        // one version is a page under the list, which keeps the Versions tab lit while it is open
                        path: 'versions',
                        children: [
                            {
                                name: 'team-schema-versions',
                                path: '',
                                component: SchemaVersions
                            },
                            {
                                // Compare used to live under Versions, so a link kept from then opens it
                                path: 'compare',
                                redirect: to => ({ name: 'team-schema-compare', params: to.params, query: to.query })
                            },
                            {
                                name: 'team-schema-version',
                                path: ':version',
                                component: SchemaVersion
                            }
                        ]
                    }
                ]
            }
        ]
    }
]
