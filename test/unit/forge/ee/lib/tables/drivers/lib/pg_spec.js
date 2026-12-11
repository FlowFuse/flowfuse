/// <reference types="should" />
const pg = require('pg')
const should = require('should')
const sinon = require('sinon')

const pgLib = require('../../../../../../../../forge/ee/lib/tables/drivers/lib/pg.js')

const { newClient, tableDataTypes } = pgLib

describe('Tables: helper lib for pg', function () {
    afterEach(function () {
        sinon.restore()
        sinon.resetHistory()
        if (pg.Client.restore) {
            pg.Client.restore()
        }
    })
    it('should create a new pg Client with correct options', function () {
        const mockPostgresClient = {
            Client: sinon.stub().callsFake((options) => {
                const client = {
                    _mock: true,
                    connect: sinon.stub().resolves(),
                    query: sinon.stub().resolves({ rows: [] }),
                    end: sinon.stub().resolves()
                }
                return client
            })
        }
        sinon.stub(pg, 'Client').callsFake(mockPostgresClient.Client)
        const options = {
            host: 'localhost',
            port: 5432,
            ssl: true,
            user: 'testuser',
            password: 'testpass',
            database: 'testdb',
            extra: 'value' // test extra option passthrough
        }
        const client = newClient(options)
        should.exist(client)
        client.should.have.property('_mock', true)
        client.connect.should.be.a.Function()
        client.query.should.be.a.Function()
        client.end.should.be.a.Function()

        mockPostgresClient.Client.calledOnce.should.be.true()
        const calledWith = mockPostgresClient.Client.firstCall.args[0]
        calledWith.should.have.property('host', 'localhost')
        calledWith.should.have.property('port', 5432)
        calledWith.should.have.property('ssl', true)
        calledWith.should.have.property('user', 'testuser')
        calledWith.should.have.property('password', 'testpass')
        calledWith.should.have.property('database', 'testdb')
        calledWith.should.have.property('extra', 'value')
    })

    describe('tableDataTypes', function () {
        // parses a value the way the client would for a column of the given type OID
        const parse = (oid, value) => tableDataTypes.getTypeParser(oid, 'text')(value)

        it('should keep a date as the date that is stored', function () {
            parse(1082, '2025-08-01').should.equal('2025-08-01')
        })
        it('should keep a timestamp without a time zone as it is stored', function () {
            parse(1114, '2025-08-01 11:20:05.290019').should.equal('2025-08-01 11:20:05.290019')
        })
        it('should keep intervals, points and circles as readable text', function () {
            parse(1186, '2 days 03:00:00').should.equal('2 days 03:00:00')
            parse(600, '(1,1)').should.equal('(1,1)')
            parse(718, '<(1,1),2>').should.equal('<(1,1),2>')
        })
        it('should keep floats as numbers, and NaN and Infinity as text rather than null', function () {
            parse(701, '3.1415').should.equal(3.1415)
            parse(700, '1.5').should.equal(1.5)
            parse(701, 'NaN').should.equal('NaN')
            parse(701, 'Infinity').should.equal('Infinity')
            parse(700, '-Infinity').should.equal('-Infinity')
            JSON.parse(JSON.stringify({ value: parse(701, 'NaN') })).should.eql({ value: 'NaN' })
        })
        it('should send binary data as its size and a preview of its first bytes', function () {
            parse(17, '\\xdeadbeef').should.eql({ bytes: 4, hex: 'deadbeef' })
            parse(17, '\\x').should.eql({ bytes: 0, hex: '' })
            const long = parse(17, '\\x' + 'ab'.repeat(400))
            long.should.eql({ bytes: 400, hex: 'ab'.repeat(32) })
        })
        it('should treat the items of an array the same way', function () {
            parse(1182, '{2025-08-01,2025-08-02}').should.eql(['2025-08-01', '2025-08-02'])
            parse(1115, '{NULL,"2026-01-01 10:00:00"}').should.eql([null, '2026-01-01 10:00:00'])
            parse(1022, '{NaN,1.5}').should.eql(['NaN', 1.5])
            parse(1001, '{"\\\\xdead"}').should.eql([{ bytes: 2, hex: 'dead' }])
        })
        it('should keep the items of a numeric array as exact as a single numeric value', function () {
            parse(1700, '12345678901234567890.123').should.equal('12345678901234567890.123')
            parse(1231, '{12345678901234567890.123,NaN,NULL}').should.eql(['12345678901234567890.123', 'NaN', null])
        })
        it('should keep a timestamp with a time zone holding infinity as text rather than null', function () {
            parse(1184, 'infinity').should.equal('infinity')
            parse(1184, '-infinity').should.equal('-infinity')
            const [infinity, moment] = parse(1185, '{infinity,"2025-08-01 11:20:05+00"}')
            infinity.should.equal('infinity')
            moment.toISOString().should.equal('2025-08-01T11:20:05.000Z')
            JSON.parse(JSON.stringify({ value: parse(1184, 'infinity') })).should.eql({ value: 'infinity' })
        })
        it('should keep JSON as the text that is stored', function () {
            parse(114, '{"b": 1,  "a": 2}').should.equal('{"b": 1,  "a": 2}') // json
            parse(3802, '{"a": 12345678901234567890}').should.equal('{"a": 12345678901234567890}') // jsonb
            parse(199, '{"{\\"a\\": 1}",NULL}').should.eql(['{"a": 1}', null]) // json[]
        })
        it('should tell a JSON null apart from a cell with no value', function () {
            parse(3802, 'null').should.equal('null')
            parse(114, 'null').should.equal('null')
        })
        it('should leave every other type to the default parser', function () {
            parse(23, '42').should.equal(42) // int4
            parse(16, 't').should.equal(true) // bool
            parse(20, '9223372036854775807').should.equal('9223372036854775807') // int8
            parse(1184, '2025-08-01 11:20:05.29+00').toISOString().should.equal('2025-08-01T11:20:05.290Z') // timestamptz
        })
    })

    describe('getTableDataPage', function () {
        // a client that answers each kind of query the page needs and keeps what it was asked
        function fakeClient ({ primaryKey = ['id'], columns = ['id', 'name'], rowsError = null, countError = null, exists = true, total = 57 } = {}) {
            const queries = []
            return {
                queries,
                rowsQuery: () => queries.find(query => query.text.startsWith('SELECT *')),
                query: async (text, values) => {
                    queries.push({ text, values })
                    if (text.includes('indisprimary')) {
                        return { rows: primaryKey.map(attname => ({ attname })) }
                    }
                    if (text.includes('attname = $2')) {
                        return { rows: columns.includes(values[1]) ? [{}] : [] }
                    }
                    if (text.includes('pg_class')) {
                        return { rows: exists ? [{}] : [] }
                    }
                    if (text.includes('count(*)')) {
                        if (countError) {
                            throw countError
                        }
                        return { rows: [{ total: String(total) }] }
                    }
                    if (rowsError) {
                        throw rowsError
                    }
                    return { rows: [{ id: 1 }] }
                }
            }
        }

        it('should escape the names of the table and its schema in every query', async function () {
            const client = fakeClient()
            await pgLib.getTableDataPage(client, { schema: 'odd "schema"', tableName: 'odd "table"; --' }, { sort: 'name' })
            const escaped = '"odd ""schema"""."odd ""table""; --"'
            const [primaryKeyQuery, columnQuery, countQuery, rowsQuery] = client.queries
            primaryKeyQuery.values.should.eql([escaped])
            columnQuery.values.should.eql([escaped, 'name'])
            countQuery.text.should.equal(`SELECT count(*) AS total FROM (SELECT 1 FROM ${escaped} LIMIT $1) AS counted`)
            rowsQuery.text.should.equal(`SELECT * FROM ${escaped} ORDER BY "name" ASC, "id" LIMIT $1 OFFSET $2`)
        })

        it('should escape the names of a table with no primary key, read in the order it is stored', async function () {
            const client = fakeClient({ primaryKey: [] })
            await pgLib.getTableDataPage(client, { schema: 'odd "schema"', tableName: 'odd "table"; --' }, {})
            client.rowsQuery().text.should.equal('SELECT * FROM "odd ""schema"""."odd ""table""; --" LIMIT $1 OFFSET $2')
        })

        it('should leave the schema out of the name of a table that comes without one', async function () {
            const client = fakeClient()
            await pgLib.getTableDataPage(client, { tableName: 't' }, {})
            client.rowsQuery().text.should.equal('SELECT * FROM "t" ORDER BY "id" LIMIT $1 OFFSET $2')
        })

        it('should order by the primary key when no sort is asked for', async function () {
            const client = fakeClient()
            const page = await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { page: 2, limit: 25 })
            client.rowsQuery().text.should.equal('SELECT * FROM "public"."t" ORDER BY "id" LIMIT $1 OFFSET $2')
            client.rowsQuery().values.should.eql([25, 25])
            page.meta.should.eql({ page: 2, pageSize: 25, total: 57, pageCount: 3 })
        })

        it('should sort by the column asked for, ascending by default, keeping the primary key behind it', async function () {
            const client = fakeClient()
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' })
            client.rowsQuery().text.should.containEql('ORDER BY "name" ASC, "id" LIMIT')
        })

        it('should sort descending when asked to', async function () {
            const client = fakeClient()
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name', dir: 'desc' })
            client.rowsQuery().text.should.containEql('ORDER BY "name" DESC, "id" LIMIT')
        })

        it('should keep the row position behind the sort on a table with no primary key', async function () {
            const client = fakeClient({ primaryKey: [] })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' })
            client.rowsQuery().text.should.containEql('ORDER BY "name" ASC, ctid LIMIT')
        })

        it('should quote the column name, whatever is in it', async function () {
            const client = fakeClient({ columns: ['odd "name"; --'] })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'odd "name"; --' })
            client.rowsQuery().text.should.containEql('ORDER BY "odd ""name""; --" ASC, "id" LIMIT')
        })

        it('should refuse to sort by a column the table does not have, before reading any rows', async function () {
            const client = fakeClient()
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'nope' }).should.be.rejectedWith({ statusCode: 400, code: 'invalid_sort', message: /nope/ })
            should(client.rowsQuery()).be.undefined()
        })

        it('should say so when the column holds values that cannot be put in order', async function () {
            const noOrder = Object.assign(new Error('could not identify an ordering operator for type json'), { code: '42883' })
            const client = fakeClient({ columns: ['details'], rowsError: noOrder })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'details' }).should.be.rejectedWith({ statusCode: 400, code: 'invalid_sort', message: /details/ })
        })

        it('should name the primary key columns of the table', async function () {
            const page = await pgLib.getTableDataPage(fakeClient({ primaryKey: ['line', 'machine'] }), { schema: 'public', tableName: 't' }, {})
            page.primaryKey.should.eql(['line', 'machine'])
            const keyless = await pgLib.getTableDataPage(fakeClient({ primaryKey: [] }), { schema: 'public', tableName: 't' }, {})
            keyless.primaryKey.should.eql([])
        })

        describe('a table with more rows than are counted', function () {
            it('should sort by the first column of the primary key, either way', async function () {
                const client = fakeClient({ total: 10001, primaryKey: ['id', 'name'] })
                const page = await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'id', dir: 'desc' })
                page.capped.should.be.true()
                client.rowsQuery().text.should.containEql('ORDER BY "id" DESC, "id", "name" LIMIT')
            })

            it('should reject a sort by any other column without reading the rows', async function () {
                const client = fakeClient({ total: 10001, primaryKey: ['id', 'name'] })
                await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' }).should.be.rejectedWith({ statusCode: 400, code: 'invalid_sort', message: /too many rows/ })
                should(client.rowsQuery()).be.undefined()
            })

            it('should reject every sort when the table has no primary key', async function () {
                const client = fakeClient({ total: 10001, primaryKey: [] })
                await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'id' }).should.be.rejectedWith({ code: 'invalid_sort' })
            })

            it('should still sort a table of exactly as many rows as are counted by any column', async function () {
                const client = fakeClient({ total: 10000 })
                await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' })
                client.rowsQuery().text.should.containEql('ORDER BY "name" ASC, "id" LIMIT')
            })
        })

        it('should say so when the table does not exist', async function () {
            const missing = Object.assign(new Error('relation "public.t" does not exist'), { code: '42P01' })
            const client = fakeClient({ countError: missing, exists: false })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' })
                .should.be.rejectedWith({ statusCode: 404, code: 'table_not_found', message: 'Table not found' })
        })

        it('should not call a table missing when it is something the table reads from that is gone', async function () {
            const missing = Object.assign(new Error('relation "public.gone" does not exist'), { code: '42P01' })
            const client = fakeClient({ rowsError: missing })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' }).should.be.rejectedWith(missing)
        })

        it('should pass on any other database error as it is', async function () {
            const broken = Object.assign(new Error('connection lost'), { code: '08006' })
            const client = fakeClient({ rowsError: broken })
            await pgLib.getTableDataPage(client, { schema: 'public', tableName: 't' }, { sort: 'name' }).should.be.rejectedWith(broken)
        })
    })

    describe('createTableQuery', function () {
        const table = { schema: 'public', tableName: 't' }

        it('should leave a table without a primary key when no column is marked', function () {
            pgLib.createTableQuery(table, [{ name: 'id', type: 'bigserial' }, { name: 'label', type: 'text', nullable: true }])
                .should.equal('CREATE TABLE IF NOT EXISTS "public"."t" (\n"id" bigserial NOT NULL ,\n"label" text  \n)')
        })

        it('should make the marked column the primary key', function () {
            pgLib.createTableQuery(table, [{ name: 'id', type: 'bigserial', primaryKey: true }, { name: 'label', type: 'text', default: 'none' }])
                .should.equal('CREATE TABLE IF NOT EXISTS "public"."t" (\n"id" bigserial NOT NULL ,\n"label" text NOT NULL DEFAULT \'none\',\nPRIMARY KEY ("id")\n)')
        })

        it('should escape the name of the primary key column', function () {
            pgLib.createTableQuery(table, [{ name: 'my "id"', type: 'bigint', primaryKey: true }])
                .should.equal('CREATE TABLE IF NOT EXISTS "public"."t" (\n"my ""id""" bigint NOT NULL ,\nPRIMARY KEY ("my ""id""")\n)')
        })

        it('should leave out a column with no name or type, and its primary key with it', function () {
            pgLib.createTableQuery(table, [{ name: 'id', type: 'bigint', default: '1' }, { name: '', type: 'bigint', primaryKey: true }])
                .should.equal('CREATE TABLE IF NOT EXISTS "public"."t" (\n"id" bigint NOT NULL DEFAULT 1\n)')
        })

        it('should create a table with no columns', function () {
            pgLib.createTableQuery(table, []).should.equal('CREATE TABLE IF NOT EXISTS "public"."t" (\n)')
        })

        it('should refuse a type tables cannot be created with', function () {
            should(() => pgLib.createTableQuery(table, [{ name: 'c', type: 'varchar' }])).throw('Unsupported column type')
        })
    })
})
