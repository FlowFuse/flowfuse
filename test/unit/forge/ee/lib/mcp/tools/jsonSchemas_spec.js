const should = require('should')
const sinon = require('sinon')
const { z } = require('zod')

const { formatResponse } = require('../../../../../../../forge/ee/lib/mcp/toolLoader')
const tools = require('../../../../../../../forge/ee/lib/mcp/tools/jsonSchemas')

function getTool (name) {
    return tools.find(tool => tool.name === name)
}

function reply (statusCode, body) {
    return { statusCode, json: () => body }
}

const notEnabled = reply(404, { code: 'not_found', error: 'Not Found - Data schemas are not enabled for this team' })

const groups = [{ id: 'g1', name: 'Sensors', schemaCount: 1 }]
const schemaSummary = { id: 's1', name: 'temperature', description: '', group: { id: 'g1', name: 'Sensors' }, latestVersion: '1.0.0', hasDraft: true }
const draftSummary = { version: null, status: 'draft', notes: '' }
const publishedSummary = { version: '1.0.0', status: 'published', notes: 'first' }
const deprecatedSummary = { version: '0.9.0', status: 'deprecated', notes: '' }
const schema = { ...schemaSummary, versions: [draftSummary, publishedSummary, deprecatedSummary] }

describe('MCP JSON Schema Tools', function () {
    let inject

    beforeEach(function () {
        inject = sinon.stub()
    })

    it('says every tool is about JSON schemas, not FlowFuse Tables schemas', function () {
        for (const tool of tools) {
            tool.description.should.match(/not FlowFuse Tables database schemas/)
        }
    })

    it('marks the read tools read only, and only the delete tool destructive', function () {
        const readTools = ['platform_list_json_schemas', 'platform_get_json_schema', 'platform_validate_json_schema_payload']
        for (const tool of tools) {
            tool.annotations.readOnlyHint.should.equal(readTools.includes(tool.name))
            tool.annotations.destructiveHint.should.equal(tool.name === 'platform_delete_json_schema')
        }
    })

    describe('platform_list_json_schemas', function () {
        const tool = getTool('platform_list_json_schemas')

        function stubLists (schemas = [schemaSummary]) {
            inject.onFirstCall().resolves(reply(200, { count: groups.length, groups }))
            inject.onSecondCall().resolves(reply(200, { meta: {}, count: schemas.length, schemas }))
        }

        it('returns the schemas with the team groups', async function () {
            stubLists()
            const response = await tool.handler({ teamId: 'team1' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas/groups' })
            inject.secondCall.args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas' })
            response.json().should.eql({ meta: {}, count: 1, schemas: [schemaSummary], groups })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('passes query, cursor and limit on', async function () {
            stubLists()
            await tool.handler({ teamId: 'team1', query: 'temp', cursor: 'abc', limit: 5 }, { inject })
            inject.secondCall.args[0].url.should.equal('/api/v1/teams/team1/schemas?query=temp&cursor=abc&limit=5')
        })

        it('filters by group id', async function () {
            stubLists()
            await tool.handler({ teamId: 'team1', groupId: 'g1' }, { inject })
            inject.secondCall.args[0].url.should.equal('/api/v1/teams/team1/schemas?groupId=g1')
        })

        it('filters to the schemas without a group for none', async function () {
            stubLists()
            await tool.handler({ teamId: 'team1', groupId: 'none' }, { inject })
            inject.secondCall.args[0].url.should.equal('/api/v1/teams/team1/schemas?groupId=none')
        })

        it('takes a group id, not a group name', function () {
            should.not.exist(tool.inputSchema.group)
            tool.inputSchema.groupId.safeParse('Sensor lines').success.should.be.false()
        })

        it('returns the API error for a group that is not in the team', async function () {
            const invalid = reply(400, { code: 'invalid_group', error: 'The schema group does not exist in this team' })
            inject.onFirstCall().resolves(reply(200, { count: groups.length, groups }))
            inject.onSecondCall().resolves(invalid)
            const response = await tool.handler({ teamId: 'team1', groupId: 'g9' }, { inject })
            response.should.equal(invalid)
        })

        it('returns the 404 when schemas are not enabled for the team', async function () {
            inject.resolves(notEnabled)
            const response = await tool.handler({ teamId: 'team1' }, { inject })
            response.should.equal(notEnabled)
        })
    })

    describe('platform_get_json_schema', function () {
        const tool = getTool('platform_get_json_schema')

        it('returns the schema with its versions', async function () {
            inject.resolves(reply(200, schema))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1' }, { inject })
            inject.calledOnce.should.be.true()
            inject.firstCall.args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas/s1' })
            response.json().should.eql({ schema })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('lists only the versions with the given status', async function () {
            inject.resolves(reply(200, { ...schema, versions: [...schema.versions] }))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', status: 'deprecated' }, { inject })
            response.json().schema.versions.should.eql([deprecatedSummary])
        })

        it('returns the draft document with its problems', async function () {
            const draft = { ...draftSummary, schema: { type: 'object' }, problems: [{ path: '/type', message: 'bad' }] }
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(reply(200, draft))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'draft' }, { inject })
            inject.secondCall.args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas/s1/draft' })
            response.json().version.should.eql(draft)
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('returns a published version document', async function () {
            const version = { ...publishedSummary, schema: { type: 'object' } }
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(reply(200, version))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'latest' }, { inject })
            inject.secondCall.args[0].url.should.equal('/api/v1/teams/team1/schemas/s1/versions/latest')
            response.json().version.should.eql(version)
        })

        it('returns the changes from compareTo to version', async function () {
            const diff = { from: '1.0.0', to: 'draft', changes: [{ path: '/properties/a', type: 'added', detail: { to: { type: 'string' } } }] }
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(reply(200, { ...draftSummary, schema: {}, problems: [] }))
            inject.onThirdCall().resolves(reply(200, diff))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'draft', compareTo: '1.0.0' }, { inject })
            inject.thirdCall.args[0].url.should.equal('/api/v1/teams/team1/schemas/s1/diff?from=1.0.0&to=draft')
            response.json().comparison.should.eql(diff)
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('compares from the draft by turning the comparison to the draft round', async function () {
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(reply(200, { ...publishedSummary, schema: {} }))
            inject.onThirdCall().resolves(reply(200, {
                from: '1.0.0',
                to: 'draft',
                changes: [
                    { path: '/properties/a', type: 'added', detail: { to: { type: 'string' } } },
                    { path: '/properties/b', type: 'changed', detail: { from: 1, to: 2 } },
                    { path: '/required', type: 'deleted', detail: { from: ['a'] } }
                ]
            }))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0', compareTo: 'draft' }, { inject })
            inject.thirdCall.args[0].url.should.equal('/api/v1/teams/team1/schemas/s1/diff?from=1.0.0&to=draft')
            response.json().comparison.should.eql({
                from: 'draft',
                to: '1.0.0',
                changes: [
                    { path: '/properties/a', type: 'deleted', detail: { from: { type: 'string' } } },
                    { path: '/properties/b', type: 'changed', detail: { from: 2, to: 1 } },
                    { path: '/required', type: 'added', detail: { to: ['a'] } }
                ]
            })
        })

        it('finds no changes between the draft and itself', async function () {
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(reply(200, { ...draftSummary, schema: {}, problems: [] }))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'draft', compareTo: 'draft' }, { inject })
            inject.calledTwice.should.be.true()
            response.json().comparison.should.eql({ from: 'draft', to: 'draft', changes: [] })
        })

        it('returns an error for compareTo without version', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', compareTo: 'latest' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
            response.content.error.should.match(/compareTo/)
        })

        it('returns the error for a version that does not exist', async function () {
            const notFound = reply(404, { code: 'not_found', error: 'Version 9.9.9 not found' })
            inject.onFirstCall().resolves(reply(200, schema))
            inject.onSecondCall().resolves(notFound)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: '9.9.9' }, { inject })
            response.should.equal(notFound)
        })

        it('returns the 404 when schemas are not enabled for the team', async function () {
            inject.resolves(notEnabled)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1' }, { inject })
            response.should.equal(notEnabled)
        })
    })

    describe('platform_validate_json_schema_payload', function () {
        const tool = getTool('platform_validate_json_schema_payload')
        const result = { valid: false, errors: [{ path: '/t', keyword: 'type', message: 'must be number', params: { type: 'number' } }] }

        it('checks a payload against a version', async function () {
            inject.resolves(reply(200, result))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0', payload: { t: 'x' } }, { inject })
            inject.firstCall.args[0].should.eql({
                method: 'POST',
                url: '/api/v1/teams/team1/schemas/s1/versions/1.0.0/validate',
                payload: { payload: { t: 'x' } }
            })
            response.json().should.eql(result)
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('checks a payload against the draft', async function () {
            inject.resolves(reply(200, { valid: true, errors: [] }))
            await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'draft', payload: 5 }, { inject })
            inject.firstCall.args[0].url.should.equal('/api/v1/teams/team1/schemas/s1/draft/validate')
        })

        it('sends a null payload as null', async function () {
            inject.resolves(reply(200, { valid: true, errors: [] }))
            await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'latest', payload: null }, { inject })
            inject.firstCall.args[0].payload.should.eql({ payload: null })
        })

        it('requires a payload, which can be any JSON value', function () {
            const input = z.object(tool.inputSchema)
            input.safeParse({ teamId: 'team1', schemaId: 's1', version: 'latest' }).success.should.be.false()
            for (const payload of [null, 1, 'text', [1], { a: 1 }]) {
                input.safeParse({ teamId: 'team1', schemaId: 's1', version: 'latest', payload }).success.should.be.true()
            }
        })

        it('returns the 404 when schemas are not enabled for the team', async function () {
            inject.resolves(notEnabled)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'latest', payload: {} }, { inject })
            response.should.equal(notEnabled)
        })
    })

    describe('platform_save_json_schema', function () {
        const tool = getTool('platform_save_json_schema')
        const document = { type: 'object', properties: { t: { type: 'number' } } }
        const draft = { ...draftSummary, schema: document, problems: [] }
        const created = { ...schemaSummary, versions: [draftSummary] }
        const noDraft = { ...schemaSummary, hasDraft: false, versions: [publishedSummary] }

        it('creates a schema with its draft and returns both', async function () {
            inject.onCall(0).resolves(reply(200, created))
            inject.onCall(1).resolves(reply(200, created))
            inject.onCall(2).resolves(reply(200, draft))
            const response = await tool.handler({ teamId: 'team1', name: 'temperature', description: 'd', schema: document, notes: 'n' }, { inject })
            inject.getCall(0).args[0].should.eql({
                method: 'POST',
                url: '/api/v1/teams/team1/schemas',
                payload: { name: 'temperature', description: 'd', schema: document, notes: 'n' }
            })
            inject.getCall(1).args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas/s1' })
            inject.getCall(2).args[0].should.eql({ method: 'GET', url: '/api/v1/teams/team1/schemas/s1/draft' })
            response.json().should.eql({ schema: created, draft })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('needs a name to create a schema', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', description: 'd' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
            response.content.error.should.match(/name is required/)
        })

        it('creates the schema in the group with the given id', async function () {
            inject.onCall(0).resolves(reply(200, created))
            inject.resolves(reply(200, created))
            await tool.handler({ teamId: 'team1', name: 'temperature', groupId: 'g1' }, { inject })
            inject.getCall(0).args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas', payload: { name: 'temperature', groupId: 'g1' } })
            inject.getCalls().some(c => c.args[0].url.includes('/groups')).should.be.false()
        })

        it('takes a group id, not a group name', function () {
            should.not.exist(tool.inputSchema.group)
            tool.inputSchema.groupId.safeParse('Sensor lines').success.should.be.false()
            tool.inputSchema.groupId.safeParse(null).success.should.be.true()
        })

        it('returns the API error for a group that is not in the team', async function () {
            const invalid = reply(400, { code: 'invalid_group', error: 'The schema group does not exist in this team' })
            inject.onCall(0).resolves(invalid)
            const response = await tool.handler({ teamId: 'team1', name: 'temperature', groupId: 'g9' }, { inject })
            inject.calledOnce.should.be.true()
            response.should.equal(invalid)
        })

        it('returns the error for a document with an external $ref', async function () {
            const refused = reply(400, { code: 'external_references_not_supported', error: '$ref can only point inside this schema', path: '/properties/a/$ref' })
            inject.onCall(0).resolves(refused)
            const response = await tool.handler({ teamId: 'team1', name: 'temperature', schema: { properties: { a: { $ref: 'https://example.com/a.json' } } } }, { inject })
            response.should.equal(refused)
        })

        it('updates the details and puts the schema in no group for null', async function () {
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(reply(200, schema))
            inject.resolves(reply(200, schema))
            await tool.handler({ teamId: 'team1', schemaId: 's1', name: 'renamed', groupId: null }, { inject })
            inject.getCall(1).args[0].should.eql({ method: 'PUT', url: '/api/v1/teams/team1/schemas/s1', payload: { name: 'renamed', groupId: null } })
            inject.getCalls().some(c => c.args[0].url.endsWith('/draft') && c.args[0].method !== 'GET').should.be.false()
        })

        it('saves the existing draft', async function () {
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(reply(200, draft))
            inject.onCall(2).resolves(reply(200, schema))
            inject.onCall(3).resolves(reply(200, draft))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', schema: document }, { inject })
            inject.getCall(1).args[0].should.eql({ method: 'PUT', url: '/api/v1/teams/team1/schemas/s1/draft', payload: { schema: document } })
            response.json().should.eql({ schema, draft })
        })

        it('saves the draft before the details', async function () {
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(reply(200, draft))
            inject.onCall(2).resolves(reply(200, schema))
            inject.onCall(3).resolves(reply(200, schema))
            inject.onCall(4).resolves(reply(200, draft))
            await tool.handler({ teamId: 'team1', schemaId: 's1', name: 'renamed', schema: document }, { inject })
            inject.getCall(1).args[0].should.eql({ method: 'PUT', url: '/api/v1/teams/team1/schemas/s1/draft', payload: { schema: document } })
            inject.getCall(2).args[0].should.eql({ method: 'PUT', url: '/api/v1/teams/team1/schemas/s1', payload: { name: 'renamed' } })
        })

        it('leaves the details as they were when the document is refused', async function () {
            const refused = reply(400, { code: 'external_references_not_supported', error: '$ref can only point inside this schema', path: '/properties/a/$ref' })
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(refused)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', name: 'renamed', groupId: null, schema: { properties: { a: { $ref: 'https://example.com/a.json' } } } }, { inject })
            inject.calledTwice.should.be.true()
            response.should.equal(refused)
        })

        it('says the draft was saved when the details are refused after it', async function () {
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(reply(200, draft))
            inject.onCall(2).resolves(reply(409, { code: 'name_taken', error: 'A schema with this name already exists in the team' }))
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', name: 'taken', schema: document }, { inject }))
            response.code.should.equal(409)
            response.content.code.should.equal('name_taken')
            response.content.error.should.equal('The draft was saved, but the name, description and group were not: A schema with this name already exists in the team')
        })

        it('refuses from when the schema already has a draft', async function () {
            inject.onCall(0).resolves(reply(200, schema))
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', from: '1.0.0', notes: 'n' }, { inject }))
            inject.calledOnce.should.be.true()
            response.code.should.equal(409)
            response.content.error.should.match(/already has a draft.*Discard the draft first/)
        })

        it('starts a draft from a version with from alone', async function () {
            inject.onCall(0).resolves(reply(200, noDraft))
            inject.onCall(1).resolves(reply(200, draft))
            inject.onCall(2).resolves(reply(200, schema))
            inject.onCall(3).resolves(reply(200, draft))
            await tool.handler({ teamId: 'team1', schemaId: 's1', from: '1.0.0' }, { inject })
            inject.getCall(1).args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas/s1/draft', payload: { from: '1.0.0' } })
        })

        it('refuses from together with schema', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', from: '1.0.0', schema: document }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
        })

        it('refuses from when creating a schema', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', name: 'temperature', from: '1.0.0' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
        })

        it('starts a draft from the given version when there is none', async function () {
            inject.onCall(0).resolves(reply(200, noDraft))
            inject.onCall(1).resolves(reply(200, draft))
            inject.onCall(2).resolves(reply(200, schema))
            inject.onCall(3).resolves(reply(200, draft))
            await tool.handler({ teamId: 'team1', schemaId: 's1', notes: 'next', from: '1.0.0' }, { inject })
            inject.getCall(1).args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas/s1/draft', payload: { from: '1.0.0', notes: 'next' } })
        })

        it('returns the error when another draft was started first', async function () {
            const exists = reply(409, { code: 'draft_exists', error: 'This schema already has a draft' })
            inject.onCall(0).resolves(reply(200, noDraft))
            inject.onCall(1).resolves(exists)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', schema: document }, { inject })
            response.should.equal(exists)
        })

        it('returns a draft with problems', async function () {
            const withProblems = { ...draft, problems: [{ path: '/properties/t/type', message: 'must be equal to one of the allowed values' }] }
            inject.onCall(0).resolves(reply(200, schema))
            inject.onCall(1).resolves(reply(200, withProblems))
            inject.onCall(2).resolves(reply(200, schema))
            inject.onCall(3).resolves(reply(200, withProblems))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', schema: { properties: { t: { type: 'bogus' } } } }, { inject })
            response.json().draft.problems.should.have.length(1)
        })

        it('returns an error when there is nothing to save', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
        })

        it('returns the 404 for a schema that does not exist', async function () {
            const notFound = reply(404, { code: 'not_found', error: 'Not Found' })
            inject.resolves(notFound)
            const response = await tool.handler({ teamId: 'team1', schemaId: 's9', notes: 'n' }, { inject })
            inject.calledOnce.should.be.true()
            response.should.equal(notFound)
        })

        it('takes the document as an object, not a string', function () {
            tool.inputSchema.schema.safeParse('{"type":"object"}').success.should.be.false()
            tool.inputSchema.schema.safeParse({ type: 'object' }).success.should.be.true()
        })
    })

    describe('platform_save_json_schema_group', function () {
        const tool = getTool('platform_save_json_schema_group')
        const group = { id: 'g1', name: 'Sensors', schemaCount: 0 }

        it('creates a group', async function () {
            inject.resolves(reply(200, group))
            const response = await tool.handler({ teamId: 'team1', name: 'Sensors' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas/groups', payload: { name: 'Sensors' } })
            response.json().should.eql({ group })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('renames a group', async function () {
            inject.resolves(reply(200, group))
            await tool.handler({ teamId: 'team1', groupId: 'g1', name: 'Sensors' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'PUT', url: '/api/v1/teams/team1/schemas/groups/g1', payload: { name: 'Sensors' } })
        })

        it('returns the error for a name already used in the team', async function () {
            const conflict = reply(409, { code: 'name_conflict', error: 'The name is already in use in this team' })
            inject.resolves(conflict)
            const response = await tool.handler({ teamId: 'team1', name: 'Sensors' }, { inject })
            response.should.equal(conflict)
        })
    })

    describe('platform_publish_json_schema', function () {
        const tool = getTool('platform_publish_json_schema')

        it('publishes the draft with the given version and notes', async function () {
            const version = { ...publishedSummary, schema: { type: 'object' } }
            inject.resolves(reply(200, version))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0', notes: 'first' }, { inject })
            inject.firstCall.args[0].should.eql({
                method: 'POST',
                url: '/api/v1/teams/team1/schemas/s1/draft/publish',
                payload: { version: '1.0.0', notes: 'first' }
            })
            response.json().should.eql({ version })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('leaves the notes out when not given, so the draft notes are kept', async function () {
            inject.resolves(reply(200, { ...publishedSummary, schema: {} }))
            await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0' }, { inject })
            inject.firstCall.args[0].payload.should.eql({ version: '1.0.0' })
        })

        for (const [code, statusCode, error] of [
            ['invalid_version', 400, 'The version must be a plain major.minor.patch version such as 1.2.0'],
            ['version_exists', 409, 'Version 1.0.0 already exists'],
            ['version_not_higher', 409, 'The version must be higher than 1.0.0'],
            ['schema_has_problems', 400, 'The draft has problems and cannot be published']
        ]) {
            it(`returns the ${code} error with the API message`, async function () {
                inject.resolves(reply(statusCode, { code, error }))
                const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0' }, { inject }))
                response.code.should.equal(statusCode)
                response.content.should.eql({ code, error })
            })
        }

        it('asks for the version in the argument, and never suggests one', function () {
            tool.inputSchema.version.description.should.match(/x\.y\.z/)
            tool.inputSchema.version.description.should.match(/ask the user/)
        })
    })

    describe('platform_restore_json_schema_version', function () {
        const tool = getTool('platform_restore_json_schema_version')

        it('restores a deprecated version', async function () {
            const version = { ...deprecatedSummary, status: 'published', schema: { type: 'object' } }
            inject.resolves(reply(200, version))
            const response = await tool.handler({ teamId: 'team1', schemaId: 's1', version: '0.9.0' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas/s1/versions/0.9.0/undeprecate' })
            response.json().should.eql({ version })
            z.object(tool.outputSchema).safeParse(response.json()).success.should.be.true()
        })

        it('refuses to restore latest', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', version: 'latest' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
        })

        for (const [code, statusCode, error] of [
            ['not_deprecated', 409, 'Version 1.0.0 is not deprecated'],
            ['not_found', 404, 'Version 1.0.0 not found']
        ]) {
            it(`returns the ${code} error with the API message`, async function () {
                inject.resolves(reply(statusCode, { code, error }))
                const response = formatResponse(await tool.handler({ teamId: 'team1', schemaId: 's1', version: '1.0.0' }, { inject }))
                response.code.should.equal(statusCode)
                response.content.should.eql({ code, error })
            })
        }
    })

    describe('platform_delete_json_schema', function () {
        const tool = getTool('platform_delete_json_schema')
        const okay = reply(200, { status: 'okay' })

        it('discards the draft', async function () {
            inject.resolves(okay)
            const response = await tool.handler({ teamId: 'team1', target: 'draft', schemaId: 's1' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'DELETE', url: '/api/v1/teams/team1/schemas/s1/draft' })
            response.should.equal(okay)
        })

        it('deprecates a version', async function () {
            inject.resolves(reply(200, { ...publishedSummary, status: 'deprecated', schema: {} }))
            await tool.handler({ teamId: 'team1', target: 'version', schemaId: 's1', version: '1.0.0' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'POST', url: '/api/v1/teams/team1/schemas/s1/versions/1.0.0/deprecate' })
        })

        it('refuses to deprecate latest', async function () {
            const response = formatResponse(await tool.handler({ teamId: 'team1', target: 'version', schemaId: 's1', version: 'latest' }, { inject }))
            inject.called.should.be.false()
            response.code.should.equal(400)
        })

        it('deletes a schema', async function () {
            inject.resolves(okay)
            await tool.handler({ teamId: 'team1', target: 'schema', schemaId: 's1' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'DELETE', url: '/api/v1/teams/team1/schemas/s1' })
        })

        it('deletes a group', async function () {
            inject.resolves(okay)
            await tool.handler({ teamId: 'team1', target: 'group', groupId: 'g1' }, { inject })
            inject.firstCall.args[0].should.eql({ method: 'DELETE', url: '/api/v1/teams/team1/schemas/groups/g1' })
        })

        for (const [args, missing] of [
            [{ target: 'draft' }, 'schemaId'],
            [{ target: 'version', version: '1.0.0' }, 'schemaId'],
            [{ target: 'version', schemaId: 's1' }, 'version'],
            [{ target: 'schema' }, 'schemaId'],
            [{ target: 'group', schemaId: 's1' }, 'groupId']
        ]) {
            it(`names ${missing} when it is missing for target ${args.target}`, async function () {
                const response = formatResponse(await tool.handler({ teamId: 'team1', ...args }, { inject }))
                inject.called.should.be.false()
                response.code.should.equal(400)
                response.content.error.should.equal(`${missing} is required when target is ${args.target}`)
            })
        }

        for (const [args, extra] of [
            [{ target: 'schema', schemaId: 's1', version: '1.0.0' }, 'version'],
            [{ target: 'schema', schemaId: 's1', groupId: 'g1' }, 'groupId'],
            [{ target: 'draft', schemaId: 's1', version: '1.0.0' }, 'version'],
            [{ target: 'version', schemaId: 's1', version: '1.0.0', groupId: 'g1' }, 'groupId'],
            [{ target: 'group', groupId: 'g1', schemaId: 's1' }, 'schemaId']
        ]) {
            it(`refuses ${extra} for target ${args.target} rather than ignore it`, async function () {
                const response = formatResponse(await tool.handler({ teamId: 'team1', ...args }, { inject }))
                inject.called.should.be.false()
                response.code.should.equal(400)
                response.content.error.should.equal(`${extra} does not apply when target is ${args.target}`)
            })
        }

        it('says which targets cannot be restored', function () {
            tool.description.should.match(/can be restored/)
            tool.description.should.match(/A discarded draft and a deleted schema or group cannot be restored/)
        })
    })
})
