const { projectObject, generateBody, triggerObject } = require('./formatters')

// Audit Logging of team scoped events
module.exports = {
    getLoggers (app) {
        const team = {
            async created (actionedBy, error, team) {
                await log('team.created', actionedBy, team?.id, generateBody({ error, team }))
            },
            async deleted (actionedBy, error, team) {
                await log('team.deleted', actionedBy, team?.id, generateBody({ error, team }))
            },
            async suspended (actionedBy, error, team) {
                await log('team.suspended', actionedBy, team?.id, generateBody({ error, team }))
            },
            async unsuspended (actionedBy, error, team) {
                await log('team.unsuspended', actionedBy, team?.id, generateBody({ error, team }))
            },
            user: {
                async added (actionedBy, error, team, user) {
                    const body = generateBody({ error, user })
                    await log('team.user.added', actionedBy, team?.id, body)
                },
                async removed (actionedBy, error, team, user) {
                    const body = generateBody({ error, user })
                    await log('team.user.removed', actionedBy, team?.id, body)
                },
                async invited (actionedBy, error, team, user, role) {
                    const body = generateBody({ error, user, role })
                    await log('team.user.invited', actionedBy, team?.id, body)
                },
                async reInvited (actionedBy, error, team, user, role) {
                    const body = generateBody({ error, user, role })
                    await log('team.user.invite-resent', actionedBy, team?.id, body)
                },
                async uninvited (actionedBy, error, team, user, role) {
                    const body = generateBody({ error, user, role })
                    await log('team.user.uninvited', actionedBy, team?.id, body)
                },
                invite: {
                    async accepted (actionedBy, error, team, user, role) {
                        await log('team.user.invite.accepted', actionedBy, team?.id, generateBody({ error, user, role }))
                    },
                    async rejected (actionedBy, error, team, user, role) {
                        await log('team.user.invite.rejected', actionedBy, team?.id, generateBody({ error, user, role }))
                    }
                },
                async roleChanged (actionedBy, error, team, user, updates) {
                    await log('team.user.role-changed', actionedBy, team?.id, generateBody({ error, user, updates }))
                }
            },
            type: {
                async changed (actionedBy, error, team, info) {
                    await log('team.type.changed', actionedBy, team.id, generateBody({ error, team, info }))
                }
            },
            settings: {
                async updated (actionedBy, error, team, updates) {
                    await log('team.settings.updated', actionedBy, team?.id, generateBody({ error, team, updates }))
                }
            },
            agentAutoDeploy: {
                async enabled (actionedBy, error, team) {
                    await log('team.agent-auto-deploy.enabled', actionedBy, team?.id, generateBody({ error, team }))
                },
                async disabled (actionedBy, error, team) {
                    await log('team.agent-auto-deploy.disabled', actionedBy, team?.id, generateBody({ error, team }))
                }
            },
            ai: {
                async enabled (actionedBy, error, team) {
                    await log('team.ai.enabled', actionedBy, team?.id, generateBody({ error, team }))
                },
                async disabled (actionedBy, error, team) {
                    await log('team.ai.disabled', actionedBy, team?.id, generateBody({ error, team }))
                }
            },
            mcpThirdParty: {
                async enabled (actionedBy, error, team) {
                    await log('team.mcp-third-party.enabled', actionedBy, team?.id, generateBody({ error, team }))
                },
                async disabled (actionedBy, error, team) {
                    await log('team.mcp-third-party.disabled', actionedBy, team?.id, generateBody({ error, team }))
                }
            },
            device: {
                async created (actionedBy, error, team, device) {
                    await log('team.device.created', actionedBy, team?.id, generateBody({ error, device }))
                },
                async deleted (actionedBy, error, team, device) {
                    await log('team.device.deleted', actionedBy, team?.id, generateBody({ error, device }))
                },
                async bulkDeleted (actionedBy, error, team, devices) {
                    const info = { count: devices.length }
                    await log('team.device.bulk-deleted', actionedBy, team?.id, generateBody({ error, info }))
                },
                async updated (actionedBy, error, team, device, updates) {
                    await log('team.device.updated', actionedBy, team?.id, generateBody({ error, device, updates }))
                },
                async unassigned (actionedBy, error, team, projectOrApplication, device) {
                    const bodyData = { error, device }
                    if (device.isApplicationOwned || projectOrApplication?.constructor?.name === 'Application') {
                        bodyData.application = projectOrApplication
                    } else {
                        bodyData.project = projectOrApplication
                    }
                    await log('team.device.unassigned', actionedBy, team?.id, generateBody(bodyData))
                },
                async assigned (actionedBy, error, team, projectOrApplication, device) {
                    const bodyData = { error, device }
                    if (device.isApplicationOwned || projectOrApplication?.constructor?.name === 'Application') {
                        bodyData.application = projectOrApplication
                    } else {
                        bodyData.project = projectOrApplication
                    }
                    await log('team.device.assigned', actionedBy, team?.id, generateBody(bodyData))
                },
                async credentialsGenerated (actionedBy, error, team, device) {
                    await log('team.device.credentials-generated', actionedBy, team?.id, generateBody({ error, device }))
                },
                provisioning: {
                    async created (actionedBy, error, tokenId, tokenName, team, application, project) {
                        const info = { tokenId, tokenName }
                        await log('team.device.provisioning.created', actionedBy, team?.id, generateBody({ error, application, project, info }))
                    },
                    async updated (actionedBy, error, tokenId, tokenName, team, updates) {
                        const info = { tokenId, tokenName }
                        await log('team.device.provisioning.updated', actionedBy, team?.id, generateBody({ error, updates, info }))
                    },
                    async deleted (actionedBy, error, tokenId, tokenName, team) {
                        const info = { tokenId, tokenName }
                        await log('team.device.provisioning.deleted', actionedBy, team?.id, generateBody({ error, info }))
                    }
                },
                developerMode: {
                    async enabled (actionedBy, error, team, device) {
                        await log('team.device.developer-mode.enabled', actionedBy, team?.id, generateBody({ error, device }))
                    },
                    async disabled (actionedBy, error, team, device) {
                        await log('team.device.developer-mode.disabled', actionedBy, team?.id, generateBody({ error, device }))
                    }
                },
                remoteAccess: {
                    async enabled (actionedBy, error, team, device) {
                        await log('team.device.remote-access.enabled', actionedBy, team?.id, generateBody({ error, device }))
                    },
                    async disabled (actionedBy, error, team, device) {
                        await log('team.device.remote-access.disabled', actionedBy, team?.id, generateBody({ error, device }))
                    }
                }
            },
            package: {
                async published (actionedBy, error, team, pkg) {
                    await log('team.package.published', actionedBy, team?.id, generateBody({ error, pkg }))
                },
                async unpublished (actionedBy, error, team, pkg) {
                    await log('team.package.unpublished', actionedBy, team?.id, generateBody({ error, pkg }))
                }
            }
        }

        const project = {
            async duplicated (actionedBy, error, team, sourceProject, newProject) {
                const body = generateBody({ error, project: newProject })
                body.sourceProject = projectObject(sourceProject)
                await log('project.duplicated', actionedBy, team?.id, body)
            },
            async created (actionedBy, error, team, project) {
                await log('project.created', actionedBy, team?.id, generateBody({ error, team, project }))
            },
            async deleted (actionedBy, error, team, project) {
                await log('project.deleted', actionedBy, team?.id, generateBody({ error, team, project }))
            }
        }

        const application = {
            async created (actionedBy, error, team, application) {
                await log('application.created', actionedBy, team?.id, generateBody({ error, team, application }))
            },
            async updated (actionedBy, error, team, application, updates) {
                await log('application.updated', actionedBy, team?.id, generateBody({ error, team, application, updates }))
            },
            async deleted (actionedBy, error, team, application) {
                await log('application.deleted', actionedBy, team?.id, generateBody({ error, team, application }))
            },
            pipeline: {
                async created (actionedBy, error, team, application, pipeline) {
                    await log('application.pipeline.created', actionedBy, team?.id, generateBody({ error, team, application, pipeline }))
                },
                async updated (actionedBy, error, team, application, pipeline, updates) {
                    await log('application.pipeline.updated', actionedBy, team?.id, generateBody({ error, team, application, pipeline, updates }))
                },
                async deleted (actionedBy, error, team, application, pipeline) {
                    await log('application.pipeline.deleted', actionedBy, team?.id, generateBody({ error, team, application, pipeline }))
                },
                async stageAdded (actionedBy, error, team, application, pipeline, pipelineStage) {
                    await log('application.pipeline.stage-added', actionedBy, team?.id, generateBody({ error, team, application, pipeline, pipelineStage }))
                },
                async stageUpdated (actionedBy, error, team, application, pipeline, pipelineStage, updates) {
                    await log('application.pipeline.stage-updated', actionedBy, team?.id, generateBody({ error, team, application, pipeline, pipelineStage, updates }))
                },
                async stageDeleted (actionedBy, error, team, application, pipeline, pipelineStage) {
                    await log('application.pipeline.stage-deleted', actionedBy, team?.id, generateBody({ error, team, application, pipeline, pipelineStage }))
                },
                async stageDeployed (actionedBy, error, team, application, pipeline, sourcePipelineStage, targetPipelineStage) {
                    await log('application.pipeline.stage-deployed', actionedBy, team?.id, generateBody({ error, team, application, pipeline, pipelineStage: sourcePipelineStage, pipelineStageTarget: targetPipelineStage }))
                }
            }
        }

        const billing = {
            session: {
                async created (actionedBy, error, team, billingSession) {
                    const body = generateBody({ error, team, billingSession })
                    await log('billing.session.created', actionedBy, team?.id, body)
                },
                async completed (actionedBy, error, team, billingSession) {
                    const body = generateBody({ error, team, billingSession })
                    await log('billing.session.completed', actionedBy, team?.id, body)
                }
            },
            subscription: {
                async updated (actionedBy, error, team, subscription, updates) {
                    const body = generateBody({ error, team, subscription, updates })
                    await log('billing.subscription.updated', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, subscription) {
                    const body = generateBody({ error, team, subscription })
                    await log('billing.subscription.deleted', actionedBy, team?.id, body)
                },
                async creditApplied (actionedBy, error, team, subscription, amount) {
                    const updates = [{ key: 'credit', new: amount }]
                    const body = generateBody({ error, team, subscription, updates })
                    await log('billing.subscription.credit-applied', actionedBy, team?.id, body)
                }
            }
        }

        const tables = {
            database: {
                async created (actionedBy, error, team, database) {
                    const body = generateBody({ error, team, database })
                    await log('team.database.created', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, database) {
                    const body = generateBody({ error, team, database })
                    await log('team.database.deleted', actionedBy, team?.id, body)
                }
            },
            table: {
                async created (actionedBy, error, team, database, table) {
                    const body = generateBody({ error, team, database, table })
                    await log('team.database.table.created', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, database, table) {
                    const body = generateBody({ error, team, database, table })
                    await log('team.database.table.deleted', actionedBy, team?.id, body)
                }
            }
        }

        const timeseries = {
            database: {
                async created (actionedBy, error, team, database) {
                    const body = generateBody({ error, team, database })
                    await log('team.timeseries.created', actionedBy, team?.id, body)
                },
                async updated (actionedBy, error, team, database, updates) {
                    const body = generateBody({ error, team, database, updates })
                    await log('team.timeseries.updated', actionedBy, team?.id, body)
                },
                async credentialsRotated (actionedBy, error, team, database) {
                    const body = generateBody({ error, team, database })
                    await log('team.timeseries.credentials-rotated', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, database) {
                    const body = generateBody({ error, team, database })
                    await log('team.timeseries.deleted', actionedBy, team?.id, body)
                },
                async suspended (actionedBy, error, team, database, reason) {
                    const body = generateBody({ error, team, database, info: { reason } })
                    await log('team.timeseries.suspended', actionedBy, team?.id, body)
                },
                async resumed (actionedBy, error, team, database, reason) {
                    const body = generateBody({ error, team, database, info: { reason } })
                    await log('team.timeseries.resumed', actionedBy, team?.id, body)
                }
            }
        }

        const gitToken = {
            async created (actionedBy, error, team, token) {
                const body = generateBody({ error, team, gitToken: token })
                await log('team.git.token.created', actionedBy, team?.id, body)
            },
            async updated (actionedBy, error, team, token, updates) {
                const body = generateBody({ error, team, gitToken: token, updates })
                await log('team.git.token.updated', actionedBy, team?.id, body)
            },
            async deleted (actionedBy, error, team, token) {
                const body = generateBody({ error, team, gitToken: token })
                await log('team.git.token.deleted', actionedBy, team?.id, body)
            }
        }

        const library = {
            entry: {
                async created (actionedBy, error, team, libraryEntry) {
                    const body = generateBody({ error, team, libraryEntry })
                    await log('team.library.entry.created', actionedBy, team?.id, body)
                },
                async updated (actionedBy, error, team, libraryEntry) {
                    const body = generateBody({ error, team, libraryEntry })
                    await log('team.library.entry.updated', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, libraryEntry, { project, device } = {}) {
                    const body = generateBody({ error, team, project, device, libraryEntry })
                    await log('team.library.entry.deleted', actionedBy, team?.id, body)
                }
            }
        }

        const schemas = {
            schema: {
                async created (actionedBy, error, team, dataSchema) {
                    const body = generateBody({ error, team, dataSchema })
                    await log('team.schema.created', actionedBy, team?.id, body)
                },
                async updated (actionedBy, error, team, dataSchema, updates) {
                    const body = generateBody({ error, team, dataSchema, updates })
                    await log('team.schema.updated', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, dataSchema) {
                    const body = generateBody({ error, team, dataSchema })
                    await log('team.schema.deleted', actionedBy, team?.id, body)
                }
            },
            draft: {
                async created (actionedBy, error, team, dataSchema) {
                    const body = generateBody({ error, team, dataSchema })
                    await log('team.schema.draft.created', actionedBy, team?.id, body)
                },
                async discarded (actionedBy, error, team, dataSchema) {
                    const body = generateBody({ error, team, dataSchema })
                    await log('team.schema.draft.discarded', actionedBy, team?.id, body)
                }
            },
            version: {
                async published (actionedBy, error, team, dataSchema, dataSchemaVersion) {
                    const body = generateBody({ error, team, dataSchema, dataSchemaVersion })
                    await log('team.schema.version.published', actionedBy, team?.id, body)
                },
                async deprecated (actionedBy, error, team, dataSchema, dataSchemaVersion) {
                    const body = generateBody({ error, team, dataSchema, dataSchemaVersion })
                    await log('team.schema.version.deprecated', actionedBy, team?.id, body)
                },
                async undeprecated (actionedBy, error, team, dataSchema, dataSchemaVersion) {
                    const body = generateBody({ error, team, dataSchema, dataSchemaVersion })
                    await log('team.schema.version.undeprecated', actionedBy, team?.id, body)
                }
            },
            group: {
                async created (actionedBy, error, team, dataSchemaGroup) {
                    const body = generateBody({ error, team, dataSchemaGroup })
                    await log('team.schema.group.created', actionedBy, team?.id, body)
                },
                async updated (actionedBy, error, team, dataSchemaGroup, updates) {
                    const body = generateBody({ error, team, dataSchemaGroup, updates })
                    await log('team.schema.group.updated', actionedBy, team?.id, body)
                },
                async deleted (actionedBy, error, team, dataSchemaGroup) {
                    const body = generateBody({ error, team, dataSchemaGroup })
                    await log('team.schema.group.deleted', actionedBy, team?.id, body)
                }
            }
        }

        const log = async (event, actionedBy, teamId, body) => {
            try {
                const trigger = triggerObject(actionedBy)
                let whoDidIt = trigger?.id
                if (typeof whoDidIt !== 'number' || whoDidIt <= 0) {
                    whoDidIt = null
                    body.trigger = trigger
                }
                await app.db.controllers.AuditLog.teamLog(teamId, whoDidIt, event, body)
            } catch (error) {
                console.warn('Failed to log team scope audit event', event, error)
            }
        }
        return {
            team,
            application,
            project,
            billing,
            tables,
            timeseries,
            gitToken,
            library,
            schemas
        }
    }
}
