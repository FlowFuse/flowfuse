const { ensureSecret } = require('./credentials')
const { Timeseries } = require('./wrapper')

/**
 * Team suspend, unsuspend and team type changes move a team's managed server with them. A
 * failure here is logged and never fails the team operation.
 */
function wrapTeamHooks (app, timeseries) {
    const Team = app.db.models.Team

    async function safely (description, team, fn) {
        try {
            await fn()
        } catch (err) {
            app.log.error(`Timeseries ${description} failed for team ${team.hashid}: ${err.message}`)
        }
    }

    const suspend = Team.prototype.suspend
    Team.prototype.suspend = async function (...args) {
        const result = await suspend.apply(this, args)
        await safely('suspend', this, () => timeseries.suspendTeam(this, 'team_suspended'))
        return result
    }

    const unsuspend = Team.prototype.unsuspend
    Team.prototype.unsuspend = async function (...args) {
        const result = await unsuspend.apply(this, args)
        await safely('resume', this, () => timeseries.resumeTeam(this, 'team_suspended'))
        return result
    }

    const updateTeamType = Team.prototype.updateTeamType
    Team.prototype.updateTeamType = async function (...args) {
        const result = await updateTeamType.apply(this, args)
        await safely('feature check', this, () => timeseries.syncFeature(this))
        return result
    }
}

module.exports.init = async function (app) {
    const config = app.config.timeseries || {}
    if (!app.containers.supportsTimeseries()) {
        app.log.warn('Timeseries is enabled but the container driver does not support it, so the feature is not available')
        return null
    }
    app.config.features.register('timeseries', true, true)

    await ensureSecret(app)

    const timeseries = new Timeseries(app, config)
    await timeseries.init()
    wrapTeamHooks(app, timeseries)
    app.addHook('onClose', async () => {
        await timeseries.shutdown()
    })
    app.log.info('Timeseries initialized')
    return timeseries
}
