import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { FEATURE_CONFIGS, buildFeatureChecks } from '../../../../frontend/src/composables/FeatureChecks.ts'

function platformState ({ features = {}, settingsFeatures = {}, posthogFlags = {} } = {}) {
    return { features, settings: { features: settingsFeatures }, posthogFlags }
}

function team ({ features = {}, enableAllFeatures = false, teamFeatures } = {}) {
    const result = { type: { properties: { features, enableAllFeatures } } }
    if (teamFeatures) {
        result.properties = { features: teamFeatures }
    }
    return result
}

function apiTeam ({ features = {}, enableAllFeatures = false, teamFeatures = {} } = {}) {
    return {
        properties: { features: { ...teamFeatures } },
        type: { properties: { features: { ...features, ...teamFeatures }, enableAllFeatures } }
    }
}

describe('buildFeatureChecks', () => {
    describe('platform AND team features', () => {
        // isPrivateRegistryFeatureEnabled -> platformKey/teamKey 'npm'
        test('enabled only when both platform and team are enabled', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                team({ features: { npm: true } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(true)
            expect(checks.isPrivateRegistryFeatureEnabledForPlatform).toBe(true)
            expect(checks.isPrivateRegistryFeatureEnabledForTeam).toBe(true)
        })

        test('disabled when only platform is enabled', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                team({ features: { npm: false } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(false)
        })

        test('disabled when only team is enabled', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: false } }),
                team({ features: { npm: true } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(false)
        })

        test('disabled when neither is enabled', () => {
            const checks = buildFeatureChecks(platformState(), team())
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(false)
        })
    })

    describe('team-only features', () => {
        // isDeviceGroupsFeatureEnabled -> teamKey 'deviceGroups'
        test('follows the team flag and has no platform check', () => {
            const checks = buildFeatureChecks(platformState(), team({ features: { deviceGroups: true } }))
            expect(checks.isDeviceGroupsFeatureEnabled).toBe(true)
            expect(checks.isDeviceGroupsFeatureEnabledForTeam).toBe(true)
            expect(checks.isDeviceGroupsFeatureEnabledForPlatform).toBeUndefined()
        })

        test('disabled when the team flag is off', () => {
            const checks = buildFeatureChecks(platformState(), team({ features: { deviceGroups: false } }))
            expect(checks.isDeviceGroupsFeatureEnabled).toBe(false)
        })

        test('enabled via team enableAllFeatures', () => {
            const checks = buildFeatureChecks(platformState(), team({ enableAllFeatures: true }))
            expect(checks.isDeviceGroupsFeatureEnabled).toBe(true)
        })
    })

    describe('platform-only features', () => {
        // isCertifiedNodesFeatureEnabled -> platformKey 'certifiedNodes'
        test('follows the platform flag and has no team check', () => {
            const checks = buildFeatureChecks(platformState({ features: { certifiedNodes: true } }), team())
            expect(checks.isCertifiedNodesFeatureEnabled).toBe(true)
            expect(checks.isCertifiedNodesFeatureEnabledForPlatform).toBe(true)
            expect(checks.isCertifiedNodesFeatureEnabledForTeam).toBeUndefined()
        })

        test('disabled when the platform flag is off', () => {
            const checks = buildFeatureChecks(platformState({ features: { certifiedNodes: false } }), team())
            expect(checks.isCertifiedNodesFeatureEnabled).toBe(false)
        })
    })

    describe('opt-out team check', () => {
        // isSharedLibraryFeatureEnabled -> keys 'shared-library', optOut: true
        test('enabled by default when the team flag is undefined', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { 'shared-library': true } }),
                team()
            )
            expect(checks.isSharedLibraryFeatureEnabled).toBe(true)
        })

        test('disabled only when the team explicitly sets it false', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { 'shared-library': true } }),
                team({ features: { 'shared-library': false } })
            )
            expect(checks.isSharedLibraryFeatureEnabled).toBe(false)
        })

        test('still gated by the platform flag', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { 'shared-library': false } }),
                team()
            )
            expect(checks.isSharedLibraryFeatureEnabled).toBe(false)
        })
    })

    describe('per-team feature overrides', () => {
        test('a per-team false disables an opt-out feature the team type allows', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { ai: true } }),
                team({ teamFeatures: { ai: false } })
            )
            expect(checks.isAiFeatureEnabled).toBe(false)
            expect(checks.isAiFeatureEnabledForTeam).toBe(false)
        })

        test('a per-team false wins over enableAllFeatures', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                team({ enableAllFeatures: true, teamFeatures: { npm: false } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(false)
        })

        test('a per-team true enables a feature the team type does not grant', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                team({ features: { npm: false }, teamFeatures: { npm: true } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(true)
        })

        test('an unrelated per-team key leaves the team type in charge', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                team({ features: { npm: true }, teamFeatures: { ai: false } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(true)
        })

        test('a per-team false on a dependency gates the dependent feature', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { ai: true, expertAssistant: true } }),
                team({ teamFeatures: { ai: false } })
            )
            expect(checks.isExpertAssistantFeatureEnabled).toBe(false)
            expect(checks.isExpertInsightsFeatureEnabled).toBe(false)
        })

        test('enableAllFeatures no longer overrides a flattened per-team false', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { ai: true, expertAssistant: true } }),
                apiTeam({ enableAllFeatures: true, teamFeatures: { ai: false } })
            )
            expect(checks.isAiFeatureEnabled).toBe(false)
            expect(checks.isExpertAssistantFeatureEnabled).toBe(false)
        })

        test('enableAllFeatures still applies when the team sets no override', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                apiTeam({ enableAllFeatures: true })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(true)
        })

        test('a flattened per-team true stays enabled', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: true } }),
                apiTeam({ features: { npm: false }, teamFeatures: { npm: true } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(true)
        })

        test('the platform flag still gates a per-team true', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { npm: false } }),
                team({ teamFeatures: { npm: true } })
            )
            expect(checks.isPrivateRegistryFeatureEnabled).toBe(false)
        })
    })

    describe('platformSource: settings', () => {
        // isHTTPBearerTokensFeatureEnabled -> platformKey 'httpBearerTokens' from settings.features
        test('reads the platform flag from settings.features', () => {
            const checks = buildFeatureChecks(
                platformState({ settingsFeatures: { httpBearerTokens: true } }),
                team({ features: { teamHttpSecurity: true } })
            )
            expect(checks.isHTTPBearerTokensFeatureEnabled).toBe(true)
        })

        test('ignores the same key on the plain features object', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { httpBearerTokens: true } }),
                team({ features: { teamHttpSecurity: true } })
            )
            expect(checks.isHTTPBearerTokensFeatureEnabled).toBe(false)
        })
    })

    describe('platformSource: settingsRoot', () => {
        function platformStateWithSettings (settings = {}) {
            return { features: {}, settings, posthogFlags: {} }
        }

        // isTelemetryEnabled -> platformKey 'telemetry:enabled' from the settings root
        test('reads the platform flag from the settings root', () => {
            const checks = buildFeatureChecks(platformStateWithSettings({ 'telemetry:enabled': true }), team())
            expect(checks.isTelemetryEnabled).toBe(true)
        })

        test('defaults to false when the key is missing', () => {
            const checks = buildFeatureChecks(platformStateWithSettings({}), team())
            expect(checks.isTelemetryEnabled).toBe(false)
        })
    })

    describe('platformDefault', () => {
        function platformStateWithSettings (settings = {}) {
            return { features: {}, settings, posthogFlags: {} }
        }

        // isTelemetryAnonymized -> platformKey 'telemetry:anonymize', platformDefault: true
        test('defaults to true when the key is missing', () => {
            const checks = buildFeatureChecks(platformStateWithSettings({}), team())
            expect(checks.isTelemetryAnonymized).toBe(true)
        })

        test('is false only when the key is explicitly false', () => {
            const checks = buildFeatureChecks(platformStateWithSettings({ 'telemetry:anonymize': false }), team())
            expect(checks.isTelemetryAnonymized).toBe(false)
        })

        test('is true when the key is explicitly true', () => {
            const checks = buildFeatureChecks(platformStateWithSettings({ 'telemetry:anonymize': true }), team())
            expect(checks.isTelemetryAnonymized).toBe(true)
        })
    })

    describe('dependency gates', () => {
        // isExpertAssistantFeatureEnabled -> optOut, dependsOnPlatform 'ai', dependsOnTeam 'ai' (optOut)
        const enabledState = platformState({ features: { expertAssistant: true, ai: true } })

        test('enabled when the feature and its ai dependencies are enabled', () => {
            const checks = buildFeatureChecks(enabledState, team({ features: { expertAssistant: true, ai: true } }))
            expect(checks.isExpertAssistantFeatureEnabled).toBe(true)
        })

        test('forced false when the platform ai dependency is missing', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { expertAssistant: true } }),
                team({ features: { expertAssistant: true, ai: true } })
            )
            expect(checks.isExpertAssistantFeatureEnabled).toBe(false)
        })

        test('forced false when the team ai dependency is explicitly disabled', () => {
            const checks = buildFeatureChecks(enabledState, team({ features: { expertAssistant: true, ai: false } }))
            expect(checks.isExpertAssistantFeatureEnabled).toBe(false)
        })
    })

    describe('ai onboarding', () => {
        // Decided by the server and sent on the team, so the frontend doesn't rebuild the rule
        const allFlagsOn = platformState({ features: { aiOnboarding: true, expertAssistant: true, ai: true, externalBroker: true } })

        test('enabled when the server says the team is offered AI onboarding', () => {
            const checks = buildFeatureChecks(platformState(), { ...team(), aiOnboarding: true })
            expect(checks.isAiOnboardingFeatureEnabled).toBe(true)
        })

        test('disabled when the server says it is not, whatever the platform flags', () => {
            const checks = buildFeatureChecks(allFlagsOn, { ...team({ features: { teamBroker: true } }), aiOnboarding: false })
            expect(checks.isAiOnboardingFeatureEnabled).toBe(false)
        })

        test('disabled when the team has no answer yet', () => {
            expect(buildFeatureChecks(allFlagsOn, team({ features: { teamBroker: true } })).isAiOnboardingFeatureEnabled).toBe(false)
            expect(buildFeatureChecks(allFlagsOn, null).isAiOnboardingFeatureEnabled).toBe(false)
        })
    })

    describe('posthogKey', () => {
        // No feature uses a PostHog flag, so these tests add one for the duration of the test
        const config = { output: 'isExampleFeatureEnabled', platformKey: 'example', teamKey: 'example', posthogKey: 'EXAMPLE_FLAG' }
        const fullyEnabledState = platformState({ features: { example: true } })
        const fullyEnabledTeam = team({ features: { example: true } })

        beforeEach(() => {
            FEATURE_CONFIGS.push(config)
        })

        afterEach(() => {
            FEATURE_CONFIGS.splice(FEATURE_CONFIGS.indexOf(config), 1)
            delete window.posthog
        })

        describe('when PostHog is available', () => {
            beforeEach(() => {
                window.posthog = {}
            })

            test('the flag value overrides a false platform/team result', () => {
                const checks = buildFeatureChecks(
                    platformState({ posthogFlags: { EXAMPLE_FLAG: true } }),
                    team()
                )
                expect(checks.isExampleFeatureEnabled).toBe(true)
            })

            test('a false flag overrides an otherwise-enabled platform/team result', () => {
                const checks = buildFeatureChecks(
                    platformState({ features: { example: true }, posthogFlags: { EXAMPLE_FLAG: false } }),
                    fullyEnabledTeam
                )
                expect(checks.isExampleFeatureEnabled).toBe(false)
            })

            test('a missing flag resolves to false', () => {
                const checks = buildFeatureChecks(fullyEnabledState, fullyEnabledTeam)
                expect(checks.isExampleFeatureEnabled).toBe(false)
            })
        })

        describe('when PostHog is unavailable', () => {
            test('falls back to the enabled platform/team result, ignoring the flag', () => {
                const checks = buildFeatureChecks(
                    platformState({ features: { example: true }, posthogFlags: { EXAMPLE_FLAG: false } }),
                    fullyEnabledTeam
                )
                expect(checks.isExampleFeatureEnabled).toBe(true)
            })

            test('falls back to the disabled platform/team result', () => {
                const checks = buildFeatureChecks(
                    platformState({ posthogFlags: { EXAMPLE_FLAG: true } }),
                    fullyEnabledTeam
                )
                expect(checks.isExampleFeatureEnabled).toBe(false)
            })
        })
    })

    describe('isMcpThirdPartyFeatureEnabled', () => {
        const enabledState = platformState({ features: { mcpThirdParty: true, ai: true } })

        afterEach(() => {
            delete window.posthog
        })

        test('ignores PostHog and follows the platform/team result', () => {
            window.posthog = {}
            expect(buildFeatureChecks(enabledState, team()).isMcpThirdPartyFeatureEnabled).toBe(true)
        })

        test('stays off when the team opts out, even with PostHog available', () => {
            window.posthog = {}
            const checks = buildFeatureChecks(
                platformState({ features: { mcpThirdParty: true, ai: true }, posthogFlags: { MCP_THIRD_PARTY: true } }),
                team({ teamFeatures: { mcpThirdParty: false } })
            )
            expect(checks.isMcpThirdPartyFeatureEnabled).toBe(false)
        })
    })

    describe('isJsonSchemasFeatureEnabled', () => {
        afterEach(() => {
            delete window.posthog
        })

        test('ignores PostHog and follows the schemas platform and team type features', () => {
            window.posthog = {}
            const checks = buildFeatureChecks(
                platformState({ features: { schemas: true }, posthogFlags: { JSON_SCHEMAS: false } }),
                team({ features: { schemas: true } })
            )
            expect(checks.isJsonSchemasFeatureEnabled).toBe(true)
        })

        test('stays off when the team type does not have schemas, even with the PostHog flag on', () => {
            window.posthog = {}
            const checks = buildFeatureChecks(
                platformState({ features: { schemas: true }, posthogFlags: { JSON_SCHEMAS: true } }),
                team()
            )
            expect(checks.isJsonSchemasFeatureEnabled).toBe(false)
        })
    })

    describe('isTimeseriesFeatureEnabled', () => {
        afterEach(() => {
            delete window.posthog
        })

        test('follows the TIMESERIES flag when PostHog is available', () => {
            window.posthog = {}
            const checks = buildFeatureChecks(platformState({ posthogFlags: { TIMESERIES: true } }), team())
            expect(checks.isTimeseriesFeatureEnabled).toBe(true)
        })

        test('keeps the team type answer when the TIMESERIES flag is on', () => {
            window.posthog = {}
            const checks = buildFeatureChecks(platformState({ posthogFlags: { TIMESERIES: true } }), team())
            expect(checks.isTimeseriesFeatureEnabledForTeam).toBe(false)
        })

        test('follows the timeseries platform and team type features when PostHog is unavailable', () => {
            const checks = buildFeatureChecks(
                platformState({ features: { timeseries: true } }),
                team({ features: { timeseries: true } })
            )
            expect(checks.isTimeseriesFeatureEnabled).toBe(true)
        })
    })
})
