<template>
    <div class="unified-namespace-hierarchy">
        <main-title title="Topic Hierarchy">
            <template #actions>
                <ff-toggle-switch v-if="isTeamBroker" v-ff-tooltip:bottom="'FlowFuse Broker is always monitoring for new topics'" :disabled="true" :modelValue="true">
                    <SignalIcon />
                </ff-toggle-switch>
                <ff-toggle-switch v-else v-model="isConnected" v-ff-tooltip:bottom="'FlowFuse will automatically monitor third-party brokers for new topics when connected'" :disabled="true">
                    <SignalIcon />
                </ff-toggle-switch>
                <ff-button v-if="shouldDisplayRefreshButton" kind="secondary" :disabled="refreshing" data-action="refresh-hierarchy" @click="$emit('refresh-hierarchy')">
                    <template #icon>
                        <ff-loader v-if="refreshing" size="inline" />
                        <ArrowPathIcon v-else />
                    </template>
                </ff-button>
                <ff-button v-if="shouldDisplaySchemaButton" :to="{ name: 'team-broker-docs', params: { brokerId: $route.params.brokerId } }">
                    Open Schema
                </ff-button>
            </template>
        </main-title>

        <div class="space-y-3 overflow-auto flex flex-col">
            <ff-text-input
                v-model="filterTerm"
                class="ff-data-table--search"
                data-form="search"
                placeholder="Search topics..."
            >
                <template #icon><MagnifyingGlassIcon /></template>
                <template #icon-right>
                    <XMarkIcon v-if="filterTerm.length" class="ff-icon-sm cursor-pointer ease-in mr-2" @click="filterTerm=''" />
                </template>
            </ff-text-input>

            <ff-loading-area :loading="loading" :reloading="refreshing" message="Loading Topics">
                <template v-if="loading" />
                <template v-else>
                    <section v-if="filteredTopics.length > 0" class="topics">
                        <topic-segment
                            v-for="(segment, key) in hierarchySegments"
                            :key="segment"
                            :segment="hierarchy[segment]"
                            :children="hierarchy[segment].children"
                            :has-siblings="Object.keys(hierarchy).length > 1"
                            :is-last-sibling="key === Object.keys(hierarchy).length-1"
                            :is-root="true"
                            :selected-segment="selectedSegment"
                            :filter-term="filterTerm"
                            @segment-selected="$emit('segment-selected', $event)"
                            @segment-state-changed="toggleSegmentVisibility"
                        />
                    </section>

                    <EmptyState v-else-if="filteredTopics.length === 0 && topics.length > 0">
                        <template #img>
                            <img src="../../../../../images/empty-states/mqtt-empty.png" alt="logo">
                        </template>
                        <template #header>No Matching Topics Found</template>
                        <template #message>
                            <p>We couldn't find any topics that match your search criteria.</p>
                            <p>Try adjusting your search or ensure that your MQTT clients have published relevant topics to the broker.</p>
                            <p>If topics were recently published, there may be a short delay before they appear.</p>
                        </template>
                    </EmptyState>

                    <EmptyState v-else>
                        <template #img>
                            <img src="../../../../../images/empty-states/mqtt-empty.png" alt="logo">
                        </template>
                        <template #header>Start Building Your Topic Hierarchy</template>
                        <template #message>
                            <p>It looks like no topics have been detected yet.</p>
                            <p>Topics are automatically detected as your MQTT clients publish events to the broker. Get started by connecting a client and publishing your first message.</p>
                            <p>Note there may be a short delay before the topics are shown here.</p>
                        </template>
                    </EmptyState>
                </template>
            </ff-loading-area>
        </div>
    </div>
</template>

<script>
import { ArrowPathIcon } from '@heroicons/vue/20/solid'
import { MagnifyingGlassIcon, SignalIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { mapActions, mapState } from 'pinia'

import EmptyState from '../../../../../components/EmptyState.vue'

import MainTitle from '../components/MainTitle.vue'

import TopicSegment from '../components/TopicSegment.vue'

import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useProductBrokersStore } from '@/stores/product-brokers.js'

export default {
    name: 'TopicHierarchy',
    components: {
        MainTitle,
        ArrowPathIcon,
        EmptyState,
        TopicSegment,
        MagnifyingGlassIcon,
        XMarkIcon,
        SignalIcon
    },
    props: {
        brokerState: {
            type: String,
            required: true
        },
        refreshing: {
            type: Boolean,
            default: false
        },
        loading: {
            type: Boolean,
            required: true
        },
        topics: {
            type: Object,
            required: true
        },
        selectedSegment: {
            type: [Object, null],
            required: true
        }
    },
    emits: ['refresh-hierarchy', 'segment-selected', ''],
    data () {
        return {
            filterTerm: ''
        }
    },
    computed: {
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        ...mapState(useProductBrokersStore, ['brokerExpandedTopics']),
        brokerId () {
            return this.$route.params.brokerId
        },
        expandedTopics () {
            // Forces the computed property to re-evaluate when topics change, preventing a stale 'opened' state after fully refreshing the topics.
            // eslint-disable-next-line no-unused-vars
            const topics = this.topics

            return this.brokerExpandedTopics(this.brokerId)
        },
        filteredTopics () {
            if (this.filterTerm.length === 0) {
                return this.topics
            }

            return this.topics.filter(topic => topic.topic.toLowerCase().includes(this.filterTerm.toLowerCase()))
        },
        hierarchy: {
            get () {
                const hierarchy = {}
                const topicLookup = {}
                // Sort topics alphabetically to ensure consistency in hierarchy generation
                this.filteredTopics.forEach(topic => {
                    topicLookup[topic.topic] = topic
                    const parts = topic.topic.split('/')
                    if (topic.topic.startsWith('/')) {
                        // Handle empty root topic
                        parts.shift()
                        parts[0] = '/' + parts[0]
                    }
                    // combine empty root topics into /{child-topic}
                    const rootName = parts.shift()

                    if (!hierarchy[rootName]) {
                        hierarchy[rootName] = {
                            name: rootName,
                            path: rootName,
                            topic: rootName,
                            id: topicLookup[rootName]?.id,
                            metadata: topicLookup[rootName]?.metadata || {},
                            inferredSchema: topicLookup[rootName]?.inferredSchema || { type: 'unknown' },
                            isRoot: true,
                            open: this.checkIfTopicOpen(rootName),
                            childrenCount: 0,
                            children: {}
                        }
                    }

                    let current = hierarchy[rootName].children // Start at the root's children

                    // Traverse through the parts to build the nested structure
                    parts.forEach((part, index) => {
                        if (!current[part]) {
                            const path = hierarchy[rootName].path + (index > 0 ? `/${parts.slice(0, index).join('/')}` : '')
                            const topic = path + '/' + part
                            current[part] = {
                                name: part,
                                path,
                                topic,
                                id: topicLookup[topic]?.id,
                                metadata: topicLookup[topic]?.metadata || {},
                                inferredSchema: topicLookup[topic]?.inferredSchema || { type: 'unknown' },
                                open: this.checkIfTopicOpen(topic),
                                childrenCount: 0,
                                children: {}
                            }
                        }
                        current = current[part].children // Move to the next level
                    })
                })

                function calculateChildrenCount (node) {
                    if (!node.children) return 0

                    let count = 0
                    for (const childKey in node.children) {
                        const childNode = node.children[childKey]
                        count += 1 + calculateChildrenCount(childNode) // Add 1 (for the child itself) and its children's count
                    }
                    node.childrenCount = count
                    return count
                }

                for (const key in hierarchy) {
                    calculateChildrenCount(hierarchy[key])
                }
                return hierarchy
            },
            set (segment) {
                const keys = segment.topic.split('/')
                let current = this.hierarchy
                this.handleBrokerTopicState({ topic: segment.topic, brokerId: this.brokerId })

                for (let i = 0; i < keys.length; i++) {
                    const key = keys[i]

                    if (!current[key]) return

                    if (i === keys.length - 1) {
                        // if it's the last segment path, we set the state
                        current[key].open = segment.state
                    } else {
                        // Moves deeper into the hierarchy
                        current = current[key].children
                    }
                }
            }
        },
        hierarchySegments () {
            return Object.keys(this.hierarchy).sort()
        },
        isTeamBroker () {
            return this.brokerId === 'team-broker'
        },
        isConnected () {
            return this.brokerState === 'connected'
        },
        shouldDisplayRefreshButton () {
            return this.isTeamBroker || this.isConnected
        },
        shouldDisplaySchemaButton () {
            // For now, only show schema on Team Broker. This will need to be extended for 3rd party
            // brokers later
            return this.featuresCheck.isMqttBrokerFeatureEnabled
        }
    },
    methods: {
        ...mapActions(useProductBrokersStore, ['handleBrokerTopicState']),
        checkIfTopicOpen (topic) {
            return Object.prototype.hasOwnProperty.call(this.expandedTopics, topic)
        },
        toggleSegmentVisibility (segment) {
            // trigger's the hierarchy setter
            this.hierarchy = segment
        }
    }
}
</script>

<style scoped lang="scss">
.unified-namespace-hierarchy {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow: auto;

    .topics {
        background: var(--ff-color-bg-app);
        padding: 10px;
        border-radius: 6px;
        border: 1px solid var(--ff-color-border);
        overflow: auto;
        height: 100%;
    }
}
@media screen and (max-width: $ff-screen-md) {
    .unified-namespace-hierarchy {
        min-width: 100%;
    }
}
</style>
