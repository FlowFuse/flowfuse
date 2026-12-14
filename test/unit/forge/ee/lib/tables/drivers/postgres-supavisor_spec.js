const axios = require('axios')
const pg = require('pg')
/// <reference types="should" />
const should = require('should')
const sinon = require('sinon')

const libPg = require('../../../../../../../forge/ee/lib/tables/drivers/lib/pg.js')
const driver = require('../../../../../../../forge/ee/lib/tables/drivers/postgres-supavisor.js')

describe('Tables: Postgres Supavisor Driver', function () {
    let app
    const options = { backend: { supavisorHost: 'db1', host: 'localhost', port: 5432, database: 'postgres', ssl: true }, supavisor: { domain: 'db.local', port: 5433, ssl: false, url: 'http://db.local:5433' } }
    /**
     * @type {Object.<string, import('pg').Client>}
     */
    let pgClients = {}

    beforeEach(function () {
        app = {
            log: {
                error: sinon.stub(),
                warn: sinon.stub(),
                info: sinon.stub(),
                debug: sinon.stub()
            },
            db: {
                models: {
                    Table: {
                        byTeamId: sinon.stub(),
                        byId: sinon.stub(),
                        create: sinon.stub()
                    }
                }
            }
        }

        // Reset mocks before each test
        sinon.resetHistory()

        sinon.stub(pg, 'Client').callsFake((opts) => {
            const key = opts.database || `${opts.host}:${opts.port}`
            pgClients[key] = pgClients[key] || {
                connect: sinon.stub().resolves(),
                on: sinon.stub(),
                end: sinon.stub().resolves(),
                query: sinon.stub().resolves({ rows: [] })
            }
            return pgClients[key]
        })
    })
    afterEach(function () {
        sinon.restore()
        pgClients = {}
        if (pg.Client.restore) {
            pg.Client.restore()
        }
        pgClients = {}
        if (axios.get.restore) {
            axios.get.restore()
        }
        if (axios.post.restore) {
            axios.post.restore()
        }
        if (axios.put.restore) {
            axios.put.restore()
        }
        if (axios.delete.restore) {
            axios.delete.restore()
        }
    })

    describe('init', function () {
        it('should throw if no database options provided', async function () {
            await driver.init(app, {}).should.be.rejectedWith('Postgres Supavisor driver requires backend options to be provided')
        })
        it('should connect admin client and log info', async function () {
            await driver.init(app, options)
            driver._adminClient.connect.calledOnce.should.be.true()
            app.log.info.calledWith('Postgres Supavisor driver initialized').should.be.true()
        })
        it('should log error if connect fails', async function () {
            // driver._adminClient.connect.rejects(new Error('fail'))
            // override the connect method to simulate failure
            pg.Client.restore()
            sinon.stub(pg, 'Client').callsFake((pg, opts) => {
                return {
                    connect: sinon.stub().rejects(new Error('fail')),
                    on: sinon.stub(),
                    end: sinon.stub().resolves(),
                    query: sinon.stub().resolves({ rows: [] })
                }
            })
            await driver.init(app, options)
            app.log.error.calledWithMatch('Failed to connect to Postgres:').should.be.true()
        })
    })

    describe('shutdown', function () {
        it('should end admin client and log info', async function () {
            await driver.init(app, options)
            await driver.shutdown()
            driver._adminClient.end.calledOnce.should.be.true()
            app.log.info.calledWith('Shutting down Postgres Supavisor driver').should.be.true()
        })
        it('should log debug if end fails', async function () {
            await driver.init(app, options)
            driver._adminClient.end.rejects(new Error('fail'))
            await driver.shutdown()
            app.log.debug.calledWithMatch('Error shutting down Postgres Supavisor driver:').should.be.true()
        })
    })

    describe('getDatabases', function () {
        it('should return tables for team', async function () {
            const tables = [{ id: 1 }]
            app.db.models.Table.byTeamId.resolves(tables)
            await driver.init(app, options)
            const result = await driver.getDatabases({ id: 1 })
            result.should.eql(tables)
        })
        it('should return empty array if no tables', async function () {
            app.db.models.Table.byTeamId.resolves([])
            await driver.init(app, options)
            const result = await driver.getDatabases({ id: 1 })
            result.should.eql([])
        })
    })

    describe('getDatabase', function () {
        it('should return table if found', async function () {
            const table = { id: 1 }
            app.db.models.Table.byId.resolves(table)
            await driver.init(app, options)
            const result = await driver.getDatabase({ id: 1 }, 1)
            result.should.eql(table)
        })
        it('should throw if not found', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.getDatabase({ id: 1, hashid: 't1' }, 2).should.be.rejectedWith('Database 2 for team t1 does not exist')
        })
    })

    describe('createDatabase', function () {
        it('should create a new table with correct options', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const name = 't1'
            app.db.models.Table.create.resolves({ id: 1, name })
            // Mock axios to resolve successfully with a 201 status
            sinon.stub(axios, 'put').resolves({ status: 201, data: { success: true } })

            await driver.init(app, options)
            const result = await driver.createDatabase(team, name)
            result.should.have.property('id', 1)
            result.should.have.property('name', name)

            // adminClient.query() should be called with correct DDL
            driver._adminClient.query.calledWithMatch('SELECT datname FROM pg_database WHERE datistemplate = false AND datname = $1', [team.hashid]).should.be.true()
            driver._adminClient.query.calledWithMatch(`CREATE DATABASE "${team.hashid}"`).should.be.true()
            driver._adminClient.query.calledWithMatch(`REVOKE connect ON DATABASE "${team.hashid}" FROM PUBLIC;`).should.be.true()

            // teamClient.connect() should be called and the DDL executed followed by end
            const client = pgClients[team.hashid] // Use the team hashid as key
            client.connect.calledOnce.should.be.true()
            client.query.calledWithMatch(`CREATE ROLE "${team.hashid}-role" WITH LOGIN`).should.be.true()
            client.query.calledWithMatch(`GRANT CONNECT ON DATABASE "${team.hashid}" TO "${team.hashid}-role"`).should.be.true()
            client.query.calledWithMatch(`GRANT ALL PRIVILEGES ON DATABASE "${team.hashid}" TO "${team.hashid}-role"`).should.be.true()
            client.query.calledWithMatch(`GRANT CREATE ON SCHEMA public TO "${team.hashid}-role"`).should.be.true()
            client.query.calledWithMatch(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "${team.hashid}-role"`).should.be.true()
            client.query.calledWithMatch(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "${team.hashid}-role"`).should.be.true()
            client.query.calledWithMatch(`CREATE USER "${team.hashid}" WITH PASSWORD`).should.be.true()
            client.query.calledWithMatch(`GRANT "${team.hashid}-role" TO "${team.hashid}"`).should.be.true()
            client.end.calledOnce.should.be.true()

            // this._app.log.info(`Database created for team ${team.hashid}`)
            app.log.info.calledWith(`Database created for team ${team.hashid}`).should.be.true()

            // Ensure the table was created with correct properties
            app.db.models.Table.create.calledOnce.should.be.true()
            app.db.models.Table.create.firstCall.args[0].should.have.property('TeamId', team.id)
            app.db.models.Table.create.firstCall.args[0].should.have.property('name', name)

            app.db.models.Table.create.firstCall.args[0].should.have.property('credentials') // values from supavisor options and team
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('host', 'db.local') // value from options.supavisor.domain
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('port', 5433)
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('ssl', false)
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('database', team.hashid)
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('user', `${team.hashid}.${team.hashid}`)
            app.db.models.Table.create.firstCall.args[0].credentials.should.have.property('password').and.have.length(16) // Ensure password is generated

            app.db.models.Table.create.firstCall.args[0].should.have.property('meta') // values from backend options
            app.db.models.Table.create.firstCall.args[0].meta.should.have.property('host', 'localhost')
            app.db.models.Table.create.firstCall.args[0].meta.should.have.property('port', 5432)
            app.db.models.Table.create.firstCall.args[0].meta.should.have.property('ssl', true)
            app.db.models.Table.create.firstCall.args[0].meta.should.have.property('database', 'postgres')
        })

        it('should throw if database already exists', async function () {
            app.db.models.Table.byTeamId.resolves([{ id: 1 }])
            await driver.init(app, options)
            await driver.createDatabase({ id: 1 }, 'existingdb').should.be.rejectedWith('Database already exists')
        })

        it('should throw if datname already exists', async function () {
            await driver.init(app, options)
            driver._adminClient.query.withArgs('SELECT datname FROM pg_database WHERE datistemplate = false AND datname = $1', ['existingdb']).callsFake(() => {
                return Promise.resolve({ rows: [{ datname: 'existingdb' }] })
            })
            await driver.createDatabase({ id: 1, hashid: 'existingdb' }, 'existingdb').should.be.rejectedWith('Database already exists')
        })

        it('should rethrow and clean up when the tenant creation fails', async function () {
            const team = { id: 1, hashid: 't1hash' }
            sinon.stub(axios, 'put').rejects(new Error('Request failed with status code 500'))
            sinon.stub(axios, 'delete').resolves({ status: 200 })
            await driver.init(app, options)
            await driver.createDatabase(team, 't1').should.be.rejectedWith('Request failed with status code 500')
            axios.delete.calledWithMatch(`http://db.local:5433/api/tenants/${team.hashid}`).should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP DATABASE IF EXISTS "${team.hashid}"`).should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP USER IF EXISTS "${team.hashid}"`).should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP ROLE IF EXISTS "${team.hashid}-role"`).should.be.true()
            app.db.models.Table.create.called.should.be.false()
        })

        it('should rethrow and clean up when the tenant response is not a 201', async function () {
            const team = { id: 1, hashid: 't1hash' }
            sinon.stub(axios, 'put').resolves({ status: 200, statusText: 'OK' })
            sinon.stub(axios, 'delete').resolves({ status: 200 })
            await driver.init(app, options)
            await driver.createDatabase(team, 't1').should.be.rejectedWith('Failed to create database for team t1hash: OK')
            driver._adminClient.query.calledWithMatch(`DROP DATABASE IF EXISTS "${team.hashid}"`).should.be.true()
        })

        it('should clean up when creating the Table record fails', async function () {
            const team = { id: 1, hashid: 't1hash' }
            app.db.models.Table.create.rejects(new Error('db down'))
            sinon.stub(axios, 'put').resolves({ status: 201 })
            sinon.stub(axios, 'delete').resolves({ status: 200 })
            await driver.init(app, options)
            await driver.createDatabase(team, 't1').should.be.rejectedWith('db down')
            axios.delete.calledOnce.should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP DATABASE IF EXISTS "${team.hashid}"`).should.be.true()
        })

        it('should still drop the database when the tenant cleanup fails', async function () {
            const team = { id: 1, hashid: 't1hash' }
            sinon.stub(axios, 'put').rejects(new Error('put failed'))
            sinon.stub(axios, 'delete').rejects(new Error('delete failed'))
            await driver.init(app, options)
            await driver.createDatabase(team, 't1').should.be.rejectedWith('put failed')
            app.log.warn.calledWithMatch('Failed to clean up tenant').should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP DATABASE IF EXISTS "${team.hashid}"`).should.be.true()
        })

        it('should not clean up when CREATE DATABASE itself fails', async function () {
            const team = { id: 1, hashid: 't1hash' }
            sinon.stub(axios, 'delete').resolves({ status: 200 })
            await driver.init(app, options)
            driver._adminClient.query.withArgs(`CREATE DATABASE "${team.hashid}"`).rejects(new Error('already being created'))
            await driver.createDatabase(team, 't1').should.be.rejectedWith('already being created')
            axios.delete.called.should.be.false()
            driver._adminClient.query.calledWithMatch('DROP').should.be.false()
        })

        it('should not clean up when the database already exists', async function () {
            sinon.stub(axios, 'delete').resolves({ status: 200 })
            await driver.init(app, options)
            driver._adminClient.query.withArgs('SELECT datname FROM pg_database WHERE datistemplate = false AND datname = $1', ['existingdb']).resolves({ rows: [{ datname: 'existingdb' }] })
            await driver.createDatabase({ id: 1, hashid: 'existingdb' }, 'existingdb').should.be.rejectedWith('Database already exists')
            axios.delete.called.should.be.false()
            driver._adminClient.query.calledWithMatch('DROP').should.be.false()
        })
    })

    describe('destroyDatabase', function () {
        it('should destroy database, user, and role if db exists', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { destroy: sinon.stub().resolves() }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            sinon.stub(axios, 'delete').resolves({ status: 200, data: { success: true } })
            await driver.destroyDatabase(team, 1)
            // Verify axios call to Supavisor
            axios.delete.calledWithMatch(`http://db.local:5433/api/tenants/${team.hashid}`).should.be.true()
            // Verify adminClient queries
            driver._adminClient.query.calledWithMatch(`DROP DATABASE IF EXISTS "${team.hashid}"`).should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP USER IF EXISTS "${team.hashid}"`).should.be.true()
            driver._adminClient.query.calledWithMatch(`DROP ROLE IF EXISTS "${team.hashid}-role"`).should.be.true()
            dbObj.destroy.calledOnce.should.be.true()
        })
        it('should propagate a drop failure and keep the record', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { destroy: sinon.stub().resolves() }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            sinon.stub(axios, 'delete').resolves({ status: 200, data: { success: true } })
            driver._adminClient.query.withArgs(`DROP DATABASE IF EXISTS "${team.hashid}"`).rejects(new Error('database is being accessed by other users'))
            await driver.destroyDatabase(team, 1).should.be.rejectedWith('database is being accessed by other users')
            dbObj.destroy.called.should.be.false()
        })
        it('should propagate a tenant delete failure and keep the record', async function () {
            const dbObj = { destroy: sinon.stub().resolves() }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const err = new Error('Request failed with status code 500')
            err.response = { status: 500 }
            sinon.stub(axios, 'delete').rejects(err)
            await driver.destroyDatabase({ id: 1, hashid: 't1hash' }, 1).should.be.rejectedWith('Request failed with status code 500')
            dbObj.destroy.called.should.be.false()
        })
        it('should continue when the Supavisor tenant is already gone', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { destroy: sinon.stub().resolves() }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const err = new Error('Request failed with status code 404')
            err.response = { status: 404 }
            sinon.stub(axios, 'delete').rejects(err)
            await driver.destroyDatabase(team, 1)
            dbObj.destroy.calledOnce.should.be.true()
        })
        it('should throw if db does not exist in Table', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.destroyDatabase({ id: 1, hashid: 't1hash' }, 1).should.be.rejectedWith('Database 1 for team t1hash does not exist')
        })
        it('should finish the cleanup on a retry after the database was dropped', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { destroy: sinon.stub().resolves() }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            sinon.stub(axios, 'delete').resolves({ status: 200, data: { success: true } })
            driver._adminClient.query.withArgs(`DROP USER IF EXISTS "${team.hashid}"`).onFirstCall().rejects(new Error('role is in use'))
            await driver.destroyDatabase(team, 1).should.be.rejectedWith('role is in use')
            dbObj.destroy.called.should.be.false()
            await driver.destroyDatabase(team, 1)
            dbObj.destroy.calledOnce.should.be.true()
        })
    })

    describe('getTables', function () {
        it('should return mapped tables if found', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query: sinon.stub().resolves({ rows: [{ tablename: 'foo', schemaname: 'public' }] }),
                end: sinon.stub().resolves()
            }
            const result = await driver.getTables(team, team.hashid)
            result.tables.should.eql([{ name: 'foo', schema: 'public' }])
        })
        it('should return empty array if no tables', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query: sinon.stub().resolves({ rows: [] }),
                end: sinon.stub().resolves()
            }
            const result = await driver.getTables(team, team.hashid)
            result.tables.should.eql([])
        })
        it('should throw if db does not exist', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.getTables({ id: 1, hashid: 't1hash' }, 'dbid').should.be.rejectedWith('Database dbid for team t1hash does not exist')
        })
    })

    describe('getTable', function () {
        it('should return mapped columns, with the primary key marked, if found', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub()
            query.onFirstCall().resolves({ rows: [{ schemaname: 'public' }] })
            query.onSecondCall().resolves({ rows: [{ column_name: 'id', udt_name: 'int4', is_nullable: 'NO', column_default: null, is_generated: 'NEVER' }] })
            query.onThirdCall().resolves({ rows: [{ attname: 'id' }] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            const result = await driver.getTable(team, team.hashid, 'table1')
            result.should.eql([{ name: 'id', type: 'int4', nullable: false, default: null, generated: false, primaryKey: true }])
            query.secondCall.calledWith('SELECT column_name, udt_name, is_nullable, column_default, character_maximum_length, is_generated FROM information_schema.columns WHERE table_name = $1 AND table_schema = $2 ORDER BY table_schema, ordinal_position', ['table1', 'public']).should.be.true()
            query.thirdCall.args[1].should.eql(['"public"."table1"'])
        })
        it('should use the given schemaName without looking it up', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub().resolves({ rows: [] })
            query.onFirstCall().resolves({ rows: [{ column_name: 'id', udt_name: 'int4', is_nullable: 'NO', column_default: null, is_generated: 'NEVER' }] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            const result = await driver.getTable(team, team.hashid, 'table1', 'reports')
            result.should.eql([{ name: 'id', type: 'int4', nullable: false, default: null, generated: false, primaryKey: false }])
            query.calledTwice.should.be.true()
            query.calledWith('SELECT column_name, udt_name, is_nullable, column_default, character_maximum_length, is_generated FROM information_schema.columns WHERE table_name = $1 AND table_schema = $2 ORDER BY table_schema, ordinal_position', ['table1', 'reports']).should.be.true()
        })
        it('should query without a schema qualifier when the table\'s schema cannot be resolved', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub()
            query.onFirstCall().resolves({ rows: [] })
            query.onSecondCall().resolves({ rows: [{ column_name: 'id', udt_name: 'int4', is_nullable: 'NO', column_default: null, is_generated: 'NEVER' }] })
            query.onThirdCall().resolves({ rows: [] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            const result = await driver.getTable(team, team.hashid, 'table1')
            result.should.eql([{ name: 'id', type: 'int4', nullable: false, default: null, generated: false, primaryKey: false }])
            query.secondCall.calledWith('SELECT column_name, udt_name, is_nullable, column_default, character_maximum_length, is_generated FROM information_schema.columns WHERE table_name = $1 ORDER BY table_schema, ordinal_position', ['table1']).should.be.true()
        })
        it('should throw if table is not found', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query: sinon.stub().resolves({ rows: [] }),
                end: sinon.stub().resolves()
            }
            const table = await driver.getTable(team, team.hashid, 'table1')
            should.not.exist(table)
        })
        it('should return no columns for a table that has none', async function () {
            const team = { id: 1, hashid: 't1hash' }
            app.db.models.Table.byId.resolves({ TeamId: 1 })
            await driver.init(app, options)
            const query = sinon.stub().resolves({ rows: [] })
            query.withArgs(sinon.match(/FROM pg_class WHERE oid = to_regclass\(\$1\) AND relkind IN/), ['"public"."empty"']).resolves({ rows: [{}] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            const table = await driver.getTable(team, team.hashid, 'empty', 'public')
            table.should.eql([])
        })
        it('should throw if db does not exist', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.getTable({ id: 1, hashid: 't1hash' }, 'dbid', 'table1').should.be.rejectedWith('Database dbid for team t1hash does not exist')
        })
    })

    describe('getTableData', function () {
        const team = { id: 1, hashid: 't1hash' }
        const pkQuery = sinon.match(/indisprimary/)
        const countQuery = sinon.match(/^SELECT count\(\*\)/)
        const rowsQuery = sinon.match(/^SELECT \* FROM/)

        // stubs the team client with a table of `total` rows, keyed by `primaryKey` columns
        function setup ({ schema = 'public', primaryKey = ['id'], total = 1, rows = [{ id: 1, name: 'foo' }] } = {}) {
            app.db.models.Table.byId.resolves({ TeamId: 1 })
            const query = sinon.stub()
            query.withArgs(sinon.match(/pg_tables/)).resolves({ rows: schema ? [{ schemaname: schema }] : [] })
            query.withArgs(pkQuery).resolves({ rows: primaryKey.map(attname => ({ attname })) })
            query.withArgs(countQuery).resolves({ rows: [{ total: String(total) }] })
            query.withArgs(rowsQuery).resolves({ rows })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            return query
        }

        it('should return the first page ordered by the primary key, with the table total', async function () {
            const query = setup({ total: 42 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 5 })
            result.rows.should.eql([{ id: 1, name: 'foo' }])
            result.count.should.equal(42)
            result.meta.should.eql({ page: 1, pageSize: 5, total: 42, pageCount: 9 })
            query.calledWith(pkQuery, ['"public"."table1"']).should.be.true()
            query.calledWith('SELECT count(*) AS total FROM (SELECT 1 FROM "public"."table1" LIMIT $1) AS counted', [10001]).should.be.true()
            query.calledWith('SELECT * FROM "public"."table1" ORDER BY "id" LIMIT $1 OFFSET $2', [5, 0]).should.be.true()
            pgClients[team.hashid].connect.calledOnce.should.be.true()
            pgClients[team.hashid].end.calledOnce.should.be.true()
        })
        it('should read with the parsers that keep values as they are stored', async function () {
            setup()
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {})
            const clientOptions = pg.Client.args.find(([opts]) => opts.database === team.hashid)[0]
            clientOptions.should.have.property('types', libPg.tableDataTypes)
        })
        it('should offset by the requested page', async function () {
            const query = setup({ total: 42 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { page: 3, limit: 5 })
            result.meta.should.eql({ page: 3, pageSize: 5, total: 42, pageCount: 9 })
            query.calledWith('SELECT * FROM "public"."table1" ORDER BY "id" LIMIT $1 OFFSET $2', [5, 10]).should.be.true()
        })
        it('should order by every column of a composite primary key', async function () {
            const query = setup({ primaryKey: ['line', 'machine'] })
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', { limit: 5 })
            query.calledWith('SELECT * FROM "public"."table1" ORDER BY "line", "machine" LIMIT $1 OFFSET $2', [5, 0]).should.be.true()
        })
        it('should pass on that the table does not exist, for the API to answer not found', async function () {
            const query = setup()
            query.withArgs(countQuery).rejects(Object.assign(new Error('relation "public.table1" does not exist'), { code: '42P01' }))
            query.withArgs(sinon.match(/FROM pg_class/)).resolves({ rows: [] })
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}).should.be.rejectedWith({ statusCode: 404, code: 'table_not_found' })
        })
        it('should cancel the query in the database when the request is given up on', async function () {
            const query = setup()
            pgClients[team.hashid].processID = 4242
            const controller = new AbortController()
            // the rows are still being read when the request is given up on, and the read fails once it is cancelled
            query.withArgs(rowsQuery).callsFake(async () => {
                controller.abort()
                await new Promise(resolve => setImmediate(resolve))
                throw new Error('canceling statement due to user request')
            })
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}, undefined, controller.signal).should.be.rejectedWith(/canceling statement/)
            query.calledWith('SELECT pg_cancel_backend($1)', [4242]).should.be.true()
        })
        it('should not read a table for a request given up on before the database was reached', async function () {
            const query = setup()
            const controller = new AbortController()
            pgClients[team.hashid].connect.callsFake(async () => controller.abort())
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}, undefined, controller.signal).should.be.rejected()
            query.calledWith(countQuery).should.be.false()
            query.calledWith(rowsQuery).should.be.false()
        })
        it('should not read the rows for a request given up on while they were being counted', async function () {
            const query = setup({ total: 42 })
            const controller = new AbortController()
            // the count ends before the cancel reaches it, so it is not the count that fails
            query.withArgs(countQuery).callsFake(async () => {
                controller.abort()
                return { rows: [{ total: 42 }] }
            })
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}, undefined, controller.signal).should.be.rejected()
            query.calledWith(rowsQuery).should.be.false()
        })
        it('should not count the rows for a request given up on while the table was being looked up', async function () {
            const query = setup()
            const controller = new AbortController()
            query.withArgs(pkQuery).callsFake(async () => {
                controller.abort()
                return { rows: [{ attname: 'id' }] }
            })
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}, undefined, controller.signal).should.be.rejected()
            query.calledWith(countQuery).should.be.false()
        })
        it('should cancel nothing once the rows have been read', async function () {
            const query = setup()
            const controller = new AbortController()
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}, undefined, controller.signal)
            controller.abort()
            await new Promise(resolve => setImmediate(resolve))
            query.calledWith('SELECT pg_cancel_backend($1)').should.be.false()
        })
        it('should read the rows as they are stored, without sorting them, when the table has no primary key', async function () {
            const query = setup({ primaryKey: [], total: 42 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { page: 2, limit: 5 })
            result.rows.should.eql([{ id: 1, name: 'foo' }])
            query.calledWith('SELECT * FROM "public"."table1" LIMIT $1 OFFSET $2', [5, 5]).should.be.true()
            // the settings that keep the read in stored order only hold inside the transaction
            const statements = query.args.map(([text]) => text)
            statements.slice(statements.indexOf('BEGIN')).should.eql([
                'BEGIN',
                'SET LOCAL synchronize_seqscans = off',
                'SET LOCAL max_parallel_workers_per_gather = 0',
                'SELECT * FROM "public"."table1" LIMIT $1 OFFSET $2',
                'ROLLBACK'
            ])
        })
        it('should end the transaction when reading a table with no primary key fails', async function () {
            const query = setup({ primaryKey: [] })
            query.withArgs(rowsQuery).rejects(new Error('canceling statement due to statement timeout'))
            await driver.init(app, options)
            await driver.getTableData(team, team.hashid, 'table1', {}).should.be.rejectedWith(/statement timeout/)
            query.lastCall.args[0].should.equal('ROLLBACK')
        })
        it('should default to 10 rows and cap the page size at 100', async function () {
            const query = setup({ total: 1000 })
            await driver.init(app, options)
            const defaulted = await driver.getTableData(team, team.hashid, 'table1', {})
            defaulted.meta.should.eql({ page: 1, pageSize: 10, total: 1000, pageCount: 100 })
            const capped = await driver.getTableData(team, team.hashid, 'table1', { limit: 5000 })
            capped.meta.should.eql({ page: 1, pageSize: 100, total: 1000, pageCount: 10 })
            query.calledWith(rowsQuery, [100, 0]).should.be.true()
        })
        it('should stop counting at 10,000 rows and say the table has more', async function () {
            const query = setup({ total: 10001 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { page: 400, limit: 25 })
            result.count.should.equal(10000)
            result.capped.should.be.true()
            result.meta.should.eql({ page: 400, pageSize: 25, total: 10000, pageCount: 400 })
            query.calledWith(rowsQuery, [25, 9975]).should.be.true()
        })
        it('should report a table of exactly 10,000 rows as counted in full', async function () {
            setup({ total: 10000 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 25 })
            result.count.should.equal(10000)
            result.capped.should.be.false()
        })
        it('should not read rows for a page past the ones that were counted', async function () {
            const query = setup({ total: 10001 })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { page: 401, limit: 25 })
            result.rows.should.eql([])
            query.calledWith(rowsQuery).should.be.false()
        })
        it('should return an empty single page for an empty table', async function () {
            setup({ total: 0, rows: [] })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 5 })
            result.should.eql({ count: 0, capped: false, primaryKey: ['id'], rows: [], meta: { page: 1, pageSize: 5, total: 0, pageCount: 1 } })
        })
        it('should look up and use the table\'s actual schema when it is not in public', async function () {
            const query = setup({ schema: 'other_schema' })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 5 })
            result.rows.should.eql([{ id: 1, name: 'foo' }])
            query.calledWith('SELECT * FROM "other_schema"."table1" ORDER BY "id" LIMIT $1 OFFSET $2', [5, 0]).should.be.true()
        })
        it('should not run the schema lookup and use the given schema when schemaName is provided', async function () {
            const query = setup()
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 5 }, 'reports')
            result.rows.should.eql([{ id: 1, name: 'foo' }])
            query.calledWith(sinon.match(/pg_tables/)).should.be.false()
            query.calledWith('SELECT * FROM "reports"."table1" ORDER BY "id" LIMIT $1 OFFSET $2', [5, 0]).should.be.true()
        })
        it('should query without a schema qualifier when the table\'s schema cannot be resolved', async function () {
            const query = setup({ schema: null })
            await driver.init(app, options)
            const result = await driver.getTableData(team, team.hashid, 'table1', { limit: 5 })
            result.rows.should.eql([{ id: 1, name: 'foo' }])
            query.calledWith('SELECT * FROM "table1" ORDER BY "id" LIMIT $1 OFFSET $2', [5, 0]).should.be.true()
        })
        it('should throw if db does not exist', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.getTableData({ id: 1, hashid: 't1hash' }, 'dbid', 'table1', {}).should.be.rejectedWith('Database dbid for team t1hash does not exist')
        })
    })

    describe('createTable', function () {
        const columns = [{ name: 'id', type: 'bigserial', nullable: false }]
        function setup (team) {
            app.db.models.Table.byId.resolves({ TeamId: 1, credentials: { host: 'localhost', port: 5432, database: 't1hash', user: 't1hash', password: 'secret' } })
            const query = sinon.stub().resolves({ rows: [] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            return query
        }
        it('should create the table in the public schema by default', async function () {
            const team = { id: 1, hashid: 't1hash' }
            await driver.init(app, options)
            const query = setup(team)
            await driver.createTable(team, team.hashid, 'table1', columns)
            query.args.map(a => a[0]).should.eql([
                'BEGIN',
                'CREATE TABLE IF NOT EXISTS "public"."table1" (\n"id" bigserial NOT NULL \n)',
                'COMMIT'
            ])
        })
        it('should create the schema if needed and the table inside it', async function () {
            const team = { id: 1, hashid: 't1hash' }
            await driver.init(app, options)
            const query = setup(team)
            await driver.createTable(team, team.hashid, 'table1', columns, 'reports')
            query.args.map(a => a[0]).should.eql([
                'BEGIN',
                'CREATE SCHEMA IF NOT EXISTS "reports"',
                'CREATE TABLE IF NOT EXISTS "reports"."table1" (\n"id" bigserial NOT NULL \n)',
                'COMMIT'
            ])
        })
        it('should roll back the new schema if the table cannot be created', async function () {
            const team = { id: 1, hashid: 't1hash' }
            await driver.init(app, options)
            const query = setup(team)
            query.withArgs(sinon.match(/^CREATE TABLE/)).rejects(new Error('boom'))
            await driver.createTable(team, team.hashid, 'table1', columns, 'reports').should.be.rejectedWith(/boom/)
            query.lastCall.args[0].should.equal('ROLLBACK')
        })
        it('should apply the defaults of real, double precision and boolean columns', async function () {
            const team = { id: 1, hashid: 't1hash' }
            await driver.init(app, options)
            const query = setup(team)
            await driver.createTable(team, team.hashid, 'table1', [
                { name: 'r', type: 'real', default: '1.5' },
                { name: 'd', type: 'double precision', default: '2.25' },
                { name: 'b', type: 'boolean', default: 'true' }
            ])
            query.args[1][0].should.equal('CREATE TABLE IF NOT EXISTS "public"."table1" (\n"r" real NOT NULL DEFAULT 1.5,\n"d" double precision NOT NULL DEFAULT 2.25,\n"b" boolean NOT NULL DEFAULT true\n)')
        })
        it('should apply the defaults of date columns', async function () {
            const team = { id: 1, hashid: 't1hash' }
            await driver.init(app, options)
            const query = setup(team)
            await driver.createTable(team, team.hashid, 'table1', [
                { name: 'd', type: 'date', default: '2026-01-01' },
                { name: 't', type: 'date', default: 'CURRENT_DATE' }
            ])
            query.args[1][0].should.equal('CREATE TABLE IF NOT EXISTS "public"."table1" (\n"d" date NOT NULL DEFAULT \'2026-01-01\',\n"t" date NOT NULL DEFAULT CURRENT_DATE\n)')
        })
    })

    describe('dropTable', function () {
        it('should look up the schema and drop the qualified table', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub()
            query.onFirstCall().resolves({ rows: [{ schemaname: 'reports' }] })
            query.onSecondCall().resolves({ rows: [] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            await driver.dropTable(team, team.hashid, 'table1')
            query.secondCall.calledWith('DROP TABLE "reports"."table1"').should.be.true()
        })
        it('should use the given schemaName without looking it up', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub().resolves({ rows: [] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            await driver.dropTable(team, team.hashid, 'table1', 'reports')
            query.calledOnce.should.be.true()
            query.calledWith('DROP TABLE "reports"."table1"').should.be.true()
        })
        it('should drop without a schema qualifier when the table\'s schema cannot be resolved', async function () {
            const team = { id: 1, hashid: 't1hash' }
            const dbObj = { TeamId: 1 }
            app.db.models.Table.byId.resolves(dbObj)
            await driver.init(app, options)
            const query = sinon.stub()
            query.onFirstCall().resolves({ rows: [] })
            query.onSecondCall().resolves({ rows: [] })
            pgClients[team.hashid] = {
                connect: sinon.stub().resolves(),
                query,
                end: sinon.stub().resolves()
            }
            await driver.dropTable(team, team.hashid, 'table1')
            query.secondCall.calledWith('DROP TABLE "table1"').should.be.true()
        })
        it('should throw if db does not exist', async function () {
            app.db.models.Table.byId.resolves(null)
            await driver.init(app, options)
            await driver.dropTable({ id: 1, hashid: 't1hash' }, 'dbid', 'table1').should.be.rejectedWith('Database dbid for team t1hash does not exist')
        })
    })
})
