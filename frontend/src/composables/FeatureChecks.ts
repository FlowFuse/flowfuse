/**
 * Feature flag configuration array. Each entry defines how a feature's availability
 * is computed from platform settings and team type properties.
 *
 * For each entry, `buildFeatureChecks` produces up to three computed properties:
 *   - `{output}ForPlatform` - platform-level check result (only if `platformKey` is set)
 *   - `{output}ForTeam`     - team-level check result (only if `teamKey` is set)
 *   - `{output}`            - combined result (see combination rules below)
 *
 * @property {string} output - Name of the computed property for the combined result.
 *   Always required. Convention: `is{Feature}FeatureEnabled`.
 *
 * @property {string} [platformKey] - Key to look up in the platform features object
 *   (state.features). If truthy, the platform check passes.
 *
 * @property {string} [teamKey] - Key to look up in the team's own features
 *   (team.properties.features), falling back to the team type
 *   (team.type.properties.features) when the team has no value for it. A team
 *   value wins outright; otherwise the check passes if the team type value is
 *   truthy or the team type has `enableAllFeatures: true`.
 *
 * @property {boolean} [optOut=false] - Controls the default behavior of the team check.
 *   - `false` (default, opt-in): feature is disabled unless the team type explicitly
 *     enables it or has `enableAllFeatures: true`.
 *   - `true` (opt-out): feature is enabled by default. Only disabled if the team type
 *     explicitly sets it to `false`. If the property is `undefined`, it is treated as enabled.
 *   Only meaningful when `teamKey` is set. Ignored otherwise.
 *
 * @property {string} [platformSource] - Override where the platform value is read from.
 *   - `undefined` (default): reads from `state.features` (the platform feature flags)
 *   - `'settings'`: reads from `state.settings.features` instead (for features exposed
 *     through the settings object rather than the feature flags system)
 *   - `'settingsRoot'`: reads from `state.settings` directly (for top-level settings keys,
 *     e.g. `telemetry:enabled`, that aren't nested under `features`)
 *   Only meaningful when `platformKey` is set. Ignored otherwise.
 *
 * @property {boolean} [platformDefault] - Value to use when the platform key is missing
 *   (`undefined`), instead of the usual falsy default. Only meaningful for a platform-only
 *   check (`platformKey` set, no `teamKey`) — mirrors `optOut`'s "missing means enabled"
 *   behavior, but for the platform side.
 *
 * @property {string} [dependsOn] - The `output` name of another feature that must be
 *   enabled (combined check) for this feature to be enabled. If the referenced feature's
 *   combined result is `false`, this feature is forced to `false`.
 *   The dependency must appear earlier in the array to ensure it is computed first.
 *
 * @property {string} [dependsOnPlatform] - A platform feature key that must be enabled
 *   for this feature to be enabled. Checked directly against the platform features object,
 *   independent of whether the dependency has its own entry in FEATURE_CONFIGS.
 *
 * @property {string} [dependsOnPlatformSource] - Override where the `dependsOnPlatform`
 *   value is read from, same semantics as `platformSource`.
 *   Only meaningful when `dependsOnPlatform` is set. Ignored otherwise.
 *
 * @property {string} [dependsOnTeam] - A team feature key that must be enabled for this
 *   feature to be enabled. Checked directly against the team type properties.
 *
 * @property {string} [posthogKey] - PostHog feature-flag key. When PostHog is available
 *   (`window.posthog`), its flag value overrides the platform/team result; otherwise the
 *   platform/team result stands.
 *
 * @property {boolean} [dependsOnTeamOptOut] - Controls the default behavior of the
 *   `dependsOnTeam` check, same semantics as `optOut`.
 *   Only meaningful when `dependsOnTeam` is set. Ignored otherwise.
 *
 * Combination rules for the `{output}` property:
 *   - If both `platformKey` and `teamKey` are set: `platform AND team`
 *   - If only `platformKey` is set: `platform` only (platform-only feature)
 *   - If only `teamKey` is set: `team` only (team-only feature)
 *   - After the base combination, all `dependsOn*` gates are applied. If any
 *     dependency check fails, the combined result is forced to `false`.
 *   - If `posthogKey` is set and PostHog is available, its flag value overrides everything
 *     above; if PostHog is unavailable, the platform/team result (or `false`) is used.
 *
 * At least one of `platformKey` or `teamKey` must be provided.
 * `dependsOn`, `dependsOnPlatform`, and `dependsOnTeam` can be used together.
 */

interface FeatureConfig {
    output: string
    platformKey?: string
    teamKey?: string
    optOut?: boolean
    platformSource?: 'settings' | 'settingsRoot'
    platformDefault?: boolean
    dependsOn?: string
    dependsOnPlatform?: string
    dependsOnPlatformSource?: 'settings'
    dependsOnTeam?: string
    dependsOnTeamOptOut?: boolean
    posthogKey?: string
}

interface PlatformState {
    features?: Record<string, boolean>
    settings?: {
        features?: Record<string, boolean>
        [key: string]: unknown
    }
    posthogFlags?: Record<string, boolean>
}

interface TeamTypeProperties {
    features?: Record<string, boolean>
    enableAllFeatures?: boolean
}

interface Team {
    properties?: {
        features?: Record<string, boolean>
    }
    type?: {
        properties?: TeamTypeProperties
    }
    aiOnboarding?: boolean
}

type FeatureChecks = Record<string, boolean>

export const FEATURE_CONFIGS: FeatureConfig[] = [
    { output: 'isSharedLibraryFeatureEnabled', platformKey: 'shared-library', teamKey: 'shared-library', optOut: true },
    { output: 'isBlueprintsFeatureEnabled', platformKey: 'flowBlueprints', teamKey: 'flowBlueprints', optOut: true },
    { output: 'isCustomCatalogsFeatureEnabled', platformKey: 'customCatalogs', teamKey: 'customCatalogs', optOut: true },
    { output: 'isPrivateRegistryFeatureEnabled', platformKey: 'npm', teamKey: 'npm' },
    { output: 'isStaticAssetsFeatureEnabled', platformKey: 'staticAssets', teamKey: 'staticAssets' },
    { output: 'isHTTPBearerTokensFeatureEnabled', platformKey: 'httpBearerTokens', teamKey: 'teamHttpSecurity', platformSource: 'settings' },
    { output: 'isBOMFeatureEnabled', platformKey: 'bom', teamKey: 'bom' },
    { output: 'isTimelineFeatureEnabled', platformKey: 'projectHistory', teamKey: 'projectHistory' },
    { output: 'isMqttBrokerFeatureEnabled', platformKey: 'teamBroker', teamKey: 'teamBroker' },
    { output: 'isGitIntegrationFeatureEnabled', platformKey: 'gitIntegration', teamKey: 'gitIntegration' },
    { output: 'isInstanceResourcesFeatureEnabled', platformKey: 'instanceResources', teamKey: 'instanceResources' },
    { output: 'isTablesFeatureEnabled', platformKey: 'tables', teamKey: 'tables' },
    { output: 'isAiFeatureEnabled', platformKey: 'ai', teamKey: 'ai', optOut: true },
    { output: 'isExpertAssistantFeatureEnabled', platformKey: 'expertAssistant', teamKey: 'expertAssistant', optOut: true, dependsOnPlatform: 'ai', dependsOnTeam: 'ai', dependsOnTeamOptOut: true },
    { output: 'isExpertInsightsFeatureEnabled', platformKey: 'expertInsights', teamKey: 'expertInsights', optOut: true, dependsOnPlatform: 'ai', dependsOnTeam: 'ai', dependsOnTeamOptOut: true },
    {
        output: 'isGeneratedSnapshotDescriptionFeatureEnabled',
        platformKey: 'generatedSnapshotDescription',
        teamKey: 'generatedSnapshotDescription',
        dependsOnPlatform: 'ai',
        dependsOnTeam: 'ai',
        dependsOnTeamOptOut: true
    },
    {
        output: 'isMcpThirdPartyFeatureEnabled',
        platformKey:
            'mcpThirdParty',
        teamKey: 'mcpThirdParty',
        optOut: true,
        dependsOnPlatform: 'ai',
        dependsOnTeam: 'ai',
        dependsOnTeamOptOut: true,
        posthogKey: 'MCP_THIRD_PARTY'
    },
    { output: 'isApplicationsRBACFeatureEnabled', platformKey: 'rbacApplication', teamKey: 'rbacApplication' },
    { output: 'isJsonSchemasFeatureEnabled', platformKey: 'schemas', teamKey: 'schemas', posthogKey: 'JSON_SCHEMAS' },
    { output: 'isTimeseriesFeatureEnabled', platformKey: 'timeseries', teamKey: 'timeseries', posthogKey: 'TIMESERIES' },

    // Team-only
    { output: 'isDeviceGroupsFeatureEnabled', teamKey: 'deviceGroups' },

    // Platform-only
    { output: 'isCertifiedNodesFeatureEnabled', platformKey: 'certifiedNodes' },
    { output: 'isFlowFuseNodesFeatureEnabled', platformKey: 'ffNodes' },
    { output: 'isInstanceAutoStackUpdateFeatureEnabled', platformKey: 'autoStackUpdate' },
    { output: 'isDevOpsPipelinesFeatureEnabled', platformKey: 'devops-pipelines' },
    { output: 'isExternalMqttBrokerFeatureEnabled', platformKey: 'externalBroker' },
    { output: 'isExpertInsightsMqttFeatureEnabled', platformKey: 'expertInsightsMqtt', dependsOnPlatform: 'externalBroker' },
    { output: 'isExpertPlatformAutomationFeatureEnabled', platformKey: 'expertPlatformAutomation' },

    // Platform-only, read from the settings response rather than the feature flags object
    { output: 'isTelemetryEnabled', platformKey: 'telemetry:enabled', platformSource: 'settingsRoot' },
    { output: 'isTelemetryAnonymized', platformKey: 'telemetry:anonymize', platformSource: 'settingsRoot', platformDefault: true },
    { output: 'isRemoteInstanceFeatureEnabled', platformKey: 'remoteInstances', platformDefault: true }
]

function isPostHogAvailable (): boolean {
    return !!window.posthog
}

function isPlatformFeatureEnabled (state: PlatformState, platformKey: string, platformSource?: 'settings' | 'settingsRoot', platformDefault?: boolean): boolean {
    const source = platformSource === 'settings'
        ? state.settings?.features
        : platformSource === 'settingsRoot'
            ? state.settings
            : state.features
    const flag = source?.[platformKey]
    if (flag === undefined && platformDefault !== undefined) {
        return platformDefault
    }
    return !!flag
}

function isTeamFeatureEnabled (team: Team | null | undefined, teamKey: string, optOut?: boolean): boolean {
    const teamFeatures = team?.properties?.features
    if (teamFeatures && Object.hasOwn(teamFeatures, teamKey)) {
        return !!teamFeatures[teamKey]
    }
    if (optOut) {
        const flag = team?.type?.properties?.features?.[teamKey]
        return (flag === undefined || !!flag) || !!team?.type?.properties?.enableAllFeatures
    }
    return !!team?.type?.properties?.features?.[teamKey] || !!team?.type?.properties?.enableAllFeatures
}

function applyDependencyGates (
    checks: FeatureChecks,
    output: string,
    config: FeatureConfig,
    state: PlatformState,
    team: Team | null | undefined
): void {
    if (config.dependsOn && !checks[config.dependsOn]) {
        checks[output] = false
    }
    if (config.dependsOnPlatform && !isPlatformFeatureEnabled(state, config.dependsOnPlatform, config.dependsOnPlatformSource)) {
        checks[output] = false
    }
    if (config.dependsOnTeam && !isTeamFeatureEnabled(team, config.dependsOnTeam, config.dependsOnTeamOptOut)) {
        checks[output] = false
    }
}

export function buildFeatureChecks (state: PlatformState, team: Team | null | undefined): FeatureChecks {
    const checks: FeatureChecks = {}
    const posthogFlags = state.posthogFlags ?? {}

    for (const config of FEATURE_CONFIGS) {
        const { output, platformKey, teamKey, optOut, platformSource, platformDefault, posthogKey } = config
        const platformCheckKey = `${output}ForPlatform`
        const teamCheckKey = `${output}ForTeam`

        if (platformKey) {
            checks[platformCheckKey] = isPlatformFeatureEnabled(state, platformKey, platformSource, platformDefault)
        }

        if (teamKey) {
            checks[teamCheckKey] = isTeamFeatureEnabled(team, teamKey, optOut)
        }

        if (platformKey && teamKey) {
            checks[output] = checks[platformCheckKey] && checks[teamCheckKey]
        } else if (platformKey) {
            checks[output] = checks[platformCheckKey]
        } else if (teamKey) {
            checks[output] = checks[teamCheckKey]
        }

        applyDependencyGates(checks, output, config, state, team)

        if (posthogKey && isPostHogAvailable()) {
            checks[output] = !!posthogFlags[posthogKey]
        }
    }

    // Decided by the server, which uses the same answer at signup to leave the team empty
    checks.isAiOnboardingFeatureEnabled = !!team?.aiOnboarding

    return checks
}
