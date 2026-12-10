const should = require('should')

const collectPlatformCounts = require('../../../../../forge/housekeeper/tasks/telemetryMetrics/004-platform')

function counted (total) {
    return {
        async count () {
            return total
        }
    }
}

function platformApp ({ templates, stacks }) {
    return {
        license: {
            active () { return false },
            get () { return '' }
        },
        config: {
            driver: { type: 'sqlite' }
        },
        postoffice: {
            enabled () { return false }
        },
        db: {
            models: {
                User: counted(1),
                Team: counted(1),
                Project: {
                    async count (options) {
                        if (options && options.group) {
                            return []
                        }
                        return 4
                    }
                },
                Device: counted(0),
                ProjectSnapshot: counted(0),
                ProjectTemplate: counted(templates),
                ProjectStack: counted(stacks),
                StorageLibrary: counted(0)
            }
        }
    }
}

describe('Platform telemetry counts', function () {
    it('counts project templates and stacks on their own models', async function () {
        const metrics = await collectPlatformCounts(platformApp({ templates: 7, stacks: 2 }))

        metrics['platform.counts.projectTemplates'].should.equal(7)
        metrics['platform.counts.projectStacks'].should.equal(2)
    })
})
