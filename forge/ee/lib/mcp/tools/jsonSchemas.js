const { z } = require('zod')

const { appendQuery, basePagination, searchQuery, toolError } = require('../schemas')
const {
    teamIdSchema,
    schemaIdSchema,
    groupIdSchema,
    versionRefSchema,
    documentSchema,
    groupSchema,
    schemaSummarySchema,
    schemaSchema,
    versionSchema,
    changeSchema
} = require('../tool-schemas/jsonSchemas')

const REGISTRY = 'JSON Schema documents in the team schema registry, not FlowFuse Tables database schemas'

function schemasUrl (teamId, path = '') {
    return `/api/v1/teams/${teamId}/schemas${path}`
}

function versionPath (schemaId, version) {
    return version === 'draft' ? `/${schemaId}/draft` : `/${schemaId}/versions/${encodeURIComponent(version)}`
}

function result (statusCode, body) {
    return { statusCode, json: () => body }
}

// The diff route only compares from a published version, so a comparison from the draft
// is made the other way round and turned back
function reverseChange (change) {
    const type = { added: 'deleted', deleted: 'added', changed: 'changed' }[change.type]
    const detail = {}
    if (Object.hasOwn(change.detail, 'to')) {
        detail.from = change.detail.to
    }
    if (Object.hasOwn(change.detail, 'from')) {
        detail.to = change.detail.from
    }
    return { path: change.path, type, detail }
}

async function compareVersions (inject, teamId, schemaId, from, to) {
    if (from === 'draft' && to === 'draft') {
        return result(200, { from, to, changes: [] })
    }
    const reversed = from === 'draft'
    const query = reversed ? { from: to, to: from } : { from, to }
    const response = await inject({ method: 'GET', url: appendQuery(schemasUrl(teamId, `/${schemaId}/diff`), query, ['from', 'to']) })
    if (response.statusCode >= 400 || !reversed) {
        return response
    }
    const diff = response.json()
    return result(response.statusCode, { from: diff.to, to: diff.from, changes: diff.changes.map(reverseChange) })
}

// Leaves out the fields that were not given, so the API keeps their values
function definedFields (values) {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
}

// The schema and its draft, read back after a save
async function savedSchema (inject, teamId, schemaId) {
    const schemaResponse = await inject({ method: 'GET', url: schemasUrl(teamId, `/${schemaId}`) })
    if (schemaResponse.statusCode >= 400) {
        return schemaResponse
    }
    const schema = schemaResponse.json()
    let draft = null
    if (schema.hasDraft) {
        const draftResponse = await inject({ method: 'GET', url: schemasUrl(teamId, `/${schemaId}/draft`) })
        if (draftResponse.statusCode >= 400) {
            return draftResponse
        }
        draft = draftResponse.json()
    }
    return result(200, { schema, draft })
}

async function createSchema (inject, args) {
    if (args.name === undefined) {
        return toolError(400, 'invalid_request', 'name is required to create a schema')
    }
    if (args.from !== undefined) {
        return toolError(400, 'invalid_request', 'from only applies to a schema that already exists')
    }
    const response = await inject({
        method: 'POST',
        url: schemasUrl(args.teamId),
        payload: definedFields({ name: args.name, description: args.description, groupId: args.groupId, schema: args.schema, notes: args.notes })
    })
    if (response.statusCode >= 400) {
        return response
    }
    return savedSchema(inject, args.teamId, response.json().id)
}

async function updateSchema (inject, args) {
    const changesDetails = args.name !== undefined || args.description !== undefined || args.groupId !== undefined
    const changesDraft = args.schema !== undefined || args.notes !== undefined || args.from !== undefined
    if (!changesDetails && !changesDraft) {
        return toolError(400, 'invalid_request', 'Nothing to save: give name, description, groupId, schema, notes or from')
    }
    if (args.from !== undefined && args.schema !== undefined) {
        return toolError(400, 'invalid_request', 'Give either schema or from, not both: from starts the draft from a version, schema replaces its document')
    }
    const schemaUrl = schemasUrl(args.teamId, `/${args.schemaId}`)
    const schemaResponse = await inject({ method: 'GET', url: schemaUrl })
    if (schemaResponse.statusCode >= 400) {
        return schemaResponse
    }
    const hasDraft = schemaResponse.json().hasDraft
    if (args.from !== undefined && hasDraft) {
        return toolError(409, 'draft_exists', 'This schema already has a draft, so from does not apply. Discard the draft first to start a new one from a version')
    }
    // The draft goes first: a refused document then leaves the details as they were
    if (changesDraft) {
        const response = hasDraft
            ? await inject({ method: 'PUT', url: `${schemaUrl}/draft`, payload: definedFields({ schema: args.schema, notes: args.notes }) })
            : await inject({ method: 'POST', url: `${schemaUrl}/draft`, payload: definedFields({ from: args.from, schema: args.schema, notes: args.notes }) })
        if (response.statusCode >= 400) {
            return response
        }
    }
    if (changesDetails) {
        const response = await inject({
            method: 'PUT',
            url: schemaUrl,
            payload: definedFields({ name: args.name, description: args.description, groupId: args.groupId })
        })
        if (response.statusCode >= 400 && changesDraft) {
            const { code, error } = response.json()
            return toolError(response.statusCode, code, `The draft was saved, but the name, description and group were not: ${error}`)
        }
        if (response.statusCode >= 400) {
            return response
        }
    }
    return savedSchema(inject, args.teamId, args.schemaId)
}

// A missing or unexpected argument for the chosen delete target, or null when the arguments fit it
function deleteArgumentError (args) {
    const needs = {
        draft: ['schemaId'],
        version: ['schemaId', 'version'],
        schema: ['schemaId'],
        group: ['groupId']
    }[args.target]
    const missing = needs.find(name => args[name] === undefined)
    if (missing) {
        return toolError(400, 'invalid_request', `${missing} is required when target is ${args.target}`)
    }
    // Refused rather than ignored, as a delete cannot be undone
    const extra = ['schemaId', 'version', 'groupId'].find(name => args[name] !== undefined && !needs.includes(name))
    if (extra) {
        return toolError(400, 'invalid_request', `${extra} does not apply when target is ${args.target}`)
    }
    return null
}

module.exports = [
    {
        name: 'platform_list_json_schemas',
        title: 'List JSON Schemas',
        description: `FlowFuse platform automation tool:
            Lists the ${REGISTRY}, with the team's schema groups.
            Each schema has its group, its latest published version and whether it has a draft. Each group has its number of schemas.`,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            ...searchQuery,
            groupId: groupIdSchema.optional().describe('Only the schemas in this group, by its id from the groups this tool returns, or `none` for the schemas without a group'),
            ...basePagination
        },
        outputSchema: {
            count: z.number().describe('The number of matching schemas, across every page'),
            schemas: z.array(schemaSummarySchema),
            meta: z.object({ next_cursor: z.string().optional() }).loose(),
            groups: z.array(groupSchema)
        },
        handler: async (args, { inject }) => {
            const groupsResponse = await inject({ method: 'GET', url: schemasUrl(args.teamId, '/groups') })
            if (groupsResponse.statusCode >= 400) {
                return groupsResponse
            }
            const response = await inject({ method: 'GET', url: appendQuery(schemasUrl(args.teamId), args, ['query', 'groupId', 'cursor', 'limit']) })
            if (response.statusCode >= 400) {
                return response
            }
            return result(response.statusCode, { ...response.json(), groups: groupsResponse.json().groups })
        }
    },
    {
        name: 'platform_get_json_schema',
        title: 'Get JSON Schema',
        description: `FlowFuse platform automation tool:
            Gets one of the ${REGISTRY}: its details and its version list, with who created and published each version and when.
            Can also return the document of one version or of the draft, with the draft's problems, and the changes between two versions. Changes are listed as added, changed or deleted at a path; they are not rated as breaking or not.`,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            schemaId: schemaIdSchema,
            version: versionRefSchema.optional().describe('The version whose document to return: `draft`, `latest` for the newest published version, or an exact version such as 1.2.0'),
            status: z.enum(['draft', 'published', 'deprecated']).optional().describe('Only list the versions with this status'),
            compareTo: versionRefSchema.optional().describe('Also return the changes from this version to `version`: `draft`, `latest` or an exact version. Needs `version`')
        },
        outputSchema: {
            schema: schemaSchema,
            version: versionSchema.optional(),
            comparison: z.object({
                from: z.string(),
                to: z.string(),
                changes: z.array(changeSchema)
            }).optional().describe('The changes from `compareTo` to `version`')
        },
        handler: async (args, { inject }) => {
            if (args.compareTo !== undefined && args.version === undefined) {
                return toolError(400, 'invalid_request', 'compareTo needs a version to compare to')
            }
            const schemaResponse = await inject({ method: 'GET', url: schemasUrl(args.teamId, `/${args.schemaId}`) })
            if (schemaResponse.statusCode >= 400) {
                return schemaResponse
            }
            const schema = schemaResponse.json()
            if (args.status !== undefined) {
                schema.versions = schema.versions.filter(version => version.status === args.status)
            }
            const body = { schema }
            if (args.version !== undefined) {
                const versionResponse = await inject({ method: 'GET', url: schemasUrl(args.teamId, versionPath(args.schemaId, args.version)) })
                if (versionResponse.statusCode >= 400) {
                    return versionResponse
                }
                body.version = versionResponse.json()
            }
            if (args.compareTo !== undefined) {
                const compareResponse = await compareVersions(inject, args.teamId, args.schemaId, args.compareTo, args.version)
                if (compareResponse.statusCode >= 400) {
                    return compareResponse
                }
                body.comparison = compareResponse.json()
            }
            return result(200, body)
        }
    },
    {
        name: 'platform_validate_json_schema_payload',
        title: 'Validate JSON Schema Payload',
        description: `FlowFuse platform automation tool:
            Checks a payload against a version, or the draft, of one of the ${REGISTRY}. Nothing is stored.
            Returns whether the payload is valid and each error with the path in the payload where it is.`,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            schemaId: schemaIdSchema,
            version: versionRefSchema.describe('The version to check against: `draft`, `latest` for the newest published version, or an exact version such as 1.2.0'),
            payload: z.unknown().describe('The payload to check: any JSON value, given as the value itself rather than as a string of JSON')
        },
        outputSchema: {
            valid: z.boolean(),
            errors: z.array(z.object({
                path: z.string().describe('JSON Pointer into the payload'),
                keyword: z.string(),
                message: z.string(),
                params: z.record(z.string(), z.any())
            }))
        },
        handler: async (args, { inject }) => {
            return inject({
                method: 'POST',
                url: schemasUrl(args.teamId, `${versionPath(args.schemaId, args.version)}/validate`),
                payload: { payload: args.payload }
            })
        }
    },
    {
        name: 'platform_save_json_schema',
        title: 'Save JSON Schema',
        description: `FlowFuse platform automation tool:
            Creates one of the ${REGISTRY} with its draft, or updates a schema's name, description, group and draft.
            Updating the document or notes of a schema with no draft starts a new draft first.
            A draft has no version number: platform_publish_json_schema gives it one. A draft with problems is saved, and returned with its problems, but cannot be published.
            Returns the schema and its draft.`,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            schemaId: schemaIdSchema.optional().describe('The schema to update. Leave out to create a schema'),
            name: z.string().min(1).optional().describe('The schema name, unique in the team. Required to create a schema'),
            description: z.string().optional(),
            groupId: groupIdSchema.nullable().optional().describe('The group to put the schema in, by its id from platform_list_json_schemas or platform_save_json_schema_group. null removes the schema from its group'),
            schema: documentSchema.optional().describe('The whole JSON Schema 2020-12 document for the draft, as an object rather than a string of JSON. A $ref can only point inside the document, to a $defs entry or an $anchor. Defaults to an empty object schema when creating'),
            notes: z.string().optional().describe('Notes on the draft, kept when it is published'),
            from: versionRefSchema.optional().describe('The version a new draft starts from: `latest` or an exact version. Only for a schema that has no draft, and not together with schema. Without it, a new draft starts from the latest published version')
        },
        outputSchema: {
            schema: schemaSchema,
            draft: versionSchema.nullable()
        },
        handler: async (args, { inject }) => {
            return args.schemaId === undefined ? createSchema(inject, args) : updateSchema(inject, args)
        }
    },
    {
        name: 'platform_save_json_schema_group',
        title: 'Save JSON Schema Group',
        description: `FlowFuse platform automation tool:
            Creates or renames a group of the ${REGISTRY}.`,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            groupId: groupIdSchema.optional().describe('The group to rename. Leave out to create a group'),
            name: z.string().min(1).describe('The group name, unique in the team')
        },
        outputSchema: {
            group: groupSchema
        },
        handler: async (args, { inject }) => {
            const response = args.groupId === undefined
                ? await inject({ method: 'POST', url: schemasUrl(args.teamId, '/groups'), payload: { name: args.name } })
                : await inject({ method: 'PUT', url: schemasUrl(args.teamId, `/groups/${args.groupId}`), payload: { name: args.name } })
            if (response.statusCode >= 400) {
                return response
            }
            return result(response.statusCode, { group: response.json() })
        }
    },
    {
        name: 'platform_publish_json_schema',
        title: 'Publish JSON Schema',
        description: `FlowFuse platform automation tool:
            Publishes the draft of one of the ${REGISTRY} as a new version. A published version cannot be changed, and the schema has no draft afterwards.
            A draft with problems is not published.`,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            schemaId: schemaIdSchema,
            version: z.string().min(1).describe('The version given by the user: a plain x.y.z semver string, such as 1.2.0, higher than every existing version of the schema. Never choose one; ask the user when they have not given it'),
            notes: z.string().optional().describe('Notes for the version. Defaults to the notes of the draft')
        },
        outputSchema: {
            version: versionSchema
        },
        handler: async (args, { inject }) => {
            const response = await inject({
                method: 'POST',
                url: schemasUrl(args.teamId, `/${args.schemaId}/draft/publish`),
                payload: definedFields({ version: args.version, notes: args.notes })
            })
            if (response.statusCode >= 400) {
                return response
            }
            return result(response.statusCode, { version: response.json() })
        }
    },
    {
        name: 'platform_restore_json_schema_version',
        title: 'Restore JSON Schema Version',
        description: `FlowFuse platform automation tool:
            Restores a deprecated version of one of the ${REGISTRY}, so it is published again and shown in pickers.
            Returns the restored version.`,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            schemaId: schemaIdSchema,
            version: z.string().min(1).describe('The exact deprecated version to restore, such as 1.2.0')
        },
        outputSchema: {
            version: versionSchema
        },
        handler: async (args, { inject }) => {
            if (args.version === 'latest') {
                return toolError(400, 'invalid_request', 'version must be an exact version to restore, not latest')
            }
            const response = await inject({ method: 'POST', url: schemasUrl(args.teamId, `/${args.schemaId}/versions/${encodeURIComponent(args.version)}/undeprecate`) })
            if (response.statusCode >= 400) {
                return response
            }
            return result(response.statusCode, { version: response.json() })
        }
    },
    {
        name: 'platform_delete_json_schema',
        title: 'Delete JSON Schema',
        description: `FlowFuse platform automation tool:
            Discards the draft of one of the ${REGISTRY}, deprecates one of its published versions, or deletes a schema or a schema group.
            A deprecated version is hidden from pickers while flows that use it keep working, and can be restored with platform_restore_json_schema_version.
            Deleting a schema deletes every one of its versions; deleting a group leaves its schemas with no group.
            A discarded draft and a deleted schema or group cannot be restored.`,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
        inputSchema: {
            teamId: teamIdSchema,
            target: z.enum(['draft', 'version', 'schema', 'group']).describe('What to remove: `draft` discards the schema\'s draft and its changes, `version` deprecates a published version, `schema` deletes the schema with all its versions, `group` deletes the group'),
            schemaId: schemaIdSchema.optional().describe('The schema. Required when target is draft, version or schema'),
            version: z.string().min(1).optional().describe('The exact published version to deprecate, such as 1.2.0. Required when target is version'),
            groupId: groupIdSchema.optional().describe('The group. Required when target is group')
        },
        handler: async (args, { inject }) => {
            const invalid = deleteArgumentError(args)
            if (invalid) {
                return invalid
            }
            if (args.target === 'group') {
                return inject({ method: 'DELETE', url: schemasUrl(args.teamId, `/groups/${args.groupId}`) })
            }
            if (args.target === 'schema') {
                return inject({ method: 'DELETE', url: schemasUrl(args.teamId, `/${args.schemaId}`) })
            }
            if (args.target === 'draft') {
                return inject({ method: 'DELETE', url: schemasUrl(args.teamId, `/${args.schemaId}/draft`) })
            }
            if (args.version === 'latest') {
                return toolError(400, 'invalid_request', 'version must be an exact version to deprecate, not latest')
            }
            return inject({ method: 'POST', url: schemasUrl(args.teamId, `/${args.schemaId}/versions/${encodeURIComponent(args.version)}/deprecate`) })
        }
    }
]
