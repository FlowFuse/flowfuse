<template>
    <div class="ff-expert">
        <expert-mode-switcher v-if="isInsightsModeEnabled && isEditorContext" :isFloating="true" />

        <div
            ref="messagesContainer"
            class="messages-container"
            :class="{ 'has-mode-switcher': isInsightsModeEnabled && isEditorContext }"
            @scroll="handleScroll"
        >
            <info-banner v-if="!isFullPageSurface" />

            <expert-messages @resizing="scrollToBottom" />

            <!-- Teleport target for the prompt suggestions rendered by the chat input -->
            <div id="expert-suggestions-slot" />

            <div ref="scrollAnchor" class="scroll-anchor" />
        </div>

        <!-- Updates Available Banner -->
        <update-banner v-if="isEditorContext && isInstanceRunning" />

        <task-list v-if="showTaskList" :items="activeTaskList.items" :title="activeTaskList.title" />

        <expert-chat-input ref="chatInput" @stop="handleStopGeneration" />

        <duplicated-tab-notice v-if="showDuplicatedTabNotice" />
    </div>
</template>

<script>
import { mapActions, mapState } from 'pinia'
import { unref } from 'vue'

import DuplicatedTabNotice from './components/DuplicatedTabNotice.vue'
import ExpertChatInput from './components/ExpertChatInput.vue'
import ExpertMessages from './components/ExpertMessages.vue'
import ExpertModeSwitcher from './components/ExpertModeSwitcher.vue'
import InfoBanner from './components/InfoBanner.vue'
import UpdateBanner from './components/UpdateBanner.vue'
import TaskList from './components/messages/components/TaskList.vue'

import { isFullPageSurface } from '@/components/expert/surfaces.js'
import { useAccountSettingsStore } from '@/stores/account-settings.js'
import { useProductAssistantStore } from '@/stores/product-assistant.js'
import { useProductExpertInsightsAgentStore } from '@/stores/product-expert-insights-agent.js'
import { useProductExpertStore } from '@/stores/product-expert.js'
import { useUxDrawersStore } from '@/stores/ux-drawers.js'

export default {
    name: 'ExpertPanel',
    components: {
        DuplicatedTabNotice,
        ExpertModeSwitcher,
        InfoBanner,
        ExpertMessages,
        ExpertChatInput,
        UpdateBanner,
        TaskList
    },
    inject: {
        togglePinWithWidth: {
            from: 'togglePinWithWidth',
            default: () => () => {} // No-op function when not provided
        },
        expertSurface: {
            from: 'expert-surface',
            default: 'drawer'
        },
        expertChatOpen: {
            from: 'expert-chat-open',
            default: true
        }
    },
    props: {
        instance: {
            type: Object,
            required: false,
            default: null
        },
        device: {
            type: Object,
            required: false,
            default: null
        }
    },
    data () {
        return {
            scrollCheckDebounce: null,
            autoScroll: true
        }
    },
    computed: {
        showDuplicatedTabNotice () {
            // A collapsed chat (the Home page before the first message) has no panel to cover
            return this.duplicatedTabNotice && unref(this.expertChatOpen)
        },
        showTaskList () {
            return !!this.activeTaskList && unref(this.expertChatOpen)
        },
        ...mapState(useProductExpertStore, [
            'abortController',
            'duplicatedTabNotice',
            'agentMode',
            'messages',
            'isInsightsAgent',
            'activeTaskList'
        ]),
        ...mapState(useUxDrawersStore, {
            isPinned: state => state.rightDrawer.fixed
        }),
        ...mapState(useAccountSettingsStore, ['featuresCheck']),
        isEditorContext () {
            // In editor context, the route name includes 'editor'
            return this.$route?.name?.includes('editor') || false
        },
        isFullPageSurface () {
            // On a full page surface the Expert opens the conversation itself, so the
            // canned welcome message and the support banner stay out of it.
            return isFullPageSurface(this.expertSurface)
        },
        isInsightsModeEnabled () {
            return !!this.featuresCheck?.isExpertInsightsFeatureEnabled
        },
        agentModeWrapper: {
            get () {
                return this.agentMode
            },
            set (value) {
                this.setAgentMode(value)
            }
        },
        isInstanceRunning () {
            const instanceRunning = this.instance?.meta?.state === 'running'
            const deviceRunning = this.device?.status === 'running'
            return instanceRunning || deviceRunning
        }
    },
    watch: {
        agentMode: {
            immediate: true,
            async handler () {
                if (this.isInsightsAgent) {
                    await this.getCapabilities()
                }
                if (!this.isFullPageSurface) {
                    this.addWelcomeMessageIfNeeded()
                }
            }
        },
        'instance.meta.state': {
            handler (newState) {
                if (this.isEditorContext && newState !== 'running') {
                    this.reset() // reset assistant state
                }
            }
        },
        'device.status': {
            handler (newState) {
                if (this.isEditorContext && newState !== 'running') {
                    this.reset() // reset assistant state
                }
            }
        }
    },
    mounted () {
        // Add welcome message when opening in editor (immersive) context
        if (this.isEditorContext) {
            // Delay to ensure drawer is open and visible before typing animation starts
            setTimeout(() => {
                this.addWelcomeMessageIfNeeded()
            }, 1000)
        }
    },
    beforeUnmount () {
        if (this.scrollCheckDebounce) {
            clearTimeout(this.scrollCheckDebounce)
        }
    },
    methods: {
        ...mapActions(useProductExpertStore, [
            'setAgentMode',
            'setAbortController',
            'addWelcomeMessageIfNeeded',
            'stopInflightChat'
        ]),
        ...mapActions(useProductExpertInsightsAgentStore, ['getCapabilities']),
        ...mapActions(useProductAssistantStore, ['reset']),
        focusInput () {
            this.$refs.chatInput?.focusInput()
        },
        handleStopGeneration () {
            if (this.abortController) {
                this.abortController.abort()
                this.setAbortController(null)
            }
            this.stopInflightChat()
        },
        handleScroll () {
            // Debounce scroll detection
            if (this.scrollCheckDebounce) {
                clearTimeout(this.scrollCheckDebounce)
            }

            this.scrollCheckDebounce = setTimeout(() => {
                const container = this.$refs.messagesContainer
                if (!container) return

                // Check if user has scrolled away from bottom
                const scrolledToBottom =
                    container.scrollHeight -
                    container.scrollTop -
                    container.clientHeight <
                    100

                // todo this should be moved into the component not the store
                if (scrolledToBottom && !this.autoScroll) {
                    // Re-enable auto-scroll if user scrolls back to bottom
                    this.autoScroll = true
                } else if (!scrolledToBottom && this.autoScroll) {
                    // Disable auto-scroll if user scrolls up
                    this.autoScroll = false
                }
            }, 100)
        },

        scrollToBottom () {
            if (this.autoScroll) {
                this.$nextTick(() => {
                    const anchor = this.$refs.scrollAnchor
                    if (anchor) {
                        const container = this.$refs.messagesContainer
                        if (!container) return

                        container.scrollTo({
                            top: container.scrollHeight,
                            behavior: 'smooth'
                        })
                    }
                })
            }
        }
    }
}
</script>

<style lang="scss" scoped>
.ff-expert {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--ff-color-bg-app);
    overflow: hidden; // Prevent this container from scrolling
    position: relative;
}

.messages-container {
    flex: 1;
    overflow-y: auto;
    padding: 1rem; // p-4
    scroll-behavior: smooth;
    min-height: 0; // Important for flex child overflow

    // Custom scrollbar styling
    &::-webkit-scrollbar {
        width: 8px;
    }

    &::-webkit-scrollbar-track {
        background: transparent;
    }

    &::-webkit-scrollbar-thumb {
        background-color: var(--ff-color-border-strong);
        border-radius: 4px;

        &:hover {
            background-color: var(--ff-color-text-subtle);
        }
    }
}

.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    text-align: center;
    padding: 2rem;
    color: var(--ff-color-text-deep);

    .empty-state-icon {
        width: 4rem;
        height: 4rem;
        margin-bottom: 1rem;
        color: var(--ff-color-accent);

        svg {
            width: 100%;
            height: 100%;
        }
    }

    h3 {
        font-size: 1.5rem;
        font-weight: 600;
        color: var(--ff-color-text-strong);
        margin: 0 0 0.5rem 0;
    }

    p {
        font-size: 1rem;
        margin: 0;
        max-width: 400px;
    }
}

.scroll-anchor {
    height: 1px;
}

.messages-container.has-mode-switcher {
    padding-top: 4rem; // Extra padding to account for floating mode switcher
}
</style>
