<template>
    <div id="timeline" class="flex-1 flex flex-col overflow-auto">
        <FeatureUnavailable v-if="!featuresCheck.isTimelineFeatureEnabledForPlatform" />
        <FeatureUnavailableToTeam v-else-if="!featuresCheck.isTimelineFeatureEnabledForTeam" />
        <section v-if="featuresCheck.isTimelineFeatureEnabled" id="visual-timeline" class="relative flex-1 flex flex-col overflow-auto">
            <!-- the loader, its timing and the hiding of the content come from the loading area (components/loader/LoadingArea.vue) -->
            <ff-loading-area :loading="firstLoad" :reloading="reloading" message="Loading Timeline">
                <template v-if="firstLoad" />
                <ul v-else-if="activeTimeline.length" ref="timeline" data-el="timeline-list" class="timeline">
                    <li v-for="event in activeTimeline" :key="event.id">
                        <timeline-event
                            :event="event"
                            :timeline="activeTimeline"
                            :instance="device"
                            :application="device.application"
                            @preview-snapshot="showViewSnapshotDialog"
                            @restore-snapshot="forceRefresh(showRollbackDialog, $event, true)"
                            @compare-snapshot="forceRefresh(showCompareSnapshotDialog, $event)"
                            @delete-snapshot="forceRefresh(showDeleteSnapshotDialog, $event)"
                            @edit-snapshot="showEditSnapshotDialog"
                            @download-snapshot="showDownloadSnapshotDialog"
                            @download-package-json="downloadSnapshotPackage"
                            @set-device-target="showDeviceTargetDialog"
                            @load-more="fetchData(true)"
                        />
                    </li>
                </ul>
                <empty-state v-else>
                    <template #img>
                        <img src="../../../../images/empty-states/instance-timeline.png" alt="pipelines-logo">
                    </template>
                    <template #header>
                        <span>Nothing to see here just yet!</span>
                    </template>
                    <template #message>
                        <p>The Timeline provides a concise, chronological view of key activities within your Node-RED instance.</p>
                        <p>It tracks various events such as pipeline stage deployments, snapshot restorations, flow deployments, snapshot creations, and updates to instance settings.</p>
                        <p>This compact view helps you quickly understand the history of your instance, offering clear insight into when and what changes have been made.</p>
                    </template>
                </empty-state>
            </ff-loading-area>
        </section>
        <section v-else>
            <empty-state>
                <template #img>
                    <img src="../../../../images/empty-states/instance-timeline.png" alt="pipelines-logo">
                </template>
                <template #header>
                    <span>Timeline Not Available</span>
                </template>
                <template #message>
                    <p>The Timeline provides a concise, chronological view of key activities within your Node-RED instance.</p>
                    <p>It tracks various events such as pipeline stage deployments, snapshot restorations, flow deployments, snapshot creations, and updates to instance settings.</p>
                    <p>This compact view helps you quickly understand the history of your instance, offering clear insight into when and what changes have been made.</p>
                </template>
            </empty-state>
        </section>
        <AssetDetailDialog ref="snapshotViewerDialog" data-el="dialog-view-snapshot" />
        <SnapshotExportDialog ref="snapshotExportDialog" data-el="dialog-export-snapshot" :project="device" />
        <SnapshotEditDialog ref="snapshotEditDialog" data-el="dialog-edit-snapshot" @snapshot-updated="fetchData(false)" />
    </div>
</template>

<script>
import { mapState } from 'pinia'

import DevicesAPI from '../../../../api/devices.js'
import versionHistoryAPI from '../../../../api/versionHistory.js'
import EmptyState from '../../../../components/EmptyState.vue'
import FeatureUnavailable from '../../../../components/banners/FeatureUnavailable.vue'
import FeatureUnavailableToTeam from '../../../../components/banners/FeatureUnavailableToTeam.vue'
import AssetDetailDialog from '../../../../components/dialogs/AssetDetailDialog.vue'
import SnapshotEditDialog from '../../../../components/dialogs/SnapshotEditDialog.vue'
import TimelineEvent from '../../../../components/version-history/timeline/TimelineEvent.vue'
import { scrollTo } from '../../../../composables/Ux.js'
import snapshotsMixin from '../../../../mixins/Snapshots.js'
import Alerts from '../../../../services/alerts.js'
import Dialog from '../../../../services/dialog.js'
import SnapshotExportDialog from '../../../application/Snapshots/components/dialogs/SnapshotExportDialog.vue'

import firstLoadMixin from '@/mixins/FirstLoad.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'

export default {
    name: 'HistoryTimeline',
    components: {
        SnapshotEditDialog,
        SnapshotExportDialog,
        AssetDetailDialog,
        EmptyState,
        FeatureUnavailableToTeam,
        FeatureUnavailable,
        TimelineEvent
    },
    mixins: [snapshotsMixin, firstLoadMixin],
    inheritAttrs: false,
    props: {
        device: {
            type: Object,
            required: true
        },
        reloadHooks: {
            type: Array,
            required: false,
            default: () => []
        }
    },
    data () {
        return {
            timeline: [],
            loading: false,
            next_cursor: undefined
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        canLoadMore () {
            return this.next_cursor !== undefined
        },
        activeTimeline () {
            if (this.canLoadMore) {
                return [...this.timeline, {
                    event: 'load-more',
                    id: 'load-more'
                }]
            } else return this.timeline
        }
    },
    watch: {
        reloadHooks: {
            handler: function () {
                this.fetchData(false)
            },
            deep: true
        },
        'device.id': 'fetchData'
    },
    mounted () {
        this.fetchData()
    },
    methods: {
        async fetchData (loadMore = false) {
            if (this.featuresCheck.isTimelineFeatureEnabled) {
                if (!loadMore) {
                    this.loading = true
                }

                // handling a specific scenario where users can navigate to the source snapshot device, and when they click back,
                // we retrieve the timeline for that device and display it for a short period of time
                if (this.device.id && this.device.id === this.$route.params.id) {
                    const nextCursor = loadMore ? this.next_cursor : undefined
                    versionHistoryAPI.getDeviceHistory(this.device.id, nextCursor, 10)
                        .then((response) => {
                            this.loading = false
                            if (loadMore) {
                                response.timeline.forEach(ev => {
                                    this.timeline.push(ev)
                                    if (this.$refs.timeline) {
                                        this.$nextTick(() => scrollTo(this.$refs.timeline, {
                                            top: this.$refs.timeline.scrollHeight,
                                            behavior: 'smooth'
                                        }))
                                    }
                                })
                            } else this.timeline = response.timeline
                            this.next_cursor = response.meta.next_cursor
                        })
                        .catch(e => e)
                }
            }
        },
        async forceRefresh (callback, ...payload) {
            callback(...payload)
                .then(() => this.fetchData(false))
                .catch(e => console.warn(e))
        },
        showRollbackDialog (snapshot, alterLoadingState = false) {
            return new Promise((resolve) => {
                Dialog.show({
                    header: 'Restore Snapshot',
                    kind: 'danger',
                    text: `This will overwrite the current remote instance.
                       All changes to the flows, settings and environment variables made since the last snapshot will be lost.
                       Are you sure you want to deploy to this snapshot?`,
                    confirmLabel: 'Confirm'
                }, async () => {
                    if (alterLoadingState) this.loading = true
                    return DevicesAPI.setSnapshotAsTarget(this.device.id, snapshot.id)
                        .then(() => {
                            Alerts.emit('Successfully deployed snapshot.', 'confirmation')
                            resolve()
                        })
                })
            })
        }
    }
}
</script>

<style lang="scss">
#visual-timeline {
    .timeline {
        border: 1px solid var(--ff-color-border-strong);
        border-radius: 3px;
        overflow: auto;
        li:last-child {
            .connector.bottom {
                display: none;
            }
        }
    }
}
</style>
