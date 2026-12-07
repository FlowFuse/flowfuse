/**
 * API for team time-series databases, used by the routes and team hooks.
 *
 * Managed servers are created by the container driver (`app.containers`) and move through
 * provisioning → ready (or error), and can be suspended or deleted. Container driver calls
 * run in the background so routes return straight away.
 *
 * The shared server of `timeseries.shared` is configuration only and has no row.
 */
const { connectionFor, sharedConnection } = require('./connection')
const { serverId, generateManagedCredentials } = require('./credentials')

const DEFAULT_IMAGE = 'questdb/questdb:10.2.0'
// One size for every team. Storage is the volume size on Kubernetes and is not enforced by the Docker driver.
const DEFAULT_SIZE = { cpu: 1, memory: '2Gi', storage: '20Gi' }

class TimeseriesError extends Error {
    constructor (code, message, statusCode = 400) {
        super(message)
        this.code = code
        this.statusCode = statusCode
    }
}

/**
 * The major version in an image tag, or null when the tag is not a version
 * (`questdb/questdb:9.0.1` gives 9, `questdb/questdb:latest` gives null)
 */
function imageMajor (image) {
    const tag = String(image || '').split('/').pop().split('@')[0].split(':')[1]
    const match = tag?.match(/^v?(\d+)(?:\.|$)/)
    return match ? Number(match[1]) : null
}

class Timeseries {
    /**
     * @param {import('../../../forge').ForgeApplication} app
     * @param {Object} config the `timeseries` section of flowforge.yml
     */
    constructor (app, config) {
        this.app = app
        this.config = config || {}
        this.pending = new Set()
    }

    async init () {
        this.track(this.reconcile())
    }

    async shutdown () {
        await this.settle()
    }

    get containers () {
        return this.app.containers
    }

    get M () {
        return this.app.db.models
    }

    /** Whether one shared server, set in `timeseries.shared`, serves every team */
    get shared () {
        return !!this.config.shared
    }

    /** Whether the container driver can create servers */
    get canManage () {
        return this.containers.supportsTimeseries()
    }

    get image () {
        return this.config.image || DEFAULT_IMAGE
    }

    get size () {
        return { ...DEFAULT_SIZE, ...this.config.size }
    }

    /**
     * Runs a driver operation in the background, starting on the next tick so the caller's
     * response always describes the state before the operation
     */
    background (fn) {
        return this.track(new Promise(resolve => setImmediate(resolve)).then(fn))
    }

    track (promise) {
        const tracked = promise.catch(err => {
            this.app.log.error(`Timeseries background task failed: ${err.message}`)
        }).finally(() => this.pending.delete(tracked))
        this.pending.add(tracked)
        return tracked
    }

    /** Waits for every background task. Used by shutdown and tests. */
    async settle () {
        while (this.pending.size) {
            await Promise.all([...this.pending])
        }
    }

    async setState (database, state, stateDetail = null, extra = {}) {
        database.state = state
        database.stateDetail = stateDetail
        Object.assign(database, extra)
        await database.save()
        this.notify(database, 'updated')
    }

    notify (database, action) {
        const data = action === 'deleted' ? undefined : this.app.db.views.TimeseriesDatabase.summary(database)
        this.app.comms?.team?.notifyEntityLifecycle(database.Team?.hashid, 'ts', database.hashid, action, data)
    }

    async ensureNoDatabase (team) {
        if (await this.M.TimeseriesDatabase.byTeamId(team.id)) {
            throw new TimeseriesError('already_exists', 'The team already has a time-series database', 409)
        }
    }

    async createManaged (team, { name } = {}) {
        if (!this.canManage) {
            throw new TimeseriesError('not_supported', 'This platform does not create time-series databases')
        }
        await this.ensureNoDatabase(team)
        const database = this.M.TimeseriesDatabase.build({
            name: name || 'Time-series',
            state: 'provisioning',
            image: this.image,
            TeamId: team.id
        })
        database.setCredentials(generateManagedCredentials(serverId(team)))
        await database.save()
        database.Team = team
        this.notify(database, 'created')
        this.background(() => this.provision(team, database))
        return database
    }

    async provision (team, database) {
        try {
            const result = await this.containers.createTimeseriesDatabase(database, {
                credentials: database.getCredentials(),
                size: this.size,
                image: database.image
            })
            await this.setState(database, 'ready', null, {
                endpoints: result.endpoints,
                meta: { ...database.meta, ...(result.meta || {}) }
            })
        } catch (err) {
            this.app.log.error(`Timeseries provisioning failed for team ${team.hashid}: ${err.message}`)
            await this.setState(database, 'error', err.message)
        }
    }

    ensureReady (database) {
        if (database.state !== 'ready') {
            throw new TimeseriesError('not_ready', 'The database is not ready', 409)
        }
    }

    async rotateCredentials (database) {
        this.ensureReady(database)
        const credentials = generateManagedCredentials(serverId(database.Team))
        await this.setState(database, 'provisioning', 'Rotating credentials')
        this.background(async () => {
            try {
                await this.containers.rotateTimeseriesCredentials(database, credentials)
                database.setCredentials(credentials)
                await this.setState(database, 'ready')
            } catch (err) {
                await this.setState(database, 'error', err.message)
            }
        })
        return database
    }

    async remove (database) {
        await this.setState(database, 'deleting')
        this.background(() => this.deprovision(database))
    }

    async deprovision (database) {
        try {
            await this.containers.removeTimeseriesDatabase(database)
            await database.destroy()
            this.notify(database, 'deleted')
        } catch (err) {
            this.app.log.error(`Timeseries delete failed for ${database.hashid}: ${err.message}`)
            await this.setState(database, 'error', `Delete failed: ${err.message}`)
        }
    }

    /**
     * Stops a team's managed server and records why in `stateDetail`, so only the event that
     * suspended it can resume it.
     * @param {string} reason `team_suspended`, `trial_ended` or `feature_disabled`
     */
    async suspendTeam (team, reason = 'team_suspended') {
        const database = await this.M.TimeseriesDatabase.byTeamId(team.id)
        if (!database || database.state !== 'ready' || !this.canManage) {
            return
        }
        await this.containers.suspendTimeseriesDatabase(database)
        await this.setState(database, 'suspended', reason)
        await this.app.auditLog.Team.timeseries.database.suspended(null, null, team, database, reason)
    }

    /**
     * Starts a suspended server again. With a reason, only a server suspended for that reason
     * is resumed.
     */
    async resumeTeam (team, reason) {
        const database = await this.M.TimeseriesDatabase.byTeamId(team.id)
        if (!database || database.state !== 'suspended' || !this.canManage) {
            return
        }
        if (reason && database.stateDetail !== reason) {
            return
        }
        if (reason !== 'feature_disabled' && !await this.featureEnabled(team)) {
            // The team type lost the feature while the server was suspended for another reason
            await this.setState(database, 'suspended', 'feature_disabled')
            return
        }
        await this.containers.resumeTimeseriesDatabase(database)
        await this.setState(database, 'ready')
        await this.app.auditLog.Team.timeseries.database.resumed(null, null, team, database, reason || database.stateDetail)
    }

    async featureEnabled (team) {
        await team.ensureTeamTypeExists()
        return !!team.getFeatureProperty('timeseries', false)
    }

    /** Suspends the team's server when its team type no longer has the feature, and resumes it when it does again */
    async syncFeature (team) {
        if (await this.featureEnabled(team)) {
            await this.resumeTeam(team, 'feature_disabled')
        } else {
            await this.suspendTeam(team, 'feature_disabled')
        }
    }

    /**
     * Lets a team owner start a server that was suspended when the trial ended. The caller
     * has checked that the team is not suspended.
     */
    async resumeAfterTrial (database) {
        if (database.state !== 'suspended' || database.stateDetail !== 'trial_ended') {
            throw new TimeseriesError('not_resumable', 'The database was not suspended by the end of a trial', 409)
        }
        if (!this.canManage) {
            throw new TimeseriesError('not_supported', 'This platform does not resume time-series databases')
        }
        await this.setState(database, 'provisioning', 'Resuming')
        this.background(async () => {
            try {
                await this.containers.resumeTimeseriesDatabase(database)
                await this.setState(database, 'ready')
            } catch (err) {
                await this.setState(database, 'error', err.message)
            }
        })
        return database
    }

    /**
     * Moves a managed server to another image on the same data. Other major versions need
     * `force`, since the data on disk can't be read back by an older major version.
     */
    async upgrade (database, image, { force } = {}) {
        this.ensureReady(database)
        image = image || this.image
        if (!image) {
            throw new TimeseriesError('invalid_request', 'No image given and no default image configured')
        }
        const previous = database.image || this.image
        const from = imageMajor(previous)
        const to = imageMajor(image)
        if (force !== true && (from === null || to === null || from !== to)) {
            throw new TimeseriesError('major_upgrade', `Upgrading from ${previous} to ${image} may change the major version, which needs a backup first. Repeat with force to continue`, 409)
        }
        await this.setState(database, 'provisioning', `Upgrading to ${image}`)
        this.background(async () => {
            try {
                await this.containers.upgradeTimeseriesDatabase(database, image)
                await this.setState(database, 'ready', null, { image })
            } catch (err) {
                await this.setState(database, 'error', err.message)
            }
        })
        return database
    }

    /**
     * What the config endpoint returns to a team's instances and devices
     * @param {Object} team
     * @param {'internal'|'external'} audience only matters for the shared server
     */
    async connectionForTeam (team, audience) {
        const database = await this.M.TimeseriesDatabase.byTeamId(team.id)
        if (database) {
            if (database.state !== 'ready') {
                return { available: false, state: database.state }
            }
            return { available: true, state: database.state, ...connectionFor(database) }
        }
        if (this.shared) {
            return { available: true, ...sharedConnection(this.config.shared, audience) }
        }
        return { available: false }
    }

    /** Connection details shown to team owners: what a device would use */
    connectionForOwner (database) {
        return connectionFor(database)
    }

    /**
     * After a restart: finish operations a previous forge left half done and recreate managed
     * servers whose container or pod has gone.
     */
    async reconcile () {
        if (!this.canManage) {
            return
        }
        const databases = await this.M.TimeseriesDatabase.findAll({ include: [{ model: this.M.Team }] })
        let ids = null
        try {
            ids = new Set(await this.containers.listTimeseriesDatabases())
        } catch (err) {
            this.app.log.error(`Timeseries server listing failed: ${err.message}`)
        }
        for (const database of databases) {
            if (database.state === 'provisioning') {
                await this.provision(database.Team, database)
            } else if (database.state === 'deleting') {
                await this.deprovision(database)
            } else if (database.state === 'ready' && ids && !ids.has(serverId(database.Team))) {
                this.app.log.warn(`Timeseries server for team ${database.Team.hashid} is missing, recreating it`)
                await this.setState(database, 'provisioning', 'Recreating after restart')
                await this.provision(database.Team, database)
            }
        }
        for (const database of databases) {
            try {
                await this.syncFeature(database.Team)
            } catch (err) {
                this.app.log.error(`Timeseries feature check failed for team ${database.Team.hashid}: ${err.message}`)
            }
        }
        this.logOrphans(databases, ids)
    }

    /** Servers that exist without a row are only reported: their volumes may hold customer data */
    logOrphans (databases, ids) {
        if (!ids) {
            return
        }
        const known = new Set(databases.map(database => serverId(database.Team)))
        for (const id of ids) {
            if (!known.has(id)) {
                this.app.log.warn(`Timeseries server ${id} has no database row, leaving it in place`)
            }
        }
    }
}

module.exports = {
    Timeseries,
    imageMajor,
    TimeseriesError
}
