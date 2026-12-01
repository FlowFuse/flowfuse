const sinon = require('sinon')
const should = require('should') // eslint-disable-line
const stubDriver = require('../../../../forge/containers/stub/index.js')

const setup = require('./setup')

const methods = {
    createTimeseriesDatabase: [{ id: 1 }, { credentials: { username: 'u', password: 'p' }, tier: {}, image: 'img' }],
    removeTimeseriesDatabase: [{ id: 1 }],
    suspendTimeseriesDatabase: [{ id: 1 }],
    resumeTimeseriesDatabase: [{ id: 1 }],
    resizeTimeseriesDatabase: [{ id: 1 }, { cpu: 1 }, { cpu: 0.5 }],
    rotateTimeseriesCredentials: [{ id: 1 }, { username: 'u', password: 'p' }],
    upgradeTimeseriesDatabase: [{ id: 1 }, 'questdb/questdb:10.2.0'],
    listTimeseriesDatabases: [],
    getTimeseriesDatabaseState: [{ id: 1 }],
    backupTimeseriesDatabase: [{ id: 1 }, { username: 'u', password: 'p' }],
    listTimeseriesSnapshots: [{ id: 1 }],
    deleteTimeseriesSnapshot: [{ id: 1 }, 'snapshot-1']
}

describe('Container Wrapper: time-series API', function () {
    let app

    before(async function () {
        app = await setup()
    })

    after(async function () {
        await app.close()
    })

    afterEach(function () {
        sinon.restore()
    })

    describe('supportsTimeseries', function () {
        it('is true when the driver can create time-series databases', function () {
            app.containers.supportsTimeseries().should.be.true()
        })

        it('is false when the driver cannot create time-series databases', function () {
            const create = stubDriver.createTimeseriesDatabase
            delete stubDriver.createTimeseriesDatabase
            try {
                app.containers.supportsTimeseries().should.be.false()
            } finally {
                stubDriver.createTimeseriesDatabase = create
            }
        })
    })

    for (const [method, args] of Object.entries(methods)) {
        describe(method, function () {
            it('passes the arguments to the driver and returns its result', async function () {
                const stub = sinon.stub(stubDriver, method).resolves('result')
                const result = await app.containers[method](...args)
                result.should.equal('result')
                stub.calledOnceWithExactly(...args).should.be.true()
            })

            it('throws when the driver does not implement it', async function () {
                const original = stubDriver[method]
                delete stubDriver[method]
                try {
                    await app.containers[method](...args).should.be.rejectedWith('Driver does not implement time-series API')
                } finally {
                    stubDriver[method] = original
                }
            })
        })
    }
})
