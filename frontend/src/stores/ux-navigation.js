import {
    BookOpenIcon, ChartBarIcon, ChartPieIcon, ChatBubbleOvalLeftEllipsisIcon, ChevronLeftIcon, CircleStackIcon, CodeBracketIcon, Cog8ToothIcon,
    ComputerDesktopIcon, CpuChipIcon, CurrencyDollarIcon,
    HomeIcon, LockClosedIcon, PresentationChartLineIcon, RectangleGroupIcon, RectangleStackIcon,
    RssIcon, SwatchIcon, TableCellsIcon, UserGroupIcon, UsersIcon
} from '@heroicons/vue/24/outline'
import { defineStore } from 'pinia'

import DeviceGroupOutlineIcon from '../components/icons/DeviceGroupOutline.js'
import PipelinesIcon from '../components/icons/Pipelines.js'
import ProjectsIcon from '../components/icons/Projects.js'
import QueueIcon from '../components/icons/Queue.js'
import { hasALowerOrEqualTeamRoleThan, hasAMinimumTeamRoleOf, hasPermission } from '../composables/Permissions.js'
import { Roles } from '../utils/roles.js'

import { useAccountSettingsStore } from './account-settings.js'
import { useContextStore } from './context.js'
import { useUxStore } from './ux.js'

export const useUxNavigationStore = defineStore('ux-navigation', {
    state: () => ({
        mainNav: {
            context: 'team',
            backToButton: null
        }
    }),
    getters: {
        mainNavContexts (state) {
            const contextStore = useContextStore()
            const team = contextStore.team
            const teamMembership = contextStore.teamMembership
            const isTrialAccountExpired = contextStore.isTrialAccountExpired

            const accountSettingsStore = useAccountSettingsStore()
            const accountFeatures = accountSettingsStore.features
            const features = accountSettingsStore.featuresCheck
            const requiresBilling = accountSettingsStore.requiresBilling

            const uxStore = useUxStore()
            const isNewlyCreatedUser = uxStore.isNewlyCreatedUser
            const userActions = uxStore.userActions

            const adminContext = [
                {
                    entries: [
                        {
                            label: 'Back to Dashboard',
                            to: { name: 'home' },
                            tag: 'back',
                            icon: ChevronLeftIcon
                        }
                    ]
                },
                {
                    title: 'Admin',
                    entries: [
                        {
                            label: 'Overview',
                            to: { name: 'admin-overview' },
                            tag: 'admin-overview',
                            icon: RectangleStackIcon
                        },
                        {
                            label: 'Users',
                            to: { name: 'admin-users' },
                            tag: 'admin-users',
                            icon: UsersIcon
                        },
                        {
                            label: 'Teams',
                            to: { name: 'admin-teams' },
                            tag: 'admin-teams',
                            icon: UserGroupIcon
                        },
                        {
                            label: 'Audit Log',
                            to: { name: 'admin-audit-logs' },
                            tag: 'admin-auditlog',
                            icon: QueueIcon
                        },
                        {
                            label: 'Notifications Hub',
                            to: { name: 'admin-notifications-hub' },
                            tag: 'notifications-hub',
                            icon: ChatBubbleOvalLeftEllipsisIcon
                        }
                    ]
                },
                {
                    title: 'Setup',
                    entries: [
                        {
                            label: 'Team Types',
                            to: { name: 'admin-team-types' },
                            tag: 'admin-teamtypes',
                            icon: SwatchIcon
                        },
                        {
                            label: 'Instance Types',
                            to: { name: 'admin-instance-types' },
                            tag: 'admin-instancetypes',
                            icon: SwatchIcon
                        },
                        {
                            label: 'Stacks',
                            to: { name: 'admin-stacks' },
                            tag: 'admin-stacks',
                            icon: ComputerDesktopIcon
                        },
                        {
                            label: 'Templates',
                            to: { name: 'admin-templates' },
                            tag: 'admin-templates',
                            icon: RectangleGroupIcon
                        },
                        {
                            label: 'Blueprints',
                            to: { name: 'admin-flow-blueprints' },
                            tag: 'admin-flow-blueprints',
                            icon: RectangleGroupIcon,
                            featureUnavailable: !features.isBlueprintsFeatureEnabledForPlatform
                        },
                        {
                            label: 'FlowFuse Nodes',
                            to: { name: 'admin-certified-nodes' },
                            tag: 'admin-certified-nodes',
                            icon: RectangleStackIcon,
                            hidden: features.isCertifiedNodesFeatureEnabledForPlatform
                        }
                    ]
                },
                {
                    title: 'General',
                    entries: [
                        {
                            label: 'Settings',
                            to: { name: 'admin-settings' },
                            tag: 'admin-settings',
                            icon: Cog8ToothIcon
                        }
                    ]
                }
            ]

            const userContext = [
                {
                    entries: [
                        {
                            label: 'Back to Dashboard',
                            to: { name: 'home' },
                            tag: 'back',
                            icon: ChevronLeftIcon
                        }
                    ]
                },
                {
                    title: 'User Settings',
                    entries: [
                        {
                            label: 'Settings',
                            to: { name: 'user-settings-overview' },
                            tag: 'account-settings',
                            icon: Cog8ToothIcon
                        },
                        {
                            label: 'Teams',
                            to: { name: 'user-settings-teams' },
                            tag: 'account-teams',
                            icon: UserGroupIcon
                        },
                        {
                            label: 'Security',
                            to: { name: 'user-settings-security' },
                            tag: 'account-security',
                            icon: LockClosedIcon
                        }
                    ]
                }
            ]

            const teamContext = team
                ? [
                    {
                        title: '',
                        hidden: !hasAMinimumTeamRoleOf(Roles.Viewer, teamMembership),
                        entries: [
                            {
                                label: 'Home',
                                to: {
                                    name: 'team-home',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-home',
                                icon: HomeIcon,
                                disabled: requiresBilling
                            }
                        ]
                    },
                    {
                        title: 'Instances',
                        hidden: !hasAMinimumTeamRoleOf(Roles.Viewer, teamMembership),
                        entries: [
                            {
                                label: 'Hosted Instances',
                                to: {
                                    name: 'team-hosted-instances',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-instances',
                                icon: ProjectsIcon,
                                featureUnavailable: !features.isHostedInstancesEnabledForTeam,
                                disabled: requiresBilling
                            },
                            {
                                label: 'Remote Instances',
                                to: {
                                    name: 'team-remote-instances',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-devices',
                                icon: CpuChipIcon,
                                disabled: requiresBilling,
                                alert: isNewlyCreatedUser && !userActions.hasOpenedDeviceEditor
                                    ? {
                                        title: 'Connect to Device Agent',
                                        url: 'https://flowfuse.com/docs/device-agent/introduction/'
                                    }
                                    : null
                            }
                        ]
                    },
                    {
                        title: 'Operations',
                        hidden: !hasAMinimumTeamRoleOf(Roles.Viewer, teamMembership),
                        entries: [
                            {
                                label: 'Applications',
                                to: {
                                    name: 'team-applications',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-applications',
                                icon: RectangleGroupIcon,
                                disabled: requiresBilling
                            },
                            {
                                label: 'Dashboards',
                                to: {
                                    name: 'team-dashboards',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-dashboards',
                                icon: ChartPieIcon,
                                disabled: requiresBilling
                            },
                            {
                                label: 'Groups',
                                to: {
                                    name: 'device-groups',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'device-groups',
                                icon: DeviceGroupOutlineIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isDeviceGroupsFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership)
                            },
                            {
                                label: 'Pipelines',
                                to: {
                                    name: 'team-pipelines',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-pipelines',
                                icon: PipelinesIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isDevOpsPipelinesFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership)
                            },
                            {
                                label: 'Bill Of Materials',
                                to: {
                                    name: 'team-bom',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-bom',
                                icon: TableCellsIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isBOMFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Owner, teamMembership)
                            },
                            {
                                label: 'Brokers',
                                to: { name: 'team-brokers', params: { team_slug: team.slug } },
                                tag: 'team-brokers',
                                icon: RssIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isMqttBrokerFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership) && features.isMqttBrokerFeatureEnabledForPlatform
                            },
                            {
                                label: 'Performance',
                                to: { name: 'team-performance', params: { team_slug: team.slug } },
                                tag: 'team-performance',
                                icon: ChartBarIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isInstanceResourcesFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership) && features.isInstanceResourcesFeatureEnabledForPlatform
                            },
                            {
                                label: 'Tables',
                                to: { name: 'team-tables', params: { team_slug: team.slug } },
                                tag: 'team-tables',
                                icon: CircleStackIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isTablesFeatureEnabled,
                                hidden: hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership) && features.isTablesFeatureEnabledForPlatform
                            },
                            {
                                label: 'Schemas',
                                to: { name: 'team-schemas', params: { team_slug: team.slug } },
                                tag: 'team-schemas',
                                icon: CodeBracketIcon,
                                disabled: requiresBilling,
                                // the filter below keeps entries whose `hidden` is truthy
                                hidden: features.isJsonSchemasFeatureEnabled
                            },
                            {
                                label: 'Time-Series',
                                to: { name: 'team-timeseries', params: { team_slug: team.slug } },
                                tag: 'team-timeseries',
                                icon: PresentationChartLineIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isTimeseriesFeatureEnabledForPlatform || !features.isTimeseriesFeatureEnabledForTeam,
                                hidden: features.isTimeseriesFeatureEnabled && hasALowerOrEqualTeamRoleThan(Roles.Member, teamMembership)
                            }
                        ]
                    },
                    {
                        title: 'Team Management',
                        hidden: !hasAMinimumTeamRoleOf(Roles.Viewer, teamMembership),
                        entries: [
                            {
                                label: 'Library',
                                to: {
                                    name: 'team-library',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'shared-library',
                                icon: BookOpenIcon,
                                disabled: requiresBilling,
                                featureUnavailable: !features.isSharedLibraryFeatureEnabledForPlatform || !features.isSharedLibraryFeatureEnabledForTeam
                            },
                            {
                                label: 'Members',
                                to: {
                                    name: 'team-members',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-members',
                                icon: UsersIcon,
                                alert: (() => {
                                    const teamAge = new Date().getTime() - new Date(team.createdAt).getTime()
                                    const fourteenDaysInMs = 14 * 24 * 60 * 60 * 1000

                                    if (isTrialAccountExpired) {
                                        return null
                                    }

                                    if (team.memberCount === 1 && teamAge < fourteenDaysInMs) {
                                        return {
                                            title: 'Add a team member and start collaborating!'
                                        }
                                    }

                                    return null
                                })()
                            }
                        ]
                    },
                    {
                        title: 'Team Admin',
                        hidden: !hasAMinimumTeamRoleOf(Roles.Viewer, teamMembership),
                        permission: '',
                        entries: [
                            {
                                label: 'Audit Log',
                                to: {
                                    name: 'team-audit-log',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-audit',
                                icon: QueueIcon,
                                disabled: requiresBilling,
                                permission: 'team:edit'
                            },
                            {
                                label: 'Billing',
                                to: {
                                    name: 'team-billing',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-billing',
                                icon: CurrencyDollarIcon,
                                hidden: (() => {
                                    // hide menu entry for non-billing setups
                                    if (requiresBilling) {
                                        return true
                                    }

                                    // team members that are part of teams that have suspended/no billing setup are forcibly redirected
                                    // to the billing page (even if they don't have permissions to normally access the billing page)
                                    return !!accountFeatures?.billing && hasPermission('team:edit', teamMembership)
                                })()
                            },
                            {
                                label: 'Team Settings',
                                to: {
                                    name: 'team-settings',
                                    params: { team_slug: team.slug }
                                },
                                tag: 'team-settings',
                                icon: Cog8ToothIcon,
                                permission: 'team:edit'
                            }
                        ]
                    }
                ]
                : []

            const backContext = team
                ? [
                    {
                        entries: [
                            state.mainNav.backToButton
                        ]
                    }
                ]
                : []

            return {
                team: teamContext,
                admin: adminContext,
                user: userContext,
                back: backContext,
                none: []
            }
        },
        mainNavContext (state) {
            const contextStore = useContextStore()
            const team = contextStore.team
            const teamMembership = contextStore.teamMembership

            if (!team && !['admin', 'user'].includes(state.mainNav.context)) {
                // todo this compensates for a brief moment after logging in where we don't have a team loaded and can't properly
                //  generate menu links. This should be addressed by implementing an application service that bootstrap's the
                //  app and hydrates vuex stores before attempting to render any data
                return []
            }

            return this.mainNavContexts[state.mainNav.context]
                .map(category => {
                    // filter hidden entries
                    category.entries = category.entries.filter(entry => (!!entry && entry?.hidden) ?? true)

                    // filter entries without permission
                    category.entries = category.entries.filter(entry => {
                        const hasPermissionKey = Object.prototype.hasOwnProperty.call(entry, 'permission')
                        if (hasPermissionKey && entry.permission.length > 0) {
                            return hasPermission(entry.permission, teamMembership)
                        } return true
                    })

                    return category
                })
                .filter(category => { // filter categories without permission
                    const hasPermissionKey = Object.prototype.hasOwnProperty.call(category, 'permission')
                    if (hasPermissionKey && category.permission.length > 0) {
                        return hasPermission(category.permission, teamMembership)
                    } return true
                })
                .filter(category => Object.prototype.hasOwnProperty.call(category, 'hidden') ? !category.hidden : true) // filter hidden categories
                .filter(category => category.entries.length > 0) // filter categories without entries
        }
    },
    actions: {
        setMainNavContext (context) { this.mainNav.context = context },
        setMainNavBackButton (button) { this.mainNav.backToButton = button }
    }
})
