<template>
    <div class="recently-modified" :class="{ 'recently-modified--compact': isCompact }">
        <p v-if="!isCompact" class="text-gray-400 text-sm" data-el="recently-modified-label">Recently Modified</p>
        <ul v-if="instances.length" class="flex flex-1 flex-col gap-1">
            <li v-for="instance in instances" :key="instance.id" class="instance-wrapper flex">
                <InstanceTile :instance="instance" :minimal-view="true" @delete-instance="$emit('delete-instance', $event)" />
            </li>
            <li v-if="hasMore" class="instance-wrapper flex">
                <team-link :to="{name: 'team-hosted-instances'}" class="instance-tile has-more hover:text-indigo-700" data-el="has-more">
                    <span>{{ instancesLeft }} More</span>
                    <span>
                        <ChevronRightIcon class="ff-icon ff-icon-sm" />
                    </span>
                </team-link>
            </li>
        </ul>
        <div v-else class="no-instances flex flex-col flex-1 justify-center text-gray-500 italic">
            <p class="text-center self-center">
                It's looking a little empty.
                <team-link v-ff-track="'ff-instance-create-clicked'" :to="{name: 'team-instance-create'}" class="text-indigo-500">Create a Hosted Instance</team-link>
                to get started.
            </p>
            <div v-if="hasPermission('project:create')" class="flex justify-center mt-2 not-italic">
                <ExpertBuildButton target="instance" />
            </div>
        </div>
    </div>
</template>

<script>
import { ChevronRightIcon } from '@heroicons/vue/24/outline'
import { mapState } from 'pinia'

import teamAPI from '../../../../api/team.js'
import TeamLink from '../../../../components/router-links/TeamLink.vue'
import InstanceTile from '../../Applications/components/compact/InstanceTile.vue'

import ExpertBuildButton from '@/components/expert/ExpertBuildButton.vue'
import usePermissions from '@/composables/Permissions.js'
import { useContextStore } from '@/stores/context.js'

export default {
    name: 'RecentlyModifiedInstances',
    components: { TeamLink, InstanceTile, ChevronRightIcon, ExpertBuildButton },
    props: {
        totalInstances: {
            type: Number,
            required: true
        },
        variant: {
            type: String,
            default: 'boxed',
            validator: value => ['boxed', 'compact'].includes(value)
        }
    },
    emits: ['delete-instance'],
    setup () {
        const { hasPermission } = usePermissions()
        return { hasPermission }
    },
    data () {
        return {
            hasMore: false,
            instances: []
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        isCompact () {
            return this.variant === 'compact'
        },
        instancesLeft () {
            return this.totalInstances - this.instances.length
        }
    },
    watch: {
        totalInstances () {
            // if the no. of total instances changed, it must mean one was deleted, so we need to refresh our list
            this.getInstances()
        }
    },
    mounted () {
        this.getInstances()
            .catch(e => e)
    },
    methods: {
        getInstances () {
            let limit

            if (this.totalInstances <= 4) {
                limit = 3
                this.hasMore = this.totalInstances === 4
            } else {
                limit = 3
                this.hasMore = true
            }
            return teamAPI.getInstances(this.team.id, {
                pagination: { limit },
                includeMeta: true,
                orderByMostRecentFlows: true
            })
                .then(res => {
                    this.instances = res.projects
                })
        }
    }
}
</script>

<style lang="scss">
.recently-modified {
    display: flex;
    flex: 1;
    flex-direction: column;

    & > p {
        border-bottom: 1px solid var(--ff-color-border-subtle);
        margin-bottom: 10px;
        line-height: 2rem;
    }

    .instance-wrapper {
        height: fit-content;

        .instance-tile {
            border: 1px solid var(--ff-color-border-subtle);
            padding: 2px 4px 2px 10px;
            border-radius: 5px;
            display: flex;
            width: 100%;
            height: fit-content;
            min-height: 55px;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
            will-change: border-color, background-color;
            transition: ease-in-out 0.3s;
            cursor: pointer;

            &.has-more {
                padding: 10px;
            }

            &:hover {
                border-color: var(--ff-color-border-strong);
                background-color: var(--ff-color-accent-surface);
            }

            .details {
                flex: 1;
                min-width: 0;

                .detail-wrapper {
                    .name {
                        font-weight: 500;
                    }

                    &.detail {
                        font-size: $ff-funit-sm;
                        color: var(--ff-color-text-subtle);
                    }
                }

                .ff-text-copier {
                    max-width: 100%;

                    > span {
                        @include truncate;
                    }
                }
            }

            .actions {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 4px;

                .ff-kebab-menu .ff-btn {
                    color: var(--ff-color-accent-text);

                    .ff-icon {
                        width: 20px;
                        height: 20px;
                    }

                    &:hover {
                        background-color: var(--ff-color-accent);
                        color: var(--ff-color-text-on-brand);
                    }
                }
            }
        }
    }

    .no-instances {
        min-height: 130px;
    }
}

.recently-modified--compact {
    border: 1px solid var(--ff-color-border);
    border-radius: 0.625rem;
    background: var(--ff-color-bg-surface);
    padding: 4px;

    .instance-wrapper .instance-tile {
        border: none;
        padding: 2px 4px;
        min-height: 50px;
    }
}
</style>
