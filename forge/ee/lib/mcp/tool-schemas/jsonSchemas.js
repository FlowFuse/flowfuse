const { z } = require('zod')

const { pathId } = require('../schemas')

// Shared field schemas for the JSON schema registry tools
const teamIdSchema = pathId.describe('The hashid of the team')
const schemaIdSchema = pathId.describe('The id of the JSON schema, as returned by platform_list_json_schemas')
const groupIdSchema = pathId.describe('The id of the schema group, as returned by platform_list_json_schemas')
const versionRefSchema = z.string().min(1).describe('`draft`, `latest` for the newest published version, or an exact version such as 1.2.0')

const documentSchema = z.record(z.string(), z.any()).describe('A JSON Schema 2020-12 document')
const problemSchema = z.object({
    path: z.string().describe('JSON Pointer into the document'),
    message: z.string()
})
const groupSchema = z.object({
    id: z.string(),
    name: z.string(),
    schemaCount: z.number()
}).loose()
const schemaSummarySchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    group: z.object({ id: z.string(), name: z.string() }).nullable(),
    latestVersion: z.string().nullable().describe('The newest published version, null when none is published'),
    hasDraft: z.boolean()
}).loose()
const versionSummarySchema = z.object({
    version: z.string().nullable().describe('null for the draft'),
    status: z.enum(['draft', 'published', 'deprecated']),
    notes: z.string()
}).loose()
const schemaSchema = schemaSummarySchema.extend({
    versions: z.array(versionSummarySchema)
}).loose()
const versionSchema = versionSummarySchema.extend({
    schema: documentSchema,
    problems: z.array(problemSchema).optional().describe('What stops the draft from being published; only for the draft')
}).loose()
const changeSchema = z.object({
    path: z.string().describe('JSON Pointer into the document'),
    type: z.enum(['added', 'changed', 'deleted']),
    detail: z.object({ from: z.any().optional(), to: z.any().optional() })
})

module.exports = {
    teamIdSchema,
    schemaIdSchema,
    groupIdSchema,
    versionRefSchema,
    documentSchema,
    problemSchema,
    groupSchema,
    schemaSummarySchema,
    versionSummarySchema,
    schemaSchema,
    versionSchema,
    changeSchema
}
