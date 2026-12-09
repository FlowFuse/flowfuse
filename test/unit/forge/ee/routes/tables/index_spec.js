const should = require('should') // eslint-disable-line
const sinon = require('sinon')

const setup = require('../../setup')

const FF_UTIL = require('flowforge-test-utils')
const { Roles } = FF_UTIL.require('forge/lib/roles')

describe('Tables API', function () {
    let app
    const TestObjects = { tokens: {} }

    async function login (username, password) {
        const response = await app.inject({
            method: 'POST',
            url: '/account/login',
            payload: { username, password, remember: false }
        })
        response.cookies.should.have.length(1)
        const temp = { ...response.cookies[0] }
        temp.should.have.property('name', 'sid')
        TestObjects.tokens[username] = response.cookies[0].value
    }

    before(async function () {
        app = await setup({
            tables: {
                enabled: true,
                driver: {
                    type: 'stub'
                }
            }
        })

        TestObjects.team = app.team
        TestObjects.application = app.application
        TestObjects.instance = app.instance
        TestObjects.device = await app.factory.createDevice({
            name: 'device1',
            mode: 'developer'
        }, app.team, app.instance)

        TestObjects.alice = await app.db.models.User.byUsername('alice')
        await login('alice', 'aaPassword')
        TestObjects.bob = await app.db.models.User.create({ username: 'bob', name: 'Bob Solo', email: 'bob@example.com', email_verified: true, password: 'bbPassword' })
        await login('bob', 'bbPassword')
        await app.team.addUser(TestObjects.bob, { through: { role: Roles.Owner } })
        TestObjects.chris = await app.db.models.User.create({ username: 'chris', name: 'Chris Kenobi', email: 'chris@example.com', email_verified: true, password: 'ccPassword' })
        await app.team.addUser(TestObjects.chris, { through: { role: Roles.Member } })
        await login('chris', 'ccPassword')
        TestObjects.dave = await app.db.models.User.create({ admin: false, username: 'dave', name: 'Dave Vader', email: 'dave@example.com', email_verified: true, password: 'ddPassword' })
        await app.team.addUser(TestObjects.dave, { through: { role: Roles.Viewer } })
        await login('dave', 'ddPassword')

        const defaultTeamType = await app.db.models.TeamType.findOne({ where: { id: 1 } })
        const defaultTeamTypeProperties = defaultTeamType.properties

        if (defaultTeamTypeProperties.features) {
            defaultTeamTypeProperties.features.tables = true
        } else {
            defaultTeamTypeProperties.features = {
                tables: true
            }
        }
        app.defaultTeamType.properties = defaultTeamTypeProperties
        await app.defaultTeamType.save()
    })

    after(async function () {
        await app.close()
    })

    it('Get empty Team database list', async function () {
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
        response.json().should.be.an.Array().and.have.length(0)
    })

    it('Fail to get Team database list without permission', async function () {
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            cookies: { sid: TestObjects.tokens.dave }
        })
        response.statusCode.should.equal(403)
    })

    it('Create a new Team database', async function () {
        const response = await app.inject({
            method: 'POST',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            cookies: { sid: TestObjects.tokens.bob },
            payload: { }
        })
        response.statusCode.should.equal(200)
        const db = response.json()
        db.should.have.property('id')
        db.should.have.property('name', TestObjects.team.hashid)
        db.should.have.property('credentials')
        db.credentials.should.have.property('host', 'localhost')
        db.credentials.should.have.property('port', 5432)
    })

    it('Create a new Team database when already exists', async function () {
        const response = await app.inject({
            method: 'POST',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            cookies: { sid: TestObjects.tokens.bob },
            payload: { name: 'Test Database' }
        })
        response.statusCode.should.equal(409)
    })

    it('Fail to create a database when the driver fails, auditing the error', async function () {
        const stub = sinon.stub(app.tables, 'createDatabase').rejects(new Error('tenant PUT failed'))
        let response
        try {
            response = await app.inject({
                method: 'POST',
                url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
                cookies: { sid: TestObjects.tokens.bob },
                payload: { name: 'Test Database' }
            })
        } finally {
            stub.restore()
        }
        response.statusCode.should.equal(500)
        response.json().should.have.property('code', 'unexpected_error')
        response.json().should.have.property('error', 'Failed to create database')
        const logs = await app.db.models.AuditLog.findAll({ where: { event: 'team.database.created' }, order: [['id', 'DESC']] })
        const body = typeof logs[0].body === 'string' ? JSON.parse(logs[0].body) : logs[0].body
        body.should.have.property('error')
        body.error.should.have.property('message', 'tenant PUT failed')
    })

    it('Get Team database list after creation', async function () {
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
        const dbs = response.json()
        dbs.should.be.an.Array().and.have.length(1)
        dbs[0].should.have.property('id')
        dbs[0].should.have.property('name', TestObjects.team.hashid)
    })

    it('Get Team database list as Instance', async function () {
        const projectTokens = await app.instance.refreshAuthTokens()
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            headers: {
                Authorization: `Bearer ${projectTokens.token}`
            }
        })
        response.statusCode.should.equal(200)
        const dbs = response.json()
        dbs.should.be.an.Array().and.have.length(1)
        dbs[0].should.have.property('id')
        dbs[0].should.have.property('name', TestObjects.team.hashid)
    })

    it('Get Team database list as Device', async function () {
        const deviceToken = await app.db.controllers.AccessToken.createTokenForDevice(TestObjects.device)
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
            headers: {
                Authorization: `Bearer ${deviceToken.token}`
            }
        })
        response.statusCode.should.equal(200)
        const dbs = response.json()
        dbs.should.be.an.Array().and.have.length(1)
        dbs[0].should.have.property('id')
        dbs[0].should.have.property('name', TestObjects.team.hashid)
    })

    it('Get Team database by ID', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
        const creds = response.json()
        creds.should.have.property('id', db.hashid)
        creds.should.have.property('name', TestObjects.team.hashid)
        creds.should.have.property('credentials')
        creds.credentials.should.have.property('host', 'localhost')
        creds.credentials.should.have.property('port', 5432)
    })

    it('Fail to get Team database by ID without permission', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}`,
            cookies: { sid: TestObjects.tokens.dave }
        })
        response.statusCode.should.equal(403)
    })

    it('Fail to get non-existent Team database by ID', async function () {
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/nonexistent`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(404)
        response.json().should.have.property('code', 'not_found')
    })

    it('Get tables list for Team', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}/tables`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
        const tables = response.json()
        tables.tables.should.be.an.Array().and.have.length(2)
        tables.tables[0].should.have.property('name', 'table1')
        tables.tables[1].should.have.property('name', 'table2')
    })

    async function createTable (payload) {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        return app.inject({
            method: 'POST',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}/tables`,
            cookies: { sid: TestObjects.tokens.bob },
            payload
        })
    }
    const columns = [{ name: 'id', type: 'bigserial', nullable: false }]

    it('Create a table in the public schema when no schema is given', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'newtable', columns })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.calledOnce.should.be.true()
        spy.firstCall.args[2].should.equal('newtable')
        spy.firstCall.args[4].should.equal('public')
    })

    it('Returns the created table name and schema', async function () {
        const response = await createTable({ name: 'returnedtable', columns })
        response.statusCode.should.equal(201)
        response.json().should.eql({ name: 'returnedtable', schema: 'public' })

        const inSchema = await createTable({ name: 'returnedtable', schema: 'reports', columns })
        inSchema.statusCode.should.equal(201)
        inSchema.json().should.eql({ name: 'returnedtable', schema: 'reports' })
    })

    it('Declares the 201 response it sends when a table is created', async function () {
        const responses = app.swagger().paths['/api/v1/teams/{teamId}/databases/{databaseId}/tables'].post.responses
        responses.should.have.property('201')
        responses.should.not.have.property('200')
    })

    it('Create a table in the given schema', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'table1', schema: 'reports', columns })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.calledOnce.should.be.true()
        spy.firstCall.args[4].should.equal('reports')
    })

    it('Fail to create a table that already exists in the same schema', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'table1', schema: 'public', columns })
        spy.restore()
        response.statusCode.should.equal(409)
        response.json().should.have.property('code', 'table_exists')
        spy.called.should.be.false()
    })

    it('Fail to create a table with an invalid schema', async function () {
        const invalid = ['', 'a'.repeat(64), '1reports', 'my-schema', 'my schema', 'pg_reports', 'information_schema']
        for (const schema of invalid) {
            const response = await createTable({ name: 'newtable2', schema, columns })
            response.statusCode.should.equal(400, `schema '${schema}' should be rejected`)
        }
    })

    it('Create a table in a schema at the maximum length', async function () {
        const response = await createTable({ name: 'newtable3', schema: 'a'.repeat(63), columns })
        response.statusCode.should.equal(201)
    })

    it('Fail to create a table without a name', async function () {
        const response = await createTable({ columns })
        response.statusCode.should.equal(400)
    })

    it('Create a table with no columns when columns is omitted', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'nocolumns' })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.firstCall.args[3].should.eql([])
    })

    it('Fail to create a table with an empty name', async function () {
        const response = await createTable({ name: '', columns })
        response.statusCode.should.equal(400)
    })

    it('Fail to create a table with a numeric default that is not a number, naming the column', async function () {
        const cases = [
            { name: 'count', type: 'bigint', default: 'abc' },
            { name: 'count', type: 'bigint', default: '99999999999999999999999' },
            { name: 'count', type: 'bigint', default: '9223372036854775807' },
            { name: 'count', type: 'bigint', default: '-9223372036854775808' },
            { name: 'ratio', type: 'real', default: 'abc' },
            { name: 'ratio', type: 'double precision', default: 'Infinity' }
        ]
        for (const column of cases) {
            const spy = sinon.spy(app.tables, 'createTable')
            const response = await createTable({ name: 'baddefault', columns: [column] })
            spy.restore()
            response.statusCode.should.equal(400, `${column.type} default '${column.default}' should be rejected`)
            response.json().should.eql({
                code: 'invalid_column_default',
                error: `Invalid default value "${column.default}" for ${column.type} column "${column.name}"`
            })
            spy.called.should.be.false()
        }
    })

    it('Create a table with a primary key', async function () {
        const keyed = [{ name: 'id', type: 'bigserial', primaryKey: true }, { name: 'label', type: 'text', nullable: true }]
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'keyed', columns: keyed })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.firstCall.args[3].should.eql(keyed)
    })

    it('Fail to create a table with two columns of the same name', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'twins', columns: [{ name: 'id', type: 'bigint' }, { name: 'label', type: 'text' }, { name: 'id', type: 'text' }] })
        spy.restore()
        response.statusCode.should.equal(400)
        response.json().should.eql({ code: 'invalid_column_name', error: 'Column "id" is defined more than once' })
        spy.called.should.be.false()
    })

    it('Ignores a repeated name on a column that has no type, as that column is never created', async function () {
        const response = await createTable({ name: 'nottwins', columns: [{ name: 'id', type: '' }, { name: 'id', type: 'bigint' }] })
        response.statusCode.should.equal(201)
    })

    it('Fail to create a table with more than one primary key column', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'twokeys', columns: [{ name: 'a', type: 'bigint', primaryKey: true }, { name: 'b', type: 'bigint', primaryKey: true }] })
        spy.restore()
        response.statusCode.should.equal(400)
        response.json().should.eql({ code: 'invalid_primary_key', error: 'Only one primary key column is supported when creating a table for now' })
        spy.called.should.be.false()
    })

    it('Fail to create a table whose primary key column allows null', async function () {
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'nullkey', columns: [{ name: 'id', type: 'bigint', primaryKey: true, nullable: true }] })
        spy.restore()
        response.statusCode.should.equal(400)
        response.json().should.eql({ code: 'invalid_primary_key', error: 'Primary key column "id" cannot allow null' })
        spy.called.should.be.false()
    })

    it('Ignores the primary key of a column that has no type, as that column is never created', async function () {
        const columns = [
            { name: 'dropped', type: '', primaryKey: true, nullable: true },
            { name: 'id', type: 'bigint', primaryKey: true }
        ]
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({ name: 'typelesskey', columns })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.firstCall.args[3].should.eql(columns)
    })

    it('Create a table with numeric defaults the driver can already use', async function () {
        // parseInt/parseFloat accept a leading number, so these work today and must keep working
        const spy = sinon.spy(app.tables, 'createTable')
        const response = await createTable({
            name: 'numericdefaults',
            columns: [
                { name: 'count', type: 'bigint', default: '12abc' },
                { name: 'big', type: 'bigint', default: '9007199254740993' },
                { name: 'ratio', type: 'real', default: '1.5' }
            ]
        })
        spy.restore()
        response.statusCode.should.equal(201)
        spy.calledOnce.should.be.true()
    })

    it('Fail to create a table with a date default Postgres rejects, naming the column', async function () {
        const messages = [
            'invalid input syntax for type date: "not-a-date"',
            'date/time field value out of range: "not-a-date"'
        ]
        for (const message of messages) {
            const stub = sinon.stub(app.tables, 'createTable').rejects(new Error(`Failed to create table baddate for team ${TestObjects.team.hashid}: ${message}`))
            const response = await createTable({
                name: 'baddate',
                columns: [
                    { name: 'id', type: 'bigserial' },
                    { name: 'created', type: 'date', default: 'not-a-date' }
                ]
            })
            stub.restore()
            response.statusCode.should.equal(400)
            response.json().should.eql({
                code: 'invalid_column_default',
                error: 'Invalid default value "not-a-date" for date column "created"'
            })
        }
    })

    it('Keeps the generic error when a driver failure is not about a column default', async function () {
        const stub = sinon.stub(app.tables, 'createTable').rejects(new Error('Failed to create table other: connection refused'))
        const response = await createTable({ name: 'other', columns })
        stub.restore()
        response.statusCode.should.equal(500)
        response.json().should.have.property('error', 'Failed to create table')
    })

    it('Create a table with an empty columns list', async function () {
        const response = await createTable({ name: 'emptycolumns', columns: [] })
        response.statusCode.should.equal(201)
    })

    it('Fail to create a table with an unsupported column type', async function () {
        const stub = sinon.stub(app.tables, 'createTable').rejects(new Error('Unsupported column type'))
        const response = await createTable({ name: 'badtype', columns: [{ name: 'id', type: 'uuid', nullable: false }] })
        stub.restore()
        response.statusCode.should.equal(400)
        response.json().should.have.property('code', 'invalid_column_type')
        response.json().error.should.containEql('bigserial')
    })

    it('Does not advertise generated or maxLength for the columns of a new table', async function () {
        const spec = app.swagger()
        const resolve = schema => {
            if (schema?.$ref) {
                return resolve(spec.components.schemas[schema.$ref.split('/').pop()])
            }
            if (schema?.allOf) {
                return Object.assign({}, ...schema.allOf.map(resolve))
            }
            return schema
        }
        const body = resolve(spec.paths['/api/v1/teams/{teamId}/databases/{databaseId}/tables'].post.requestBody.content['application/json'].schema)
        const column = resolve(resolve(body.properties.columns).items)
        Object.keys(column.properties).should.eql(['name', 'type', 'nullable', 'default', 'primaryKey'])
    })

    it('Still accepts columns that carry generated and maxLength, such as a copied table schema', async function () {
        const response = await createTable({ name: 'copiedschema', columns: [{ name: 'c', type: 'text', nullable: true, default: null, generated: false, maxLength: null }] })
        response.statusCode.should.equal(201)
    })

    it('Get details for a table', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}/tables/table1`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
        const columns = response.json()
        columns.should.be.an.Array().and.have.length(2)
        columns[0].should.have.property('name', 'id')
        columns[0].should.have.property('type', 'integer')
        columns[1].should.have.property('name', 'name')
        columns[1].should.have.property('type', 'text')
    })

    async function getTableData (query = '') {
        const db = await app.db.models.Table.byTeamId(TestObjects.team.id)
        return app.inject({
            method: 'GET',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db[0].hashid}/tables/table1/data/public${query}`,
            cookies: { sid: TestObjects.tokens.bob }
        })
    }

    it('Get table data returns the first page with the total row count and page details', async function () {
        const response = await getTableData()
        response.statusCode.should.equal(200)
        const body = response.json()
        body.should.have.property('count', 2)
        body.should.have.property('capped', false)
        body.rows.should.eql([{ id: 1, name: 'Row 1' }, { id: 2, name: 'Row 2' }])
        body.meta.should.eql({ page: 1, pageSize: 10, total: 2, pageCount: 1 })
    })

    it('Get table data returns the requested page at the requested page size', async function () {
        const response = await getTableData('?page=2&limit=1')
        response.statusCode.should.equal(200)
        const body = response.json()
        body.should.have.property('count', 2)
        body.rows.should.eql([{ id: 2, name: 'Row 2' }])
        body.meta.should.eql({ page: 2, pageSize: 1, total: 2, pageCount: 2 })
    })

    it('Get table data rejects a page below 1', async function () {
        const response = await getTableData('?page=0')
        response.statusCode.should.equal(400)
    })

    it('Get table data sorts the rows by a column, in the direction asked for', async function () {
        const descending = await getTableData('?sort=name&dir=desc')
        descending.statusCode.should.equal(200)
        descending.json().rows.should.eql([{ id: 2, name: 'Row 2' }, { id: 1, name: 'Row 1' }])

        const ascending = await getTableData('?sort=name')
        ascending.json().rows.should.eql([{ id: 1, name: 'Row 1' }, { id: 2, name: 'Row 2' }])
    })

    it('Get table data sorts the whole table, not only the page asked for', async function () {
        const response = await getTableData('?sort=id&dir=desc&page=2&limit=1')
        response.json().rows.should.eql([{ id: 1, name: 'Row 1' }])
    })

    it('Get table data returns 404 for a table that does not exist', async function () {
        const missing = Object.assign(new Error('Table not found'), { statusCode: 404, code: 'table_not_found' })
        const stub = sinon.stub(app.tables, 'getTableData').rejects(missing)
        const response = await getTableData('')
        stub.restore()
        response.statusCode.should.equal(404)
        response.json().should.eql({ code: 'table_not_found', error: 'Table not found' })
    })

    it('Get table data rejects a sort by a column the table does not have', async function () {
        const response = await getTableData('?sort=nope')
        response.statusCode.should.equal(400)
        response.json().should.have.property('code', 'invalid_sort')
        response.json().error.should.containEql('nope')
    })

    it('Get table data rejects a direction that is neither asc nor desc', async function () {
        const response = await getTableData('?sort=name&dir=sideways')
        response.statusCode.should.equal(400)
    })

    describe('Delete a table', function () {
        let db
        const drop = (name, schema) => app.inject({
            method: 'DELETE',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}/tables/${name}${schema ? '/' + schema : ''}`,
            cookies: { sid: TestObjects.tokens.bob }
        })

        before(async function () {
            const created = await app.inject({
                method: 'POST',
                url: `/api/v1/teams/${TestObjects.team.hashid}/databases`,
                cookies: { sid: TestObjects.tokens.bob },
                payload: { }
            })
            db = { hashid: created.json().id }
        })

        beforeEach(function () {
            sinon.stub(app.tables, 'getTables').resolves({
                tables: [
                    { name: 'dup', schema: 'public' },
                    { name: 'dup', schema: 's2' },
                    { name: 'solo', schema: 'public' }
                ]
            })
            sinon.stub(app.tables, 'dropTable').resolves()
        })

        afterEach(function () {
            sinon.restore()
        })

        it('Returns 400 schema_required when the name exists in several schemas and no schema is given', async function () {
            const response = await drop('dup')
            response.statusCode.should.equal(400)
            response.json().should.have.property('code', 'schema_required')
            response.json().error.should.match(/public, s2/)
            app.tables.dropTable.called.should.be.false()
        })

        it('Drops the table when the schema disambiguates', async function () {
            const response = await drop('dup', 's2')
            response.statusCode.should.equal(204)
            app.tables.dropTable.calledOnce.should.be.true()
            app.tables.dropTable.firstCall.args[3].should.equal('s2')
        })

        it('Drops a uniquely named table without a schema', async function () {
            const response = await drop('solo')
            response.statusCode.should.equal(204)
        })

        it('Returns 404 table_not_found when nothing matches', async function () {
            const response = await drop('missing')
            response.statusCode.should.equal(404)
            response.json().should.have.property('code', 'table_not_found')
        })
    })

    it('Fail to delete database without permission', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'DELETE',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}`,
            cookies: { sid: TestObjects.tokens.dave }
        })
        response.statusCode.should.equal(403)
    })

    it('Fail to delete database when the driver fails, without auditing or removing it', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const stub = sinon.stub(app.tables, 'destroyDatabase').rejects(new Error('database is being accessed by other users'))
        let response
        try {
            response = await app.inject({
                method: 'DELETE',
                url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}`,
                cookies: { sid: TestObjects.tokens.bob }
            })
        } finally {
            stub.restore()
        }
        response.statusCode.should.equal(500)
        response.json().should.have.property('code', 'unexpected_error')
        const logs = await app.db.models.AuditLog.findAll({ where: { event: 'team.database.deleted' } })
        logs.should.have.length(0)
        const remaining = await app.db.models.Table.byTeamId(TestObjects.team.id)
        remaining.should.have.length(1)
    })

    it('Delete Team database', async function () {
        const db = (await app.db.models.Table.byTeamId(TestObjects.team.id))[0]
        const response = await app.inject({
            method: 'DELETE',
            url: `/api/v1/teams/${TestObjects.team.hashid}/databases/${db.hashid}`,
            cookies: { sid: TestObjects.tokens.bob }
        })
        response.statusCode.should.equal(200)
    })
})
