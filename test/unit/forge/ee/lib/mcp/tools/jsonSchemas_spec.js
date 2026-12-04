const should = require('should') // eslint-disable-line no-unused-vars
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

    it('marks every tool read only and says these are not FlowFuse Tables schemas', function () {
        for (const tool of tools) {
            tool.annotations.readOnlyHint.should.be.true()
            tool.description.should.match(/not FlowFuse Tables database schemas/)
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
})
