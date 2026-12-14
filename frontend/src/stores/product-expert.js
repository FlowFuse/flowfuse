import { defineStore } from 'pinia'
import { v4 as uuidv4 } from 'uuid'
import { markRaw } from 'vue'

import expertApi from '../api/expert.js'
import { STREAMED_KINDS, isToolRecord } from '../composables/Components/expert/streamedActivity.js'
import { getFeedbackMessageUuids, serializeConversation } from '../composables/Components/expert/turnFeedback.js'
import useTimerHelper from '../composables/TimerHelper.js'

import { useAccountAuthStore } from './account-auth.js'
import { useAccountSettingsStore } from './account-settings.js'
import { useContextStore } from './context.js'
import { useProductAssistantStore } from './product-assistant.js'
import { EXPERT_SESSION_EXPIRY_MS, INSIGHTS_AGENT, SUPPORT_AGENT } from './product-expert-agents.js'
import { useProductExpertInsightsAgentStore } from './product-expert-insights-agent.js'
import { useProductExpertSupportAgentStore } from './product-expert-support-agent.js'
import { useUxDrawersStore } from './ux-drawers.js'
import { useUxStore } from './ux.js'

import { useMqttExpertTopicHelper } from '@/composables/services/MqttExpertTopicHelper'
import getAppOrchestrator from '@/services/app.orchestrator'
import {
    ERRORS_WITHOUT_CODES,
    FATAL_ERROR_CODES,
    PROTOCOL_BUG_ERROR_CODES,
    TERMINAL_CONNECTION_ERROR_CODE,
    THROTTLED_ERROR_CODES,
    TRANSIENT_ERROR_CODES
} from '@/services/mqtt.service'
import Product from '@/services/product.js'
import { connectionKey as teamConnectionKey } from '@/subscribers/team-subscriber.contract'

// How long a disconnect has to last before we mention it. Short drops reconnect on
// their own, and the notice tells the user to send another message or start a fresh
// session, which is wrong advice for a blip and stays in the transcript for good.
const DISCONNECT_NOTICE_DELAY = 15000

// How long a stopped turn holds the next send while waiting for the agent to confirm it ended.
// The composer stays locked meanwhile, so this is kept short.
const STOP_CONFIRM_TIMEOUT_MS = 15000

// A chat message belongs to the agent it came from, which may not be the active one
function agentStoreFor (agent) {
    return agent === SUPPORT_AGENT
        ? useProductExpertSupportAgentStore()
        : useProductExpertInsightsAgentStore()
}

// Each agent's chat subscriber and publisher, as registered with the orchestrator
const CHAT_CHANNEL_KEYS = {
    [SUPPORT_AGENT]: 'expertSupportChat',
    [INSIGHTS_AGENT]: 'expertInsightsChat'
}

export const useProductExpertStore = defineStore('product-expert', {
    state: () => ({
        agentMode: SUPPORT_AGENT, // support-agent or insights-agent
        loadingVariant: SUPPORT_AGENT,
        shouldWakeUpAssistant: false,
        // This tab was duplicated from one with a conversation, which was not carried over.
        duplicatedTabNotice: false,
        questionCadence: 'all', // 'all' = ask every clarifying question at once, 'one' = one at a time
        planMode: false,
        inFlightUpdates: [],
        pendingInput: '',
        // One-shot chat composer command, consumed and cleared like pendingInput.
        // 'request-plan-change' focuses an empty composer for the plan card's "Request
        // changes"; 'reset' clears a plan loaded via "Edit manually" but not sent.
        composerCommand: null,
        // question-card answers keyed by answer uuid, so a sent card survives a refresh
        questionAnswers: {},
        _seenTransactionIds: new Map(),
        // Ids of instances already announced as ready this conversation, so a restart or
        // reconnect reporting running again doesn't repeat the announcement.
        _relayedInstanceIds: new Set(),
        _relayedFailedInstanceIds: new Set(),
        // Sends waiting for the turn in flight to settle, so the agent never gets two
        // messages for one session at once. Not persisted, and raw since nothing renders it.
        _sendQueue: markRaw([]),
        _sendDraining: false,
        // Set while the broker connection is down, so system notices wait for the
        // reconnect instead of being published into a dead connection.
        _systemSendsHeld: false,
        // Open human-in-the-loop approval batch (#421). When a turn defers a tool batch
        // for approval the agent ends the turn and returns the card(s); we hold the
        // decisions here until every card is answered, then send them back in one resume
        // message. Persisted so a refresh mid-batch leaves the pending cards answerable (#8527).
        // { decisions: { [toolUseId]: 'approved'|'denied' }, toolKeys: { [id]: key }, remaining: number }
        _approvalBatch: null,
        // Pending "we got disconnected" notice, held back until the drop has lasted
        // long enough to be worth mentioning. Deliberately not persisted.
        _disconnectNoticeTimer: null,
        // The agent whose drop the pending notice is about
        _disconnectNoticeAgent: null
    }),
    getters: {
        _agentStore () {
            return agentStoreFor(this.agentMode)
        },
        /**
         * @return {import('vue').UnwrapRef<Map<unknown, unknown> | Map<any, any>> | import('vue').UnwrapRef<Map<unknown, unknown> | Map<any, any>>}
         * @private
         */
        _inFlightRequests () {
            return this._agentStore.inFlightRequests
        },
        _recentlyCompleted () {
            return this._agentStore.recentlyCompletedTransactions
        },
        abortController () { return this._agentStore.abortController },
        messages () { return this._agentStore.messages },
        activeTaskList () { return this._agentStore.activeTaskList },
        hasMessages () { return this._agentStore.messages.length > 0 },
        isSessionExpired () { return this._agentStore.sessionExpiredShown },
        isWaitingForResponse () { return !!this._agentStore.abortController || this._inFlightRequests.size > 0 || this.isStoppingTurn },
        // Once a live or stopping turn's reply bubble shows streamed activity, the loading
        // indicator drops its status lines and keeps only the dots. Agents that do not stream
        // keep both.
        hasStreamedActivity () {
            const stopping = this._agentStore.stoppingTransactions
            return this._agentStore.messages.some(m =>
                m._type === 'ai' &&
                (this._inFlightRequests.has(m._transactionId) || stopping.has(m._transactionId)) &&
                m.answer?.some(item => item._live)
            )
        },
        // A stopped turn runs on until the agent's next abort check. Until the agent says it
        // has ended, the session's next message would start a second turn alongside it.
        isStoppingTurn () {
            return this._agentStore.stoppingTransactions.size > 0
        },
        isSupportAgent: (state) => state.agentMode === SUPPORT_AGENT,
        isInsightsAgent: (state) => state.agentMode === INSIGHTS_AGENT,
        activePlanId () { return this._agentStore.activePlanId },
        hasSelectedCapabilities () {
            return useProductExpertInsightsAgentStore().selectedCapabilities?.length > 0
        },
        isInputDisabled () {
            if (this.isSessionExpired) return true
            if (this.isWaitingForResponse) return true
            return this.isInsightsAgent && !this.hasSelectedCapabilities
        },
        // startNewChat discards the session, so an expired one (and the response it
        // left hanging) does not stand in the way.
        isNewChatDisabled () {
            if (this.isWaitingForResponse && !this.isSessionExpired) return true
            return this.isInsightsAgent && !this.hasSelectedCapabilities
        },
        canImportFlows () {
            const assistantStore = useProductAssistantStore()
            return !!assistantStore.isImmersiveInstance && !!assistantStore.supportedActions['custom:import-flow']
        },
        canManagePalette () {
            const assistantStore = useProductAssistantStore()
            return !!assistantStore.isImmersiveInstance && !!assistantStore.supportedActions['core:manage-palette']
        },
        sessionId () { return this._agentStore.sessionId },
        shouldUseMqtt () {
            const featuresCheck = useAccountSettingsStore().featuresCheck
            return this.isInsightsAgent
                ? !!featuresCheck?.isExpertInsightsMqttFeatureEnabled
                : !!featuresCheck?.isExternalMqttBrokerFeatureEnabled
        },
        // Ratings feed the Expert's product analytics, so they only exist where telemetry is
        // not anonymized, and only over MQTT where the vote can be published.
        canRateTurns () {
            return !!this.shouldUseMqtt && useAccountSettingsStore().featuresCheck?.deployment === 'cloud'
        },
        // The AI messages that carry the rating row: the last one of each finished turn.
        feedbackMessageUuids () {
            if (!this.canRateTurns) {
                return new Set()
            }
            const stopping = this._agentStore.stoppingTransactions
            const messages = this._agentStore.messages
            const uuids = getFeedbackMessageUuids(messages, {
                isOpen: (message) => this._inFlightRequests.has(message._transactionId) || stopping.has(message._transactionId)
            })
            if (this.isWaitingForResponse) {
                const lastHuman = messages.map(m => m._type).lastIndexOf('human')
                messages.slice(lastHuman + 1)
                    .filter(message => !message._vote)
                    .forEach(message => uuids.delete(message._uuid))
            }
            return uuids
        }
    },
    actions: {
        setContext ({ data, sessionId }) {
            const featuresCheck = useAccountSettingsStore().featuresCheck
            if (!featuresCheck.isExpertAssistantFeatureEnabled && !featuresCheck.isExpertInsightsFeatureEnabled) {
                return
            }

            const supportAgentStore = useProductExpertSupportAgentStore()
            supportAgentStore.context = data

            if (sessionId) {
                supportAgentStore.sessionId = sessionId
            }

            this.shouldWakeUpAssistant = true
        },
        clearWakeUp () {
            this.shouldWakeUpAssistant = false
        },
        async hydrateClient () {
            const featuresCheck = useAccountSettingsStore().featuresCheck
            if (!featuresCheck.isExpertAssistantFeatureEnabled && !featuresCheck.isExpertInsightsFeatureEnabled) {
                return
            }

            // TODO: this need to be removed when we have https://github.com/FlowFuse/flowfuse/issues/6520 part of
            //  https://github.com/FlowFuse/flowfuse/issues/6519 as it's a hacky workaround to the expert drawer opening up
            //  before we have a team loaded
            const { waitWhile } = useTimerHelper()
            await waitWhile(() => !useContextStore().team, { cutoffTries: 60 })

            const agentStore = this._agentStore
            const team = useContextStore().team

            return expertApi
                .chat({
                    history: agentStore.context,
                    context: { teamId: team.id },
                    sessionId: agentStore.sessionId
                })
                .then((response) => {
                    return this.handleMessageResponse({
                        success: true,
                        answer: response.answer || []
                    })
                })
        },
        openAssistantDrawer (options = {}) {
            const featuresCheck = useAccountSettingsStore().featuresCheck
            const hasAssistant = featuresCheck.isExpertAssistantFeatureEnabled
            const hasInsights = featuresCheck.isExpertInsightsFeatureEnabled
            if (!hasAssistant && !hasInsights) return

            // If only one mode is available, ensure it is selected
            if (hasAssistant && !hasInsights) {
                this.setAgentMode(SUPPORT_AGENT)
            } else if (!hasAssistant && hasInsights) {
                this.setAgentMode(INSIGHTS_AGENT)
            }

            // Resume the session check interval if a persisted session exists (e.g. after page refresh)
            this.resumeSessionTimer()

            // In immersive editor context, navigate to the Expert tab instead of opening RightDrawer
            const contextStore = useContextStore()
            if (contextStore.isImmersiveEditor) {
                const drawersStore = useUxDrawersStore()
                if (!drawersStore.editorImmersiveDrawer.state) {
                    drawersStore.openEditorImmersiveDrawer()
                }
                const expertRouteName = contextStore.editorEntityType === 'device'
                    ? 'device-editor-expert'
                    : 'instance-editor-expert'
                // Lazy require: top-level import would form a cycle via Platform → RightDrawer → product-expert.js
                const router = require('@/routes.js').default
                return router.push({ name: expertRouteName, params: contextStore.route.params })
            }

            if (['team-dashboards-view', 'application-dashboards-view'].includes(contextStore.route?.name)) {
                const drawersStore = useUxDrawersStore()
                if (!drawersStore.editorImmersiveDrawer.state) {
                    drawersStore.openEditorImmersiveDrawer()
                }
                return import('../components/expert/Expert.vue')
                    .then(({ default: ExpertPanel }) => drawersStore.openRightDrawer({
                        component: markRaw(ExpertPanel),
                        header: { title: 'Expert' }
                    }))
            }

            if (this.agentMode === INSIGHTS_AGENT) {
                useProductExpertInsightsAgentStore().getCapabilities()
            }
            // Lazy import to avoid circular dep: product-expert.js → ExpertDrawer.vue → product-expert.js
            return import('../components/drawers/expert/ExpertDrawer.vue')
                .then(({ default: ExpertDrawer }) => useUxDrawersStore().openRightDrawer({
                    component: markRaw(ExpertDrawer),
                    fixed: options?.openPinned === true,
                    closeOnClickOutside: options?.openPinned !== true
                }))
        },
        wakeUpAssistant ({ shouldHydrateMessages = false } = {}) {
            if (this.shouldWakeUpAssistant) {
                const featuresCheck = useAccountSettingsStore().featuresCheck
                if (!featuresCheck.isExpertAssistantFeatureEnabled && !featuresCheck.isExpertInsightsFeatureEnabled) return

                this.clearWakeUp()

                if (shouldHydrateMessages) {
                    this.hydrateMessages(this._agentStore.context)
                }

                this.loadingVariant = 'transfer'

                return this.openAssistantDrawer({ openPinned: useUxDrawersStore().rightDrawer.expertState.pinned })
                    .then(() => this.hydrateClient())
                    .then(() => { this.loadingVariant = this.agentMode })
            }
        },
        setPendingInput (text) {
            this.pendingInput = text
        },
        saveQuestionAnswer (answerUuid, answer) {
            if (!answerUuid) {
                return
            }
            this.questionAnswers = { ...this.questionAnswers, [answerUuid]: answer }
        },
        setComposerCommand (command) {
            this.composerCommand = command
        },
        async openConversation () {
            const agentStore = this._agentStore

            if (agentStore.sessionId && this.isWaitingForResponse) {
                return undefined
            }
            if (!agentStore.sessionId) {
                agentStore.sessionId = uuidv4()
            }

            return this._enqueueSend(() => this._openConversation())
        },
        async _openConversation () {
            const agentStore = this._agentStore
            agentStore.abortController = markRaw(new AbortController())
            try {
                const result = await this.sendQuery({ query: '' })
                if (result) {
                    await this.handleMessageResponse(result)
                }
                return result
            } catch (error) {
                if (error.name === 'AbortError' || error.name === 'CanceledError') {
                    return undefined
                }
                if (!this.shouldUseMqtt) {
                    console.error('Expert API error:', error)
                }
                this.addPredefinedAiMessage('Sorry, I could not get started. Please refresh to try again.', { isError: true })
            } finally {
                agentStore.abortController = null
            }
        },
        handleQuery ({ query }) {
            return this._enqueueSend(() => this._handleQuery({ query }))
        },
        // Runs one send at a time. A job is finished once its turn has settled: the reply
        // arrived, or the turn was stopped or errored. Whoever settles a turn calls
        // _drainSendQueue to release the next job.
        _enqueueSend (job, { system = false, first = false } = {}) {
            return new Promise((resolve, reject) => {
                // A job sends through the agent that was active when it was queued.
                const entry = { job, agent: this.agentMode, system, resolve, reject }
                if (first) {
                    this._sendQueue.unshift(entry)
                } else {
                    this._sendQueue.push(entry)
                }
                this._drainSendQueue()
            })
        },
        _nextSendIndex () {
            // Jobs use the active agent's session and in-flight state, so only the ones
            // queued for it can run now; the rest wait for the user to switch back.
            return this._sendQueue.findIndex(entry => {
                if (entry.agent !== this.agentMode) return false
                return !(entry.system && this._systemSendsHeld)
            })
        },
        async _drainSendQueue () {
            if (this._sendDraining) return
            this._sendDraining = true
            try {
                while (!this.isWaitingForResponse) {
                    const index = this._nextSendIndex()
                    if (index < 0) break
                    const [{ job, resolve, reject }] = this._sendQueue.splice(index, 1)
                    try {
                        resolve(await job())
                    } catch (error) {
                        reject(error)
                    }
                }
            } finally {
                this._sendDraining = false
            }
        },
        async _handleQuery ({ query }) {
            const agentStore = this._agentStore

            // Auto-initialize session ID if not set
            if (!agentStore.sessionId) {
                agentStore.sessionId = uuidv4()
            }

            useUxStore().markOnboardingActive()

            // Start session timing on first message, or reset the clock on subsequent
            // messages so the session stays alive while the user is actively chatting
            if (!agentStore.sessionStartTime) {
                this.startSessionTimer()
            } else {
                agentStore.sessionStartTime = Date.now()
                agentStore.sessionWarningShown = false
                agentStore.sessionExpiredShown = false
            }

            // A new message supersedes any pending approval cards; the agent cancels the
            // abandoned tool calls next turn, so dismiss the cards now.
            this.cancelPendingToolApprovals('cancelled')

            // Add user message
            this.addUserMessage(query)

            agentStore.abortController = markRaw(new AbortController())

            try {
                // sendQuery resolves with the HTTP response to render; over MQTT it resolves
                // with nothing and the reply is rendered by receiveChatReply
                // instead. Rendering the response here — rather than at each call site — means
                // every entry point (composer, questions/plan cards) shows the reply without
                // having to remember to chain handleMessageResponse itself.
                const result = await this.sendQuery({ query })
                if (result) {
                    await this.handleMessageResponse(result)
                }
                return result
            } catch (error) {
                if (error.name === 'AbortError' || error.name === 'CanceledError') {
                    // User canceled request
                    this.addPredefinedAiMessage('Generation stopped.')
                } else {
                    // API error
                    if (!this.shouldUseMqtt) {
                        console.error('Expert API error:', error)
                        this.addPredefinedAiMessage('Sorry, I encountered an error. Please try again.',
                            { isError: true })
                    }
                }
            } finally {
                agentStore.abortController = null
            }
        },
        sendQuery ({ query, toolApprovals } = {}) {
            if (this.shouldUseMqtt) {
                return this.sendMqttQuery({ query, toolApprovals })
            } else {
                return this.sendHttpQuery({ query, toolApprovals })
            }
        },
        async sendHttpQuery ({ query, toolApprovals } = {}) {
            const agentStore = this._agentStore
            const payload = {
                query,
                context: {
                    ...useContextStore().expert,
                    agent: this.agentMode
                },
                sessionId: agentStore.sessionId,
                abortController: agentStore.abortController
            }
            // Resume a deferred approval turn (#421): the decisions drive the turn instead
            // of a new user query. Transport-agnostic — HTTP and MQTT both just carry it.
            if (toolApprovals) payload.toolApprovals = toolApprovals

            if (this.isInsightsAgent) {
                payload.context.selectedCapabilities = useProductExpertInsightsAgentStore().selectedCapabilities
            }

            return expertApi.chat(payload)
        },
        async sendMqttQuery ({ query, toolApprovals } = {}) {
            const transactionId = uuidv4()
            // The user can switch agents while the connection is made, but the question
            // belongs to the agent it was asked in
            const agent = this.agentMode

            try {
                await this._connectChat(agent)

                // add the query as an inFlight request
                agentStoreFor(agent).inFlightRequests.set(transactionId, { query, transactionId })
                // statuses left over from a turn that ended off screen must not open this one
                this._clearInFlightUpdates()

                const payload = { query }
                // Resume a deferred approval turn (#421): decisions drive the turn, no query.
                if (toolApprovals) payload.toolApprovals = toolApprovals

                await this._chatPublisher(agent).request(payload, transactionId)

                return Promise.resolve()
            } catch (e) {
                this._onMqttError(e, agent)
                return Promise.reject(e)
            }
        },
        // Fire-and-forget: a vote is not a turn, so it skips the send queue, the in-flight
        // registry and the approval cancel that a real request goes through.
        // The stored comment and share flag ride on every vote because the latest submission
        // replaces the earlier one. The conversation itself was already sent with the first share.
        async _publishTurnVote (message, vote) {
            const stored = {}
            if (message._comment) {
                stored.comment = message._comment
            }
            if (message._shared) {
                stored.share = true
            }
            // The vote is for a turn of the agent on screen when it was cast
            const agent = this.agentMode
            try {
                await this._connectChat(agent)
                await this._chatPublisher(agent).request({ vote: { ...stored, ...vote, turnId: message._transactionId } }, uuidv4())
                return true
            } catch (e) {
                console.warn('expert turn vote publish failed:', e)
                return false
            }
        },
        async rateTurn (messageUuid, value) {
            const message = this._agentStore.messages.find(m => m._uuid === messageUuid)
            if (!message || !this.canRateTurns || message._vote === value) {
                return false
            }
            const sent = await this._publishTurnVote(message, { value })
            if (sent) {
                message._vote = value
            }
            return sent
        },
        async submitTurnFeedback (messageUuid, { comment, share } = {}) {
            const messages = this._agentStore.messages
            const message = messages.find(m => m._uuid === messageUuid)
            const trimmed = typeof comment === 'string' ? comment.trim() : ''
            if (!message || !this.canRateTurns || !message._vote || message._feedbackSent || (!trimmed && !share)) {
                return false
            }
            const vote = { value: message._vote }
            if (trimmed) {
                vote.comment = trimmed
            }
            if (share) {
                vote.share = true
                vote.conversation = serializeConversation(messages, messageUuid)
            }
            const sent = await this._publishTurnVote(message, vote)
            if (sent) {
                if (trimmed) {
                    message._comment = trimmed
                }
                if (share) {
                    message._shared = true
                }
                message._feedbackSent = true
            }
            return sent
        },
        dismissTurnFeedback (messageUuid) {
            const message = this._agentStore.messages.find(m => m._uuid === messageUuid)
            if (message) {
                message._feedbackDismissed = true
            }
        },
        _chatPublisher (agent = this.agentMode) {
            return getAppOrchestrator().$publishers[CHAT_CHANNEL_KEYS[agent]]
        },
        _chatSubscriber (agent = this.agentMode) {
            return getAppOrchestrator().$subscribers[CHAT_CHANNEL_KEYS[agent]]
        },
        // An agent's subscriber and publisher share its chat connection. The subscriber
        // goes first so replies have somewhere to land. Connecting is a no-op while
        // connected under the agent's session, and disconnecting both closes the connection.
        async _connectChat (agent = this.agentMode) {
            const team = useContextStore().team
            // The two share one client, so both let go of a connection made under another
            // session before either reconnects under the current one
            const connectedSessionId = this._chatPublisher(agent).connectedSessionId()
            if (connectedSessionId && connectedSessionId !== agentStoreFor(agent).sessionId) {
                await this._disconnectChat(agent)
            }
            await this._chatSubscriber(agent).connect(team)
            await this._chatPublisher(agent).connect(team)
        },
        async _disconnectChat (agent = this.agentMode) {
            await this._chatPublisher(agent).disconnect()
            await this._chatSubscriber(agent).disconnect()
        },
        async fetchToolCatalog () {
            // Fetch the tool catalog for the permissions UI (#421) over HTTP, not MQTT:
            // the catalog is needed before any chat, so we must not open the broker
            // connection on mount. Store the returned `hash` to detect later drift.
            const assistantStore = useProductAssistantStore()

            const teamId = useContextStore().expert?.teamId
            if (!teamId) return

            try {
                const { catalog, hash } = await expertApi.getToolCatalog({ teamId })
                assistantStore.setToolCatalog(catalog || [], hash || null)
            } catch (e) {
                // Non-fatal: the agent still gates safely with defaults if the catalog
                // is unavailable; the settings UI simply shows no tools yet.
            }
        },
        async handleInFlightRequest ({ agent: messageAgent, topic, payload, transactionId, sessionId, chatTransactionId } = {}) {
            // A third-party MCP request comes with no agent, so it runs against the active one
            const agent = messageAgent ?? this.agentMode
            const agentStore = agentStoreFor(agent)

            // A third-party MCP request is addressed to this tab's browser session rather
            // than a chat session, and has no originating chat request to correlate with,
            // so it bypasses the correlation check below. Everything else keeps today's behaviour.
            const isBrowserSession = !!sessionId && sessionId === useAccountAuthStore().getSessionId()

            // dismiss messages from a different chat session
            if (!isBrowserSession && sessionId !== agentStore.sessionId) return

            // Tie the message to its originating chat turn: live means the turn is still
            // running, recently-completed covers a surface that trails the final reply. One
            // we cannot tie to either — a request left on the wire after Stop, or a stale
            // surface from an earlier turn — is dropped here: not applied, not run against
            // the editor, and not acked, so a stopped agent is not nudged to keep producing.
            const isLive = agentStore.inFlightRequests.has(chatTransactionId)
            const correlated = isBrowserSession ||
                isLive ||
                agentStore.recentlyCompletedTransactions.has(chatTransactionId)
            if (!correlated) return

            const servicesOrchestrator = getAppOrchestrator()
            const assistantStore = useProductAssistantStore()
            const topicHelper = useMqttExpertTopicHelper()

            const parsedTopic = topicHelper.parseTopic(topic)

            // MCP traffic rides the team connection - the expert client only exists once
            // the user has opened a chat. Keyed on the browser session rather than the
            // channel alone: the gateway still emits third-party requests on `support`
            // until it carries the channel on its UI routing context.
            const isMcpChannel = parsedTopic.agentChannel === 'mcp' || isBrowserSession

            // Errors on the MCP path must not post into the chat transcript, there may not
            // be a chat open at all.
            const reportError = (e) => {
                if (isMcpChannel) {
                    console.warn('MCP in-flight request failed:', e)
                } else {
                    this._onMqttError(e)
                }
            }

            // Streamed activity rides expert:status-message with a `kind`. It renders on the
            // turn's reply, so it is neither acked nor shown on the loading line, and a kind
            // this client does not know is ignored whole.
            if (parsedTopic.inflightType === 'expert:status-message' && payload?.kind != null) {
                if (STREAMED_KINDS.includes(payload.kind) && isLive) {
                    this._appendStreamedActivity(chatTransactionId, payload, agent)
                }
                return
            }

            // expert:tasks has its own panel; its status rides expert:status-message.
            // Every other inflight type feeds the loading line, but only while the turn is
            // still live: a status trailing the final reply must not repaint the next turn.
            if (parsedTopic.inflightType !== 'expert:tasks' && isLive && agent === this.agentMode) {
                this._addInFlightUpdate(payload.status || payload.toolname || 'Processing request...')
            }

            const responseTopic = topicHelper.buildTopic({
                entityType: parsedTopic.entityType,
                entityId: parsedTopic.entityId,
                agentChannel: parsedTopic.agentChannel,
                topicType: 'inflight',
                topicAction: 'response',
                inflightType: parsedTopic.inflightType,
                sessionId: sessionId || agentStore.sessionId
            })

            // Every branch answers on the same envelope; only the body differs. MCP answers
            // go back on the team connection, chat ones through the agent's publisher.
            const respond = (body) => {
                if (!isMcpChannel) {
                    return this._chatPublisher(agent).respond(responseTopic, { body, transactionId, sessionId, chatTransactionId })
                }
                return servicesOrchestrator.$services.mqtt.publishMessage(teamConnectionKey(useContextStore().team?.id), {
                    qos: 2,
                    topic: responseTopic,
                    payload: JSON.stringify(body),
                    correlationData: transactionId,
                    userProperties: {
                        sessionId,
                        transactionId: chatTransactionId,
                        origin: window.origin || window.location.origin
                    }
                })
            }

            switch (true) {
            case parsedTopic.inflightType === 'expert:status-message':
                try {
                    await respond({ ack: true })
                } catch (e) {
                    console.warn('expert:status-message ack failed:', e)
                }
                break
            case parsedTopic.inflightType === 'expert:tasks': {
                const items = Array.isArray(payload.items) ? payload.items : []
                // The active plan is agent-owned and arrives on its own field: a plan is
                // activated before it has any tasks, so hold the id regardless of the item
                // count rather than losing it whenever the list is empty.
                agentStore.activePlanId = payload.planId ?? null
                agentStore.activeTaskList = items.length
                    ? { planId: payload.planId ?? null, title: payload.title || 'Tasks', items }
                    : null
                try {
                    await respond({ ack: true })
                } catch (e) {
                    console.warn('expert:tasks ack failed:', e)
                }
                break
            }
            case parsedTopic.inflightType === 'automation-ui:mcp-get-features': {
                // handle UI MCP features request
                try {
                    const automationsService = servicesOrchestrator.$services.automations
                    const tools = automationsService.getToolDefinitions()

                    await respond({ tools })
                } catch (e) {
                    reportError(e)
                }
                break
            }
            case parsedTopic.inflightType === 'automation-ui:mcp-call-tool': {
                // handle UI MCP tool invocation request
                try {
                    const automationsService = servicesOrchestrator.$services.automations
                    const { name, input } = payload?.data || {}
                    const result = await automationsService.dispatch(name, input)

                    await respond(result)
                } catch (e) {
                    reportError(e)
                }
                break
            }
            case parsedTopic.inflightType.startsWith('automation:'): {
                // passes automation requests to the Assistant
                const action = `automation/${parsedTopic.inflightType.replace('automation:', '')}`
                let result
                try {
                    result = await assistantStore.invokeActionAwaitResponse({
                        action,
                        params: payload.params || {},
                        sessionId,
                        chatTransactionId,
                        transactionId
                    })
                } catch (e) {
                    // A failed editor action is not a lost connection.
                    result = { action, success: false, error: e?.message || String(e) }
                }
                try {
                    await respond(result)
                } catch (e) {
                    reportError(e)
                }
                break
            }
            default:
                // do nothing
            }
        },
        async handleMessageResponse (response, transactionId, agent = this.agentMode) {
            // ignore aborted messages through mqtt
            if (Object.prototype.hasOwnProperty.call(response, 'aborted') && response.aborted === true) return

            // Tool-catalog freshness (#421): the agent stamps a catalog hash on every
            // response. If it differs from what we hold, the catalog drifted (e.g. a
            // rolling deploy landed a new tool version) — refetch the full list in the
            // background. Only the small hash rides on each interaction.
            const incomingHash = response?.toolCatalogHash
            if (incomingHash && incomingHash !== useProductAssistantStore().toolCatalogHash) {
                this.fetchToolCatalog()
            }

            if (response.answer && Array.isArray(response.answer)) {
                if (transactionId && this._turnBubbles(transactionId, agent).length > 0) {
                    this._mergeFinalAnswer(transactionId, response, agent)
                } else {
                    this.addAiMessage(response, transactionId, agent)
                }
                // The loading line belongs to the agent on screen
                if (agent === this.agentMode) {
                    this._clearInFlightUpdates()
                }
                // A deferred-approval turn (#421) ends with one card per tool that needs
                // approval. Track the batch so we can send every decision back at once.
                if (response.kind === 'tool-approval') {
                    this.beginApprovalBatch(response.answer)
                }
            }
        },
        // A chat reply with no answer is the agent reporting a failure. The turn ends rather
        // than staying on loading, and a turn the user started gets the same notice an HTTP
        // error does. A system notice has nobody waiting on it, so its failure stays quiet.
        _endFailedTurn (transactionId, agent, { notify }) {
            this._closeTurnItems(transactionId, agent)
            if (agent === this.agentMode) {
                this._clearInFlightUpdates()
            }
            if (!notify) return

            this.addAiMessage({
                generated: true,
                error: true,
                answer: [{ content: 'Sorry, I encountered an error. Please try again.' }]
            }, transactionId, agent)
        },
        // Register the approval cards returned by a deferred turn (#421). The agent has
        // ended the turn and left memory; we collect the user's decisions here until every
        // card is answered, then resumeToolApprovals() sends them back in one message.
        beginApprovalBatch (cards = []) {
            const toolKeys = {}
            let remaining = 0
            for (const c of cards) {
                const id = c.toolUseId || c.id
                if (!id) continue
                toolKeys[id] = c.toolKey
                remaining++
            }
            this._approvalBatch = remaining > 0 ? { decisions: {}, toolKeys, remaining } : null
        },
        // A card was answered. Record the decision, reflect it on the card, apply any session
        // "always" grant, and once the whole batch is answered resume the turn (#421).
        resolveToolApproval ({ id, approved, always } = {}) {
            const batch = this._approvalBatch
            if (!batch || !(id in batch.toolKeys) || (id in batch.decisions)) return
            const permStore = useProductAssistantStore()
            // "Always allow/deny" is scoped to this chat session (not persisted): it grants
            // for the rest of this chat and resets on Start Over / refresh. The user can make
            // it permanent from the settings dialog. It rides the resume's context so the
            // agent stops asking for this tool for the rest of the chat.
            if (always && batch.toolKeys[id]) {
                permStore.setSessionToolOverride(batch.toolKeys[id], approved ? 'allow' : 'deny')
            }
            // Reflect exactly what was pressed on the card so its buttons disable and the
            // outcome (incl. "for this chat") shows.
            const status = approved
                ? (always ? 'always-allowed' : 'approved')
                : (always ? 'always-denied' : 'denied')
            permStore.setToolApprovalStatus(id, status)
            batch.decisions[id] = approved ? 'approved' : 'denied'
            batch.remaining--
            if (batch.remaining <= 0) {
                const decisions = batch.decisions
                this._approvalBatch = null
                this.resumeToolApprovals(decisions)
            }
        },
        // Send the batch decisions back to continue the deferred turn (#421). This is an
        // ordinary chat request with no query — the toolApprovals map drives it. The agent
        // resumes from the persisted tool calls, runs the approved ones, and continues.
        // Transport-agnostic: over MQTT the reply arrives via the push handler; over HTTP it
        // is the awaited response, rendered here (mirrors handleQuery).
        resumeToolApprovals (decisions) {
            return this._enqueueSend(() => this._resumeToolApprovals(decisions))
        },
        async _resumeToolApprovals (decisions) {
            const agentStore = this._agentStore
            agentStore.abortController = markRaw(new AbortController())
            try {
                const result = await this.sendQuery({ query: '', toolApprovals: decisions })
                if (result) {
                    await this.handleMessageResponse(result)
                }
                return result
            } catch (error) {
                if (error.name === 'AbortError' || error.name === 'CanceledError') {
                    this.addPredefinedAiMessage('Generation stopped.')
                } else if (!this.shouldUseMqtt) {
                    console.error('Expert API error:', error)
                    this.addPredefinedAiMessage('Sorry, I encountered an error. Please try again.', { isError: true })
                }
            } finally {
                agentStore.abortController = null
            }
        },
        // Abandon the open approval batch (chat stop / Start Over / new message): mark any
        // unanswered card with the given outcome so it stops looking pending, and drop the
        // batch. A new message passes 'cancelled'; stop/Start Over keep 'denied'.
        cancelPendingToolApprovals (status = 'denied') {
            const batch = this._approvalBatch
            if (!batch) return
            const permStore = useProductAssistantStore()
            for (const id of Object.keys(batch.toolKeys)) {
                if (!(id in batch.decisions)) {
                    permStore.setToolApprovalStatus(id, status)
                }
            }
            this._approvalBatch = null
        },
        async startOver () {
            const agentStore = this._agentStore
            // Unblock any approval still awaiting a decision before we drop its message,
            // so the agent's paused tool call resolves (as denied) instead of hanging.
            this.cancelPendingToolApprovals()

            // The transcript this notice belonged to is about to be cleared.
            this._clearDisconnectNotice()

            // Queued sends belong to the conversation being dropped.
            this._dropSendQueue()
            // The old session's reply can no longer arrive, so don't stay waiting on it.
            this._inFlightRequests.clear()
            // A turn still stopping writes to the old session only, so the new one needn't wait.
            this._clearStoppingTurns()

            agentStore.sessionId = uuidv4()
            agentStore.messages = []
            agentStore.activeTaskList = null
            agentStore.activePlanId = null
            agentStore.recentlyCompletedTransactions.clear()
            this.questionAnswers = {}
            this._relayedInstanceIds.clear()
            this._relayedFailedInstanceIds.clear()

            // A new chat drops the per-session tool grants ("Always allow/deny for this chat")
            // and the resolved-approval outcomes tied to the messages we just cleared.
            const permStore = useProductAssistantStore()
            permStore.clearSessionToolOverrides()
            permStore.clearToolApprovalStatuses()

            if (this.shouldUseMqtt) {
                await this._disconnectChat()
            }

            // Reset session timing
            this.resetSessionTimer()
            this.startSessionTimer()

            // Clear resource selection
            const insightsStore = useProductExpertInsightsAgentStore()
            insightsStore.setSelectedCapabilities([])
            await insightsStore.getCapabilities()

            // Add welcome message for current mode
            this.addWelcomeMessageIfNeeded()
        },
        async startNewChat ({ query }) {
            if (this.isWaitingForResponse) {
                this.stopInflightChat()
                this.setAbortController(null)
            }
            // The resources picked for the old chat are the ones this query was typed against
            const insightsStore = useProductExpertInsightsAgentStore()
            const selectedCapabilities = insightsStore.selectedCapabilities
            await this.startOver()
            insightsStore.setSelectedCapabilities(selectedCapabilities)
            return this.handleQuery({ query })
        },
        setAbortController (controller) {
            this._agentStore.abortController = controller ? markRaw(controller) : null
        },
        reset () {
            this._dropSendQueue()
            this._agentStore.reset()
            this.$reset()
        },
        _dropSendQueue () {
            this._sendQueue.splice(0).forEach(({ resolve }) => resolve(undefined))
        },
        addWelcomeMessageIfNeeded () {
            const currentMode = this.agentMode
            const hasMessages = this._agentStore.messages.length > 0

            if (hasMessages) {
                return
            }

            const welcomeMessages = {
                [SUPPORT_AGENT]: 'Hello! I am here to help you get started with FlowFuse and Node-RED. I can build industrial application for you, answer your questions and provide links to documentation, or help you debug your existing flows. How can I assist you today?',
                [INSIGHTS_AGENT]: 'Hello! I can help you gather insights by interacting with your configured resources and MCP tools in your Node-RED instances. What would you like to find out?'
            }

            const noResourcesMessage = 'Hello! To use Insights mode, you\'ll need to configure MCP servers in your Node-RED instances first. Once configured, I can help you interact with your flows and gather insights. Switch to Support mode if you need help getting started or watch this [introduction to Node-RED MCP server nodes](https://youtu.be/troUvaF8V68?si=P9GedupXhe5-ifaa).'

            // Determine which message to show
            let message = welcomeMessages[currentMode]

            // In Insights mode, check if capabilities are available
            if (currentMode === INSIGHTS_AGENT) {
                const capabilities = useProductExpertInsightsAgentStore().capabilityServers
                if (!capabilities || capabilities.length === 0) {
                    message = noResourcesMessage
                }
            }

            if (message) {
                this.addPredefinedAiMessage(message)
            }
        },
        // Session timing actions
        _startSessionCheckInterval () {
            const agentStore = this._agentStore
            const timer = setInterval(() => {
                const elapsed = Date.now() - agentStore.sessionStartTime
                const warningThreshold = 25 * 60 * 1000 // 25 minutes
                const expirationThreshold = EXPERT_SESSION_EXPIRY_MS

                if (elapsed >= warningThreshold && !agentStore.sessionWarningShown) {
                    agentStore.sessionWarningShown = true
                    this.addSystemMessage({
                        message: 'Your conversation history will expire soon. You can start a new conversation when this one expires.',
                        type: 'warning'
                    }, agentStore)
                }

                if (elapsed >= expirationThreshold && !agentStore.sessionExpiredShown) {
                    agentStore.sessionExpiredShown = true
                    this.addSystemMessage({
                        message: 'Your conversation history has expired. Chat is now disabled. Click "Start Over" to begin a new conversation.',
                        type: 'expired'
                    }, agentStore)
                }
            }, 30000)

            agentStore.setSessionCheckTimer(timer)
        },
        startSessionTimer () {
            const agentStore = this._agentStore

            if (agentStore.sessionCheckTimer) {
                clearInterval(agentStore.sessionCheckTimer)
            }

            agentStore.sessionStartTime = Date.now()
            agentStore.sessionWarningShown = false
            agentStore.sessionExpiredShown = false

            this._startSessionCheckInterval()
        },
        resetSessionTimer () {
            const agentStore = this._agentStore
            if (agentStore.sessionCheckTimer) {
                clearInterval(agentStore.sessionCheckTimer)
                agentStore.sessionCheckTimer = null
            }
            agentStore.sessionStartTime = null
            agentStore.sessionWarningShown = false
            agentStore.sessionExpiredShown = false
        },
        // Restart the session check interval without resetting sessionStartTime.
        // Used after page refresh to let the persisted timer continue its course.
        resumeSessionTimer () {
            const agentStore = this._agentStore
            if (!agentStore.sessionStartTime || agentStore.sessionCheckTimer || agentStore.sessionExpiredShown) return
            this._startSessionCheckInterval()
        },
        /**
         *
         * @param {'support-agent' | 'insights-agent'} mode
         */
        setAgentMode (mode) {
            if (![INSIGHTS_AGENT, SUPPORT_AGENT].includes(mode)) return
            this.agentMode = mode
            this.loadingVariant = mode
            // Sends queued for this agent while the other one was active can go out now.
            this._drainSendQueue()
        },
        /**
         * Sets how clarifying questions are asked: all at once or one at a time.
         * @param {'all' | 'one'} cadence
         */
        setQuestionCadence (cadence) {
            if (!['all', 'one'].includes(cadence)) return
            this.questionCadence = cadence
        },
        setPlanMode (enabled) {
            this.planMode = !!enabled
        },
        approvePlan () {
            // Approving exits read-only plan mode so the build runs as a normal acting turn,
            // and clears any plan text loaded into the composer via "Edit manually".
            // Building stays on: the instance gets created after this, and over MQTT
            // handleQuery resolves once the approval is published, not when the reply arrives
            this.setPlanMode(false)
            this.setComposerCommand('reset')
            return this.handleQuery({ query: 'Approved. Proceed with the plan.' })
        },
        /**
         * Adds a system message to the application's message store.
         *
         * @param {Object} payload - An object containing the message details.
         * @param {string} [payload.message=''] - The content of the system message.
         * @param {string} [payload.type='warning'] - The type of system message (e.g., 'warning', 'info', or 'error').
         * @param {Object} [agentStore] - The agent whose chat gets the message; defaults to the active agent.
         */
        addSystemMessage ({ message = '', type = 'warning' }, agentStore = this._agentStore) {
            if (!['warning', 'expired'].includes(type) || !message.length) return
            agentStore.messages.push({
                _type: 'system',
                _variant: type,
                message,
                _timestamp: Date.now(),
                _uuid: uuidv4()
            })
        },
        addEventMessage (system) {
            if (!system?.kind) return
            this._agentStore.messages.push({
                _type: 'event',
                kind: system.kind,
                payload: system,
                _timestamp: Date.now(),
                _uuid: uuidv4()
            })
        },
        addPredefinedAiMessage (message, { isError = false, code = null, agent = this.agentMode } = {}) {
            const { messages } = agentStoreFor(agent)
            const lastThree = messages.slice(-3)
            const recentErrorCodes = lastThree.map(msg => msg.errorCode).filter(Boolean)

            // When using MQTT, ignore duplicate error messages (e.g., during connection loss or reconnection attempts)
            // to prevent repetition in the message history
            if (!this.shouldUseMqtt || !recentErrorCodes.includes(code)) {
                messages.push({
                    _type: 'ai',
                    generated: true,
                    error: isError,
                    errorCode: code,
                    answer: [{ content: message, _streamed: false, _uuid: uuidv4() }],
                    _timestamp: Date.now(),
                    _streamed: false,
                    _uuid: uuidv4()
                })
            }
        },
        addAiMessage (message, transactionId, agent = this.agentMode) {
            const answer = message.answer
                ? message.answer.map(a => ({ ...a, _uuid: uuidv4(), _streamed: false }))
                : []
            agentStoreFor(agent).messages.push({
                ...message,
                answer,
                _type: 'ai',
                _timestamp: Date.now(),
                _streamed: false,
                _uuid: uuidv4(),
                ...(transactionId && { _transactionId: transactionId })
            })
        },
        // Place one streamed item in the turn's reply bubble, creating the bubble on the
        // first item. An id already in the bubble is replaced in place; otherwise the item
        // goes in seq order, so events arriving out of order still render in order.
        _appendStreamedActivity (transactionId, event, agent = this.agentMode) {
            if (!transactionId || !event) return

            // A streamed tool record moves its own kind to recordKind, so the card sees the
            // same shape as the record in the final answer.
            let item = event
            if (event.kind === 'tool-record') {
                const { recordKind, ...record } = event
                item = { ...record, kind: recordKind || 'mcp_tool' }
            }

            const found = item.id ? this._findTurnItem(transactionId, a => a.id === item.id, agent) : null
            if (found) {
                const { bubble, index } = found
                const existing = bubble.answer[index]
                // An update that arrives late must not roll a newer one back, nor reopen a
                // finished block. The item keeps its first seq so the bubble stays sorted;
                // _latestSeq tracks the newest update.
                const latestSeq = existing._latestSeq ?? existing.seq
                const isOlder = typeof latestSeq === 'number' && typeof item.seq === 'number' && item.seq < latestSeq
                if (isOlder || (existing.done === true && item.done !== true)) return
                bubble.answer.splice(index, 1, {
                    ...existing,
                    ...item,
                    seq: existing.seq ?? item.seq,
                    _latestSeq: item.seq ?? latestSeq,
                    _uuid: existing._uuid,
                    _streamed: true,
                    _live: true
                })
                return
            }
            this._insertBySeq(this._openTurnBubble(transactionId, agent), { ...item, _uuid: uuidv4(), _streamed: true, _live: true })
        },
        _turnBubbles (transactionId, agent = this.agentMode) {
            return agentStoreFor(agent).messages.filter(m => m._type === 'ai' && m._transactionId === transactionId)
        },
        _findTurnItem (transactionId, predicate, agent = this.agentMode) {
            for (const bubble of this._turnBubbles(transactionId, agent)) {
                const index = bubble.answer.findIndex(predicate)
                if (index !== -1) return { bubble, index }
            }
            return null
        },
        // New items go to the turn's last bubble while it is the last message. Once another
        // message has landed below it, they start a new bubble so the chat keeps the order
        // things happened in.
        _openTurnBubble (transactionId, agent = this.agentMode) {
            const messages = agentStoreFor(agent).messages
            const last = messages[messages.length - 1]
            if (last?._type === 'ai' && last._transactionId === transactionId) return last
            const bubble = {
                answer: [],
                _type: 'ai',
                _timestamp: Date.now(),
                _streamed: false,
                _uuid: uuidv4(),
                _transactionId: transactionId
            }
            messages.push(bubble)
            return messages[messages.length - 1]
        },
        _insertBySeq (bubble, entry) {
            if (typeof entry.seq !== 'number') {
                bubble.answer.push(entry)
                return
            }
            const insertBefore = bubble.answer.findIndex(a => typeof a.seq === 'number' && a.seq > entry.seq)
            if (insertBefore === -1) {
                bubble.answer.push(entry)
            } else {
                bubble.answer.splice(insertBefore, 0, entry)
            }
        },
        // The final reply lands in the bubbles its streamed items built. Tool records it
        // carries upgrade the streamed card with the same id; the rest is appended.
        _mergeFinalAnswer (transactionId, response, agent = this.agentMode) {
            const rest = []
            for (const item of response.answer) {
                const found = item.id && isToolRecord(item)
                    ? this._findTurnItem(transactionId, a => a.id === item.id && isToolRecord(a), agent)
                    : null
                if (found) {
                    const { bubble, index } = found
                    const existing = bubble.answer[index]
                    bubble.answer.splice(index, 1, { ...existing, ...item, seq: existing.seq ?? item.seq, _uuid: existing._uuid })
                } else {
                    rest.push(item)
                }
            }
            const bubbles = this._turnBubbles(transactionId, agent)
            const target = rest.length > 0 ? this._openTurnBubble(transactionId, agent) : bubbles[bubbles.length - 1]
            for (const item of rest) {
                this._insertBySeq(target, { ...item, _uuid: uuidv4(), _streamed: false })
            }
            const { answer: _answer, ...fields } = response
            Object.assign(target, fields)
            this._closeTurnItems(transactionId, agent)
        },
        // A finished or stopped turn leaves no item still running.
        _closeTurnItems (transactionId, agent = this.agentMode) {
            for (const bubble of this._turnBubbles(transactionId, agent)) {
                bubble.answer.forEach((item, index) => {
                    if (item.done === false) {
                        bubble.answer.splice(index, 1, { ...item, done: true })
                    }
                })
            }
        },
        /**
         * A duplicated tab starts as a copy of the original, conversation included. Chats
         * cannot be carried between tabs yet, so the copy drops both agents' conversations
         * and says so once. Runs at boot, before anything has connected.
         */
        startFreshInDuplicatedTab () {
            const agentStores = [useProductExpertSupportAgentStore(), useProductExpertInsightsAgentStore()]
            this.duplicatedTabNotice = agentStores.some(agentStore => agentStore.messages.some(message => message._type === 'human'))

            agentStores.forEach(agentStore => {
                agentStore.sessionId = null
                agentStore.messages = []
                agentStore.activeTaskList = null
                agentStore.activePlanId = null
                agentStore.sessionStartTime = null
                agentStore.sessionWarningShown = false
                agentStore.sessionExpiredShown = false
            })
            this.questionAnswers = {}
            this._approvalBatch = null

            // The per-chat tool grants and approval outcomes belong to the conversation left behind
            const permStore = useProductAssistantStore()
            permStore.clearSessionToolOverrides()
            permStore.clearToolApprovalStatuses()
        },
        dismissDuplicatedTabNotice () {
            this.duplicatedTabNotice = false
        },
        addUserMessage (message) {
            // Sending a message is starting the new chat
            this.duplicatedTabNotice = false
            this._agentStore.messages.push({
                _type: 'human',
                content: message,
                _timestamp: Date.now(),
                _uuid: uuidv4()
            })
        },
        updateMessageStreamedState (uuid) {
            let message = useProductExpertSupportAgentStore().messages.find(m => m._uuid === uuid)
            if (!message) {
                message = useProductExpertInsightsAgentStore().messages.find(m => m._uuid === uuid)
            }
            if (message) {
                message._streamed = true
            }
        },
        updateAnswerStreamedState ({ messageUuid, answerUuid }) {
            let message = useProductExpertSupportAgentStore().messages.find(m => m._uuid === messageUuid)
            if (!message) {
                message = useProductExpertInsightsAgentStore().messages.find(m => m._uuid === messageUuid)
            }
            if (message) {
                const answer = message.answer?.find(a => a._uuid === answerUuid)
                if (answer) {
                    answer._streamed = true
                }
            }
        },
        hydrateMessages (messages) {
            if (!messages) return
            // both predicates must return real booleans: the switch(true)
            // below matches with strict equality, so a truthy string (e.g.
            // the query text) would silently never match
            const isAiMessage = (message) => Boolean(message.answer && Array.isArray(message.answer))
            const isUserMessage = (message) => Boolean(Object.prototype.hasOwnProperty.call(message, 'query') && message.query)

            messages.forEach((message) => {
                switch (true) {
                case isAiMessage(message):
                    this.addAiMessage(message)
                    break
                case isUserMessage(message):
                    this.addUserMessage(message.query)
                    break
                default:
                    // do nothing, unrecognized message
                }
            })
        },
        // A reply that is a repeat delivery (QoS 1 retries, bridge re-fires, redundant
        // resubscribes) is dropped. Runs synchronously before any await so a second
        // delivery can't race past the check.
        _isDuplicateDelivery (transactionId) {
            if (!transactionId) return false
            if (this._seenTransactionIds.has(transactionId)) return true
            this._seenTransactionIds.set(transactionId, true)
            if (this._seenTransactionIds.size > 200) {
                this._seenTransactionIds.delete(this._seenTransactionIds.keys().next().value)
            }
            return false
        },
        // The final chat response of a turn, from the chat subscriber
        async receiveChatReply ({ agent, transactionId, payload }) {
            // Ahead of the duplicate check, which the abort's acknowledgement under the same id
            // already tripped. That acknowledgement only means the abort arrived. Any other
            // reply means the turn has ended: its stop notice, or the answer of a turn that was
            // already past its last abort check.
            if (agentStoreFor(agent).stoppingTransactions.has(transactionId)) {
                if (!payload.aborted || payload.turnStopped) {
                    this._turnStopped(transactionId, agent)
                }
                return
            }

            if (this._isDuplicateDelivery(transactionId)) return

            // no matching in-flight request means the turn was stopped or already
            // resolved; ignore it and record no completion for it
            const { inFlightRequests, recentlyCompletedTransactions } = agentStoreFor(agent)
            const request = inFlightRequests.get(transactionId)
            if (!request) return
            inFlightRequests.delete(transactionId)
            // remember the finished turn briefly so a surface that trails this reply is
            // still applied, evicting the oldest id to keep the set bounded
            recentlyCompletedTransactions.set(transactionId, true)
            if (recentlyCompletedTransactions.size > 50) {
                recentlyCompletedTransactions.delete(recentlyCompletedTransactions.keys().next().value)
            }
            try {
                if (Array.isArray(payload.answer) || payload.aborted === true) {
                    await this.handleMessageResponse(payload, transactionId, agent)
                } else {
                    console.error('Expert API error:', payload.error || payload)
                    this._endFailedTurn(transactionId, agent, { notify: !request.system })
                }
            } finally {
                this._drainSendQueue()
            }
        },
        // A request the agent sends while a turn runs (action invocation, status update),
        // from the chat subscriber
        async receiveChatInflight ({ agent, topic, payload, transactionId, sessionId, chatTransactionId }) {
            if (this._isDuplicateDelivery(transactionId)) return
            await this.handleInFlightRequest({ agent, topic, payload, transactionId, sessionId, chatTransactionId })
        },
        _clearDisconnectNotice () {
            if (this._disconnectNoticeTimer) {
                clearTimeout(this._disconnectNoticeTimer)
                this._disconnectNoticeTimer = null
            }
            this._disconnectNoticeAgent = null
        },
        onChatConnectionClosed (agent = this.agentMode) {
            // The notice talks to the chat on screen, so a drop of the other agent's
            // connection waits for the reconnect quietly
            if (agent !== this.agentMode) return

            // A drop that recovers on its own is not worth a message, so hold the notice
            // back and let the reconnect cancel it. Close can fire more than once for the
            // same outage, so an already pending notice keeps its original deadline.
            if (this._disconnectNoticeTimer) {
                if (this._disconnectNoticeAgent === agent) return
                // The pending notice is for the agent the user has since left
                this._clearDisconnectNotice()
            }

            this._disconnectNoticeAgent = agent
            this._disconnectNoticeTimer = setTimeout(() => {
                this._clearDisconnectNotice()
                this._postDisconnectNotice(agent)
            }, DISCONNECT_NOTICE_DELAY)
        },
        _postDisconnectNotice (agent = this.agentMode) {
            const rand = Math.floor(Math.random() * 6)
            const message = [
                'Looks like we got disconnected. Send another message to pick up where we left off, or start a fresh session.',
                'The connection took an unscheduled vacation. You can keep going by sending a message, or start a new session.',
                'I blinked and lost you there. Drop me a message to continue, or start over — no hard feelings.',
                'Well, that was rude of the connection. Send a message to resume, or kick off a new session.',
                "We got cut off mid-conversation. Send a message to jump back in, or start fresh if you'd prefer.",
                'The line went dead on us. You can pick this back up with a new message, or start a clean session.'
            ][rand]

            this.addPredefinedAiMessage(
                message,
                { isError: true, code: 'con_close', agent }
            )
        },
        // The chat connection is up and subscribed, on first connect and every reconnect
        onChatConnected (agent = this.agentMode) {
            // Only the support agent takes system notices
            if (agent === SUPPORT_AGENT) {
                this._systemSendsHeld = false
            }

            // We heard back from the broker, so the pending disconnect notice is stale,
            // whether or not the agent is the one on screen
            if (this._disconnectNoticeAgent === agent) {
                this._clearDisconnectNotice()
            }

            if (agent !== this.agentMode) {
                this._drainSendQueue()
                return
            }

            // if the last message was an error, it means we just reconnected after a failure
            // letting users know that everything is all right
            const lastMessage = this.messages.length > 0 ? this.messages[this.messages.length - 1] : null
            if (lastMessage && lastMessage.error) {
                const rand = Math.floor(Math.random() * 9)
                this.addPredefinedAiMessage([
                    "I'm back! Sorry about that — where were we?",
                    'Reconnected. Miss me? Let\'s pick up where we left off.',
                    'And we\'re back in business. Carry on as if nothing happened.',
                    'That was a close one. I have returned.',
                    'Plot twist — I survived. What did I miss?',
                    'Back online. Pretend that little intermission never happened.',
                    'The prodigal connection has returned. Did you redecorate while I was gone?',
                    'I clawed my way back. What were we talking about?',
                    'Dropped out for a sec but I never stopped thinking about your question.'
                ][rand])
            }

            this._drainSendQueue()
        },
        _fatalErrorMessage () {
            const rand = Math.floor(Math.random() * 3)
            return [
                "Something went seriously wrong and I can't fix it by trying again. Please start over.",
                "I've hit a wall I can't climb over. Starting over should get things moving again.",
                "That's a hard stop — this one's beyond my self-repair skills. Try starting over."
            ][rand]
        },
        // Ends an agent's open turns once the agent can no longer answer them
        _endTurns (agent) {
            const agentStore = agentStoreFor(agent)
            for (const transactionId of agentStore.inFlightRequests.keys()) {
                this._closeTurnItems(transactionId, agent)
            }
            agentStore.inFlightRequests.clear()
            agentStore.activeTaskList = null
        },
        _onMqttError (err, agent) {
            this.handleMqttError(err.code, err.message, agent)
        },
        _addInFlightUpdate (status) {
            this.inFlightUpdates.push(status)
        },
        _clearInFlightUpdates () {
            this.inFlightUpdates = []
        },
        async handleMqttError (code, reason, agent = this.agentMode) {
            // Permanent config errors, and a connection the transport gave up on, such as
            // chat credentials the platform refused
            const isFatal = FATAL_ERROR_CODES.has(code) ||
                PROTOCOL_BUG_ERROR_CODES.has(code) ||
                code === TERMINAL_CONNECTION_ERROR_CODE

            // Queued system notices wait for the reconnect. The user's own sends are not
            // held, so they never sit silently behind a connection that may not come back.
            if (agent === SUPPORT_AGENT) {
                this._systemSendsHeld = true
            }

            // The messages below talk to the chat on screen. The other agent's connection
            // reconnects on its own, and only a permanent failure needs closing. That one
            // ends the agent's turn and tells its chat to start over, so switching back
            // doesn't find a loader that never stops.
            if (agent !== this.agentMode) {
                if (isFatal) {
                    await this._disconnectChat(agent)
                    this._endTurns(agent)
                    this.addPredefinedAiMessage(this._fatalErrorMessage(), { isError: true, code: 'fatal', agent })
                }
                return
            }

            // This path always posts a message of its own, so drop any notice still waiting
            // on the close timer rather than letting a second one land on top of it.
            this._clearDisconnectNotice()

            // stopping inFlight chat requests to ignore any in flight messages if any and also clear the loader
            this.stopInflightChat()
            this._clearInFlightUpdates()

            const rand = Math.floor(Math.random() * 3)
            let payload = {
                code: 'n/a',
                message: [
                    "Something went sideways but I'm not sure what. Let me reconnect and pretend that didn't happen...",
                    "Lost connection for mysterious reasons. Even I don't know what happened. Reconnecting...",
                    'Well, that was unexpected. Let me dust myself off and reconnect...'
                ][rand]
            }

            // The error code may be missing because an ErrorWithReasonCode was not thrown, so we must rely on the error message instead
            if (code === null) {
                const reasonContainsSlug = (slug) => {
                    if (typeof slug === 'string') {
                        return reason.toLowerCase().includes(slug)
                    } return false
                }

                switch (true) {
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.connack.slug):
                    payload = {
                        code: 'connack',
                        message: [
                            "Knocked on the broker's door but it's giving me the silent treatment. Reconnecting...",
                            'Waited for a handshake that never came — awkward. Trying again...',
                            'The broker left me on read. Let me try again...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.keepalive.slug):
                    payload = {
                        code: 'keepalive',
                        message: [
                            'Hm, looks like I lost my train of thought. Give me a sec to reconnect...',
                            'I zoned out for a moment there. Reconnecting...',
                            'The line went quiet — either I got ghosted or the wifi did. Reconnecting...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.disconnecting.slug):
                    payload = {
                        code: 'disconnecting',
                        message: [
                            'Caught me mid-goodbye — tried to say something while walking out the door. One moment...',
                            "I was already packing up when someone yelled 'one more thing!' Hang tight...",
                            'Oops, talked over my own exit. Let me come back properly...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.connection.slug):
                    payload = {
                        code: 'connection',
                        message: [
                            'My message got lost in transit — like a carrier pigeon in a storm. Reconnecting...',
                            'The connection pulled a disappearing act. Working on getting it back...',
                            'Well, that dropped faster than my phone signal in an elevator. Reconnecting...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.websocket.slug):
                    payload = {
                        code: 'websocket',
                        message: [
                            'The websocket gremlins struck again. Reconnecting...',
                            'Something tripped over the wires on my end. Give me a moment...',
                            'My connection threw a tantrum. Calming it down and reconnecting...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.cantConnect.slug):
                    payload = {
                        code: 'cantConnect',
                        message: [
                            "Knocked on the door but nobody's home. Trying again...",
                            "Can't seem to reach my brain right now — it might be napping. Retrying...",
                            "I'm getting the 'number you have dialed is unavailable' treatment. Retrying..."
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.unrecognizedPacket.slug):
                    payload = {
                        code: 'unrecognizedPacket',
                        message: [
                            "Got a message I can't read — it's like receiving a fax in 2026. Reconnecting...",
                            "Someone sent me a message in a language I don't speak. Reconnecting...",
                            'That response made zero sense to me. Let me start fresh...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.exceedingPacket.slug):
                    payload = {
                        code: 'exceedingPacket',
                        message: [
                            'That message was way too chonky to handle. Reconnecting...',
                            'Someone tried to shove a whole novel through the mail slot. Reconnecting...',
                            'Received a message so big it broke the mailbox. Let me reconnect...'
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.unregisteredTopic.slug):
                    payload = {
                        code: 'unregisteredTopic',
                        message: [
                            "Got a message for someone I don't know. Wrong address? Reconnecting...",
                            "That message had a return address I've never seen. Let me reconnect...",
                            "Someone's talking about something I never signed up for. Reconnecting..."
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.topicAliasRange.slug):
                    payload = {
                        code: 'topicAliasRange',
                        message: [
                            "Got an out-of-bounds memo — someone didn't read the fine print. Reconnecting...",
                            'That reference number is way off the charts. Reconnecting...',
                            "I was handed a ticket number that doesn't exist. Let me reconnect..."
                        ][rand]
                    }
                    break
                case reasonContainsSlug(ERRORS_WITHOUT_CODES.topicAliasMaximum.slug):
                    payload = {
                        code: 'topicAliasMaximum',
                        message: [
                            "The broker and I couldn't agree on the rules. Let me try negotiating again...",
                            'We had a bit of a contract dispute on connection terms. Reconnecting...',
                            'The handshake got awkward — bad terms. Let me try again...'
                        ][rand]
                    }
                    break
                default: // use default payload
                }

                return this.addPredefinedAiMessage(payload.message, { isError: true, code: payload.code })
            }

            if (isFatal) {
                console.error('Expert chat connection failed:', reason)
                await this._disconnectChat(agent)
                return this.addPredefinedAiMessage(this._fatalErrorMessage(), { isError: true, code: 'fatal' })
            }

            switch (code) {
            case 0x01: // Unacceptable protocol version
                payload = {
                    code: 'unacceptable_protocol',
                    message: [
                        "Looks like I'm speaking the wrong dialect. Let me sort that out...",
                        "The server and I aren't on the same page — literally different protocols. Working on it...",
                        'I showed up to a French restaurant and ordered in Klingon. Give me a moment...'
                    ][rand]
                }
                break
            case 0x02: // Identifier rejected
                payload = {
                    code: 'identifier_rejected',
                    message: [
                        "The bouncer didn't like my ID. Let me get a new one...",
                        "Showed up and they said 'who are you?' — rude. Trying again...",
                        'My name tag got rejected at the door. Reconnecting with better credentials...'
                    ][rand]
                }
                break
            case 0x03: // Server unavailable
                payload = {
                    code: 'server_unavailable',
                    message: [
                        'The server is taking a coffee break. I\'ll try again shortly...',
                        "Nobody's home on the other end. I'll keep knocking...",
                        "Server's out of office. Hopefully it didn't set an auto-reply. Retrying..."
                    ][rand]
                }
                break
            case 0x04: // Bad username or password
                payload = {
                    code: 'bad_credentials',
                    message: [
                        "Wrong password — and no, I can't just try 'password123'. Fixing it...",
                        "My credentials got rejected. I knew I should've written them down. Working on it...",
                        'Access denied — turns out I forgot my own password. Give me a sec...'
                    ][rand]
                }
                break
            case 0x05: // Not authorized
                payload = {
                    code: 'not_authorized',
                    message: [
                        "I don't have clearance for this. Let me talk to someone about my permissions...",
                        'Tried to walk into the VIP section without a wristband. Sorting it out...',
                        'The velvet rope stopped me. Checking my authorization...'
                    ][rand]
                }
                break
            case 0x85: // Client Identifier not valid → regenerate, then 'close' reconnects
                payload = {
                    code: 'invalid_client_id',
                    message: [
                        'My ID card expired mid-conversation. Getting a fresh one...',
                        "Apparently I don't exist anymore. Time for a new identity...",
                        "Identity crisis — the server doesn't recognize me. Reinventing myself..."
                    ][rand]
                }
                break
            case 0x87: // Not authorized → try refreshing the token once
                payload = {
                    code: 'not_authorized_token',
                    message: [
                        'My backstage pass expired. Refreshing it now...',
                        'My hall pass ran out. Grabbing a new one from the front desk...',
                        'Authorization expired — I aged out. Refreshing my token...'
                    ][rand]
                }
                break
            case 0x8D: // Keep Alive timeout → just reconnect
                payload = {
                    code: 'keepalive_timeout',
                    message: [
                        "The server thought I fell asleep. I'm still here! Reconnecting...",
                        'Got marked absent for not raising my hand fast enough. Reconnecting...',
                        "Missed my check-in — the server assumed the worst. I'm back..."
                    ][rand]
                }
                break
            case 0x8E: // Session taken over by another tab/device
                payload = {
                    code: 'session_taken_over',
                    message: [
                        'Another version of me just stole my seat. I\'ll stand down gracefully.',
                        "Looks like I've been replaced by myself in another tab. Can't compete with that.",
                        'My evil twin from another tab took over. I\'ll bow out here.'
                    ][rand]
                }
                break
            case 0x9C: // Use another server (temporary)
            case 0x9D: // Server moved (persistent)
                payload = {
                    code: 'server_moved',
                    message: [
                        "The server said 'not here, try next door.' Following directions...",
                        'Got redirected — the server moved without leaving a forwarding address. Tracking it down...',
                        "The server pulled a 'new phone, who dis.' Finding its new location..."
                    ][rand]
                }
                break
            default: // use default payload
            }

            if (THROTTLED_ERROR_CODES.has(code)) {
                // // todo add backoff procedure
                payload = {
                    code: 'throttled',
                    message: [
                        "I'm being told to slow down — apparently even AI can be too eager. Taking a breather...",
                        'Hit the rate limit. Guess I was talking too fast. Cooling off for a bit...',
                        "The server said 'whoa, easy there.' Backing off and trying again shortly..."
                    ][rand]
                }
            }

            if (TRANSIENT_ERROR_CODES.has(code)) {
                payload = {
                    code: 'transient',
                    message: [
                        'Just a hiccup — nothing a quick reconnect won\'t fix...',
                        'Blinked and lost the connection. Should be back in a moment...',
                        'Minor turbulence. Fasten your seatbelt, we\'ll be back on course shortly...'
                    ][rand]
                }
            }

            // 0x80 Unspecified, 0x83 Implementation specific, anything unknown:
            this.addPredefinedAiMessage(payload.message, { isError: true, code: payload.code })
        },
        async _relayInstanceEvent (instance, { seen, buildSystem, showCard = false, onPublished }) {
            const uxStore = useUxStore()
            // Only the support agent builds, so only it is told about the instances it made.
            if (!instance?.id || !(uxStore.isOnboarding || uxStore.building) || !this.isSupportAgent || !this.shouldUseMqtt) return
            if (seen.has(instance.id)) return
            seen.add(instance.id)

            const system = buildSystem(instance)
            if (showCard) this.addEventMessage(system)

            return this._enqueueSystemEvent(instance, system, onPublished)
        },
        // A notice lost to a dropped connection goes out once more after the reconnect.
        _enqueueSystemEvent (instance, system, onPublished, { retried = false } = {}) {
            return this._enqueueSend(async () => {
                const sent = await this._publishSystemEvent(instance, system, onPublished)
                if (!sent && !retried) {
                    this._enqueueSystemEvent(instance, system, onPublished, { retried: true })
                }
            }, { system: true, first: retried })
        },
        async _publishSystemEvent (instance, system, onPublished) {
            const transactionId = uuidv4()
            // Only the support agent takes system notices, whichever agent is on screen
            const agent = SUPPORT_AGENT
            const { inFlightRequests } = agentStoreFor(agent)
            try {
                // Like a user message, a notice supersedes open approval cards: the agent
                // cancels the abandoned calls and asks again if it still needs them.
                this.cancelPendingToolApprovals('cancelled')

                await this._connectChat(agent)

                // Register like a real request so receiveChatReply's in-flight guard lets the
                // reply through instead of silently dropping it.
                inFlightRequests.set(transactionId, { query: '', transactionId, system: true })
                this._clearInFlightUpdates()

                await this._chatPublisher(agent).request({ system }, transactionId)
                onPublished?.(instance)
                return true
            } catch (e) {
                // Never sent, so there is no turn to wait on or abort.
                inFlightRequests.delete(transactionId)
                this._onMqttError(e, agent)
                return false
            }
        },
        async relayInstanceReady (instance) {
            return this._relayInstanceEvent(instance, {
                seen: this._relayedInstanceIds,
                buildSystem: i => ({ kind: 'instance-ready', instance: { id: i.id, name: i.name ?? null }, state: 'running' }),
                showCard: true,
                onPublished: i => Product.capture(
                    useUxStore().building ? 'ff-building-workspace-ready' : 'ff-onboarding-workspace-ready',
                    {},
                    { team: useContextStore().team?.id, instance: i.id }
                )
            })
        },
        async relayInstanceStartFailed (instance) {
            return this._relayInstanceEvent(instance, {
                seen: this._relayedFailedInstanceIds,
                buildSystem: i => ({ kind: 'instance-start-failed', instance: { id: i.id, name: i.name ?? null }, state: i.state })
            })
        },
        stopInflightChat () {
            // Deny any open approval prompts first so the agent's paused tool call unblocks.
            this.cancelPendingToolApprovals()
            if (this.shouldUseMqtt) {
                const inFlightRequest = this._inFlightRequests.values().next().value
                const publisher = this._chatPublisher()

                if (inFlightRequest && publisher.isLinkUp()) {
                    // publishing an abort message to stop the agent
                    publisher.abort(inFlightRequest.transactionId).catch(e => {
                        // Nothing awaits this abort, and the connection dropping is the
                        // most common reason we get here in the first place.
                        console.warn('expert abort publish failed:', e)
                    })
                    this._awaitTurnStopped(inFlightRequest.transactionId)
                }
            }
            for (const transactionId of this._inFlightRequests.keys()) {
                this._closeTurnItems(transactionId)
            }
            this._inFlightRequests.clear()
            this._clearInFlightUpdates()
            this._agentStore.activeTaskList = null
            // Stopping ends only the turn in flight; whatever is queued goes out once the
            // agent confirms it has ended.
            this._drainSendQueue()
        },
        _awaitTurnStopped (transactionId) {
            // The fallback covers a notice that never comes, such as from an agent that doesn't send one.
            const agent = this.agentMode
            const timer = setTimeout(() => this._turnStopped(transactionId, agent), STOP_CONFIRM_TIMEOUT_MS)
            this._agentStore.stoppingTransactions.set(transactionId, timer)
        },
        _turnStopped (transactionId, agent = this.agentMode) {
            const stopping = agentStoreFor(agent).stoppingTransactions
            if (!stopping.has(transactionId)) return
            clearTimeout(stopping.get(transactionId))
            stopping.delete(transactionId)
            this._drainSendQueue()
        },
        _clearStoppingTurns () {
            const stopping = this._agentStore.stoppingTransactions
            stopping.forEach(timer => clearTimeout(timer))
            stopping.clear()
        }
    },
    persist: {
        pick: ['duplicatedTabNotice', 'shouldWakeUpAssistant', 'questionCadence', 'agentMode', 'questionAnswers', '_approvalBatch'],
        storage: sessionStorage
    }
})
