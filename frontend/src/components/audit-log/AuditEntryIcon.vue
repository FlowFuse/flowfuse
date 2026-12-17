<template>
    <LockClosedIcon v-if="icon === 'security'" class="ff-icon" />
    <Cog8ToothIcon v-else-if="icon === 'settings'" class="ff-icon" />
    <NodeRedIcon v-else-if="icon === 'nodered'" class="ff-icon text-red-700" />
    <ProjectIcon v-else-if="icon === 'project'" class="ff-icon text-red-700" />
    <RectangleGroupIcon v-else-if="icon === 'template'" class="ff-icon text-red-700" />
    <PipelineIcon v-else-if="icon === 'pipeline'" class="ff-icon text-indigo-600" />
    <CpuChipIcon v-else-if="icon === 'device'" class="ff-icon text-blue-700" />
    <BeakerIcon v-else-if="icon === 'beaker'" class="ff-icon text-yellow-600" />
    <DeviceGroupSolidIcon v-else-if="icon === 'device-group'" class="ff-icon text-teal-700" />
    <UserIcon v-else-if="icon === 'user'" class="ff-icon text-green-700" />
    <ClockIcon v-else-if="icon === 'clock'" class="ff-icon text-purple-700" />
    <ArrowRightOnRectangleIcon v-else-if="icon === 'login'" class="ff-icon text-blue-700" />
    <ArrowLeftOnRectangleIcon v-else-if="icon === 'logout'" class="ff-icon text-gray-600" />
    <EnvelopeIcon v-else-if="icon === 'mail'" class="ff-icon text-green-700" />
    <UserGroupIcon v-else-if="icon === 'users'" class="ff-icon text-teal-700" />
    <ComputerDesktopIcon v-else-if="icon === 'stacks'" class="ff-icon text-red-700" />
    <SwatchIcon v-else-if="icon === 'project-types'" class="ff-icon text-red-700" />
    <IdentificationIcon v-else-if="icon === 'user-profile'" class="ff-icon text-green-700" />
    <ExclamationCircleIcon v-else-if="icon === 'error'" class="ff-icon text-red-500" />
    <TicketIcon v-else-if="icon === 'token'" class="ff-icon text-blue-500" />
    <ExclamationTriangleIcon v-else-if="icon === 'resource'" class="ff-icon text-yellow-500" />
    <CurrencyDollarIcon v-else-if="icon === 'billing'" class="ff-icon text-yellow-500" />
    <KeyIcon v-else-if="icon === 'key'" class="ff-icon text-green-700" />
    <KeyIcon v-else-if="icon === 'overage'" class="ff-icon text-red-700" />
    <PuzzlePieceIcon v-else-if="icon === 'package'" class="ff-icon text-green-700" />
    <CircleStackIcon v-else-if="icon == 'tables'" class="ff-icon text-green-700" />
    <KeyIcon v-else-if="icon === 'gitops'" class="ff-icon text-green-700" />
    <BookOpenIcon v-else-if="icon === 'library'" class="ff-icon text-green-700" />
    <DocumentCheckIcon v-else-if="icon === 'schemas'" class="ff-icon text-green-700" />
    <PresentationChartLineIcon v-else-if="icon === 'timeseries'" class="ff-icon text-green-700" />
    <InformationCircleIcon v-else class="ff-icon text-gray-600" />
</template>

<script>

import {
    ArrowLeftOnRectangleIcon, ArrowRightOnRectangleIcon, BeakerIcon, BookOpenIcon, CircleStackIcon, ClockIcon,
    Cog8ToothIcon, ComputerDesktopIcon, CpuChipIcon, CurrencyDollarIcon, DocumentCheckIcon,
    EnvelopeIcon, ExclamationCircleIcon, ExclamationTriangleIcon,
    IdentificationIcon, InformationCircleIcon, KeyIcon, LockClosedIcon, PresentationChartLineIcon, PuzzlePieceIcon,
    RectangleGroupIcon, SwatchIcon, TicketIcon, UserGroupIcon, UserIcon
} from '@heroicons/vue/24/outline'

import DeviceGroupSolidIcon from '../icons/DeviceGroupSolid.js'
import NodeRedIcon from '../icons/NodeRed.js'
import PipelineIcon from '../icons/Pipelines.js'
import ProjectIcon from '../icons/Projects.js'

const iconMap = {
    error: [
        'error'
    ],
    nodered: [
        'crashed',
        'stopped',
        'safe-mode',
        'settings.update',
        'flows.set',
        'library.set',
        'nodes.install',
        'nodes.remove',
        'context.delete',
        'nr-assistant.inject'
    ],
    template: [
        'application.created',
        'application.updated',
        'application.deleted'
    ],
    project: [
        'project.created',
        'project.deleted',
        'project.duplicated',
        'project.started',
        'project.start-failed',
        'project.stopped',
        'project.restarted',
        'project.suspended',
        'project.protected',
        'project.unprotected'
    ],
    'project-types': [
        'platform.project-type.created',
        'platform.project-type.deleted',
        'platform.project-type.updated',
        'project.type.changed'
    ],
    stacks: [
        'platform.stack.created',
        'platform.stack.deleted',
        'platform.stack.updated',
        'project.stack.changed',
        'project.stack.restart'
    ],
    login: [
        'account.login',
        'auth.login' // node-red event
    ],
    logout: [
        'account.logout',
        'auth.logout', // node-red event
        'auth.login.revoke' // node-red event
    ],
    security: [
        'account.verify.auto-create-team',
        'account.verify.request-token',
        'account.verify.verify-token',
        'user.updated-password',
        'account.forgot-password',
        'account.reset-password',
        'account.mcp-refresh-token-replay'
    ],
    key: [
        'platform.license.applied',
        'platform.license.inspected',
        'platform.licence.apply',
        'platform.licence.inspect'
    ],
    overage: [
        'platform.license.overage'
    ],
    settings: [
        'project.copied',
        'project.imported',
        'platform.settings.updated',
        'platform.settings.update',
        'team.settings.updated',
        'team.agent-auto-deploy.enabled',
        'team.agent-auto-deploy.disabled',
        'team.ai.enabled',
        'team.ai.disabled',
        'team.mcp-third-party.enabled',
        'team.mcp-third-party.disabled',
        'project.settings.updated',
        'device.settings.updated',
        'team.type.changed'
    ],
    'user-profile': [
        'account.register',
        'user.updated-user',
        'users.updated-user',
        'team.user.role-changed',
        'user.roleChanged' // legacy event
    ],
    user: [
        'users.created-user',
        'users.deleted-user',
        'team.user.added',
        'team.user.removed',
        'user.added', // legacy event
        'user.removed' // legacy event
    ],
    users: [
        'team.created',
        'team.deleted',
        'platform.team.created',
        'platform.team.deleted',
        'users.auto-created-team'
    ],
    mail: [
        'user.invitation.accepted',
        'user.invitation.deleted',
        'team.user.invited',
        'team.user.uninvited',
        'team.user.invite.accepted',
        'team.user.invite.rejected',
        'user.invited', // legacy event
        'user.invite.accept', // legacy event
        'user.invitations.accept-invite', // legacy event
        'user.invite.delete', // legacy event
        'user.uninvited', // legacy event
        'user.invitations.delete-invite'
    ],
    billing: [
        'billing.session.completed',
        'billing.session.created',
        'billing.subscription.updated',
        'billing.subscription.deleted',
        'billing.subscription.credit-applied'
    ],
    clock: [
        'project.snapshot.created',
        'project.snapshot.updated',
        'project.device.snapshot.created',
        'project.snapshot.deleted',
        'project.snapshot.rollback',
        'project.snapshot.rolled-back',
        'project.snapshot.imported',
        'project.snapshot.exported',
        'project.snapshot.device-target-set',
        'project.snapshot.deviceTarget', // legacy event
        'application.device.snapshot.created',
        'application.device.snapshot.updated',
        'application.device.snapshot.deleted',
        'application.device.snapshot.exported',
        'application.device.snapshot.imported',
        'application.device.snapshot.device-target-set',
        'device.snapshot.target-set'
    ],
    device: [
        'project.device.unassigned',
        'project.device.assigned',
        'application.device.unassigned',
        'application.device.assigned',
        'team.device.created',
        'team.device.deleted',
        'team.device.bulk-deleted',
        'team.device.updated',
        'team.device.unassigned',
        'team.device.assigned',
        'team.device.credentials-generated',
        'team.device.credentialsGenerated', // legacy event
        'device.credentials.generated',
        'device.started',
        'device.start-failed',
        'device.restarted',
        'device.restart-failed',
        'device.suspended',
        'device.suspend-failed'
    ],
    'device-group': [
        'application.deviceGroup.created',
        'application.deviceGroup.updated',
        'application.deviceGroup.deleted',
        'application.deviceGroup.members.changed',
        'application.deviceGroup.settings.updated'
    ],
    beaker: [
        'team.device.developer-mode.enabled',
        'team.device.developer-mode.disabled',
        'team.device.remote-access.enabled',
        'team.device.remote-access.disabled',
        'device.developer-mode.enabled',
        'device.developer-mode.disabled',
        'device.remote-access.enabled',
        'device.remote-access.disabled'
    ],
    token: [
        'team.device.provisioning.created',
        'team.device.provisioning.updated',
        'team.device.provisioning.deleted',
        'project.httpToken.created',
        'project.httpToken.updated',
        'project.httpToken.deleted'
    ],
    pipeline: [
        'application.pipeline.created',
        'application.pipeline.updated',
        'application.pipeline.deleted',
        'application.pipeline.stage-added',
        'application.pipeline.stage-updated',
        'application.pipeline.stage-deleted',
        'application.pipeline.stage-deployed',
        'project.assigned-to-pipeline-stage',
        'project.unassigned-from-pipeline-stage',
        'device.pipeline.deployed',
        'device.project.deployed'
    ],
    resource: [
        'resource.cpu',
        'resource.memory'
    ],
    package: [
        'team.package.published',
        'team.package.unpublished'
    ],
    tables: [
        'team.database.created',
        'team.database.deleted',
        'team.database.table.created',
        'team.database.table.deleted'
    ],
    gitops: [
        'team.git.token.created',
        'team.git.token.updated',
        'team.git.token.deleted'
    ],
    library: [
        'team.library.entry.created',
        'team.library.entry.updated',
        'team.library.entry.deleted'
    ],
    schemas: [
        'team.schema.created',
        'team.schema.updated',
        'team.schema.deleted',
        'team.schema.draft.created',
        'team.schema.draft.discarded',
        'team.schema.version.published',
        'team.schema.version.deprecated',
        'team.schema.version.undeprecated',
        'team.schema.group.created',
        'team.schema.group.updated',
        'team.schema.group.deleted'
    ],
    timeseries: [
        'team.timeseries.created',
        'team.timeseries.updated',
        'team.timeseries.credentials-rotated',
        'team.timeseries.deleted',
        'team.timeseries.suspended',
        'team.timeseries.resumed'
    ]
}

export default {
    name: 'AuditLogIcon',
    props: {
        event: {
            required: true,
            type: String
        }
    },
    setup (props) {
        // convert the iconMap into an object where the key is the event and the value is the icon
        const flatIconMap = Object.entries(iconMap).flatMap(([icon, events]) => events.map(event => [event, icon]))
        const icon = flatIconMap.find(([event]) => event === props.event)

        if (icon) {
            return { icon: icon[1] }
        }
        // if we get here, we don't have an icon for this event. Lets
        // at least attempt to show something relevant by looking at
        // the first two parts of the event
        const eventParts = props.event.split('.')
        if (eventParts.length > 1) {
            const first2Parts = eventParts.slice(0, 2).join('.')
            for (const [event, icon] of flatIconMap) {
                if (event.startsWith(first2Parts)) {
                    return { icon }
                }
            }
        }
        return {
            icon: 'default'
        }
    },
    components: {
        PipelineIcon,
        BeakerIcon,
        ComputerDesktopIcon,
        LockClosedIcon,
        ProjectIcon,
        NodeRedIcon,
        RectangleGroupIcon,
        CpuChipIcon,
        DeviceGroupSolidIcon,
        SwatchIcon,
        EnvelopeIcon,
        Cog8ToothIcon,
        KeyIcon,
        ClockIcon,
        IdentificationIcon,
        UserIcon,
        UserGroupIcon,
        ArrowRightOnRectangleIcon,
        ArrowLeftOnRectangleIcon,
        CurrencyDollarIcon,
        ExclamationCircleIcon,
        ExclamationTriangleIcon,
        TicketIcon,
        InformationCircleIcon,
        PuzzlePieceIcon,
        CircleStackIcon,
        BookOpenIcon,
        DocumentCheckIcon,
        PresentationChartLineIcon
    }
}
</script>
