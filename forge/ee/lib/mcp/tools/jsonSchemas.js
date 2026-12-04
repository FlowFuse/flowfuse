const { z } = require('zod')

const { appendQuery, basePagination, searchQuery, toolError } = require('../schemas')
const {
    teamIdSchema,
    schemaIdSchema,
    versionRefSchema,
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

// Group names are stored trimmed
function findGroup (groups, name) {
    return groups.find(group => group.name === name.trim())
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
            group: z.string().min(1).optional().describe('Only the schemas in the group with this name, or `none` for the schemas without a group'),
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
            const groups = groupsResponse.json().groups
            const query = { query: args.query, cursor: args.cursor, limit: args.limit }
            if (args.group === 'none') {
                query.groupId = 'none'
            } else if (args.group !== undefined) {
                const group = findGroup(groups, args.group)
                if (!group) {
                    return toolError(400, 'invalid_group', `There is no schema group named "${args.group}" in this team`)
                }
                query.groupId = group.id
            }
            const response = await inject({ method: 'GET', url: appendQuery(schemasUrl(args.teamId), query, ['query', 'groupId', 'cursor', 'limit']) })
            if (response.statusCode >= 400) {
                return response
            }
            return result(response.statusCode, { ...response.json(), groups })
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
    }
]
