<template>
    <div
        class="event flex justify-between gap-1 items-center"
        :class="{'is-snapshot': isSnapshot, 'load-more': isLoadMore}"
        :data-el="'timeline-event-' + slugify(shortTitle)"
        @click="loadMore"
    >
        <timeline-graph :event="event" :timeline="timeline" />

        <template v-if="!isLoadMore">
            <div class="body flex flex-1 justify-between gap-2 items-center">
                <div class="content flex flex-1 flex-col justify-start">
                    <span class="title" data-el="timeline-event-title">
                        <template v-if="title.type === 'pipeline-stage-pushed'">
                            <timeline-snapshot-link :name="title.snapshotName" @preview="previewSnapshot" />
                            Snapshot deployed from
                            <a href="#" @click.stop.prevent="openInstance">{{ title.sourceProjectName }}</a>
                        </template>
                        <template v-else-if="title.type === 'snapshot-imported'">
                            Imported
                            <timeline-snapshot-link :name="title.snapshotName" @preview="previewSnapshot" />
                            snapshot
                        </template>
                        <template v-else-if="title.type === 'snapshot-restored'">
                            Snapshot Restored:
                            <timeline-snapshot-link :name="title.snapshotName" @preview="previewSnapshot" />
                        </template>
                        <template v-else-if="title.type === 'snapshot-captured'">
                            Snapshot Captured:
                            <timeline-snapshot-link :name="title.snapshotName" :exists="title.snapshotExists" @preview="previewSnapshot" />
                        </template>
                        <template v-else-if="title.type === 'pipeline-deployed'">
                            Flows deployed through the <i>{{ title.pipelineName }}</i> pipeline, applying the
                            <timeline-snapshot-link :name="title.snapshotName" :exists="title.snapshotExists" @preview="previewSnapshot" />
                            snapshot
                        </template>
                        <template v-else-if="title.type === 'hosted-instance-deployed'">
                            Flows deployed through the
                            <router-link :to="{name: 'instance-devices', params: {id: title.project.id}}">{{ title.project.name }}</router-link>
                            hosted instance, applying the
                            <timeline-snapshot-link :name="title.snapshotName" :exists="title.snapshotExists" @preview="previewSnapshot" />
                            snapshot
                        </template>
                        <template v-else-if="title.type === 'device-snapshot-restored'">
                            <timeline-snapshot-link :name="title.snapshotName" :exists="title.snapshotExists" @preview="previewSnapshot" />
                            restored
                        </template>
                        <template v-else-if="title.type === 'snapshot-target-set'">
                            Snapshot Target Set:
                            <timeline-snapshot-link :name="title.snapshotName" :exists="title.snapshotExists" @preview="previewSnapshot" />
                        </template>
                        <template v-else>
                            {{ title.text }}
                        </template>
                    </span>
                    <div class="details">
                        <span>{{ shortTitle }}</span> | <span>{{ createdAt }}</span>
                    </div>
                </div>
                <div class="username">
                    {{ event.user.name }}
                </div>
            </div>
            <div class="actions">
                <ff-kebab-menu v-if="snapshotExists" ref="kebab">
                    <ff-kebab-item
                        :disabled="!canRestore"
                        label="Restore Snapshot"
                        @click="$emit('restore-snapshot', event.data.snapshot, applicationContext)"
                    />
                    <ff-kebab-item
                        label="Edit Snapshot"
                        :disabled="!hasPermission('snapshot:edit', applicationContext)"
                        @click="$emit('edit-snapshot', event.data.snapshot)"
                    />
                    <ff-kebab-item
                        :disabled="!hasPermission('snapshot:full', applicationContext)"
                        label="View Snapshot"
                        @click="$emit('preview-snapshot', event.data.snapshot)"
                    />
                    <ff-kebab-item
                        :disabled="!hasPermission('project:snapshot:export', applicationContext)"
                        label="Download Snapshot"
                        @click="$emit('download-snapshot', event.data.snapshot)"
                    />
                    <ff-kebab-item
                        :disabled="!hasPermission('project:snapshot:read', applicationContext)"
                        label="Download package.json"
                        @click="$emit('download-package-json', event.data.snapshot)"
                    />
                    <!-- Only show this option for Application Snapshot, not at the Device Level -->
                    <ff-kebab-item
                        v-if="!isADeviceSnapshotEvent"
                        :disabled="!hasPermission('project:snapshot:set-target', applicationContext)"
                        label="Set as Device Target"
                        @click="$emit('set-device-target', event.data.snapshot)"
                    />
                    <ff-kebab-item
                        :disabled="!hasPermission('project:snapshot:delete', applicationContext)"
                        label="Delete Snapshot"
                        kind="danger"
                        @click="$emit('delete-snapshot', event.data.snapshot)"
                    />
                </ff-kebab-menu>
            </div>
        </template>

        <template v-else>
            <div class="body flex flex-1 justify-between gap-2 items-center cursor-pointer text-center">
                <h5 class="w-full">Load More</h5>
            </div>
        </template>
    </div>
</template>

<script>
import usePermissions from '../../../composables/Permissions.js'
import { slugify } from '../../../composables/strings/String.js'
import daysSince from '../../../utils/daysSince.js'

import TimelineGraph from './TimelineGraph.vue'
import TimelineSnapshotLink from './TimelineSnapshotLink.vue'

export default {
    name: 'TimelineEvent',
    components: { TimelineGraph, TimelineSnapshotLink },
    props: {
        event: {
            type: Object,
            required: true
        },
        timeline: {
            type: Array,
            required: true
        },
        instance: {
            type: Object,
            required: true
        }
    },
    emits: [
        'preview-snapshot',
        'restore-snapshot',
        'compare-snapshot',
        'download-snapshot',
        'download-package-json',
        'delete-snapshot',
        'edit-snapshot',
        'set-device-target',
        'load-more'
    ],
    setup () {
        const { hasPermission } = usePermissions()

        return { hasPermission }
    },
    computed: {
        applicationContext () {
            return this.instance.application ? { application: this.instance.application } : {}
        },
        canRestore () {
            if (!this.hasPermission('project:snapshot:rollback', this.applicationContext)) {
                return false
            }
            return !this.instance.protected?.enabled || this.hasPermission('project:edit', this.applicationContext)
        },
        createdAt () {
            return daysSince(this.event.createdAt, true)
        },
        title () {
            // Describes the title as plain data. Names are rendered through template bindings in the
            // template above, so they are always shown as text.
            const data = this.event.data
            const snapshotName = data.snapshot?.name
            const snapshotExists = !!data.info?.snapshotExists

            switch (this.event.event) {
            case 'project.snapshot.imported':
                // a data.sourceProject attr is the only way to tell a devops pipeline deployment from a plain import
                if (Object.prototype.hasOwnProperty.call(data, 'sourceProject')) {
                    return {
                        type: 'pipeline-stage-pushed',
                        snapshotName: snapshotName?.split(' - Deploy')[0],
                        sourceProjectName: data.sourceProject.name
                    }
                }
                return { type: 'snapshot-imported', snapshotName: snapshotName?.split(' - Deploy')[0] }
            case 'project.snapshot.rolled-back':
                return { type: 'snapshot-restored', snapshotName }
            case 'project.snapshot.created':
            case 'device.snapshot.created':
                return { type: 'snapshot-captured', snapshotName, snapshotExists }
            case 'flows.set':
                return { type: 'text', text: 'Flows Deployed From Editor' }
            case 'project.created':
                return { type: 'text', text: 'Instance Created' }
            case 'project.settings.updated':
            case 'device.settings.updated':
                return { type: 'text', text: 'Settings Updated' }
            case 'device.restarted':
                return { type: 'text', text: 'Remote Instance restarted' }
            case 'device.pipeline.deployed':
                return { type: 'pipeline-deployed', snapshotName, snapshotExists, pipelineName: data.pipeline.name }
            case 'device.project.deployed':
                return { type: 'hosted-instance-deployed', snapshotName, snapshotExists, project: data.project }
            case 'device.snapshot.deployed':
                return { type: 'device-snapshot-restored', snapshotName, snapshotExists }
            case 'device.snapshot.target-set':
                return { type: 'snapshot-target-set', snapshotName, snapshotExists }
            default:
                return { type: 'text', text: this.event.event }
            }
        },
        shortTitle () {
            switch (this.event.event) {
            case 'project.snapshot.imported':
                if (Object.prototype.hasOwnProperty.call(this.event.data, 'sourceProject')) {
                    // we can only differentiate between a plain snapshot import and a devops deployment history events
                    // by its data payload (i.e. if the event has a data.sourceProject attr, we know it's from a devops pipeline)
                    return 'Pipeline Stage Pushed'
                } else return 'Snapshot Imported'
            case 'project.snapshot.rolled-back':
                return 'Snapshot Restored'
            case 'flows.set':
                return 'Flows Deployed'
            case 'project.snapshot.created':
            case 'device.snapshot.created':
                return 'Snapshot Created'
            case 'project.created':
                return 'Instance Created'
            case 'device.restarted':
                return 'Remote Instance Restarted'
            case ['project.settings.updated', 'device.settings.updated'].includes(this.event.event):
                return 'Settings Updated'
            case 'device.pipeline.deployed':
                return 'Pipeline deployment'
            case 'device.project.deployed':
                return 'Hosted instance deployment'
            case 'device.snapshot.deployed':
                return 'Snapshot deployment'
            case 'device.snapshot.target-set':
                return 'Snapshot set as target'
            default:
                return this.event.event
            }
        },
        isSnapshot () {
            // we can only differentiate between a plain snapshot import and a devops deployment history events
            // by its data payload (i.e. if the event has a data.sourceProject attr, we know it's from a devops pipeline)
            const isImportedSnapshot = this.event.event === 'project.snapshot.imported' &&
                !Object.prototype.hasOwnProperty.call(this.event.data, 'sourceProject')

            return ['project.snapshot.created', 'device.snapshot.created'].includes(this.event.event) || isImportedSnapshot
        },
        snapshotExists () {
            return this.isSnapshot && this.event.data?.info?.snapshotExists
        },
        isLoadMore () {
            return this.event.event === 'load-more'
        },
        isADeviceSnapshotEvent () {
            return Object.prototype.hasOwnProperty.call(this.event.data, 'device') &&
                Object.prototype.hasOwnProperty.call(this.event.data, 'snapshot')
        }
    },
    methods: {
        slugify,
        previewSnapshot () {
            this.$emit('preview-snapshot', this.event.data.snapshot)
        },
        openInstance () {
            this.$router.push({ name: 'instance-overview', params: { id: this.event.data.sourceProject.id } })
        },
        loadMore () {
            if (this.isLoadMore) this.$emit('load-more')
        }
    }
}
</script>

<style lang="scss">
.event {

    .body {
        padding: 15px 0;
        overflow: hidden;

        .content {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;

            .title {
                overflow: hidden;
                text-overflow: ellipsis;

                i {
                    opacity: .5;
                }

                a {
                    color: var(--ff-color-link);
                }
            }

            .details {
                font-size: 70%;
                opacity: 0.8;
            }
        }

        .username {
            color: var(--ff-color-text-deep);
        }
    }

    .actions {
        padding: 15px 10px;
        min-width: 40px;
    }

    &.is-snapshot {
        background: var(--ff-color-bg-surface-raised);
        color: var(--ff-color-text-subtle);
    }

    &.load-more {
        background: var(--ff-color-bg-emphasis);
        color: var(--ff-color-link);
        cursor: pointer;
    }
}
</style>
