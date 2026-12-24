<template>
    <!--
        An area of the screen that can be loading: the loader is laid over it and the content is
        hidden underneath until the loader leaves. Used by the page layout (layouts/Page.vue) for
        whole pages and directly by content that loads inside a page, such as a tab.

        The content is hidden (v-show), not removed, while the loader is up: the thing that is
        loading is often a child in the content, and removing it would stop it mid-fetch and
        start it again once the loader left.

        Areas nest (a page, the content under its tabs, a panel in that content) and only one of
        them shows a loader at a time:
          - while an area is opening, anything loading inside it counts as the area itself
            loading. Opening a page with tabs is one page loader, whatever the first tab fetches,
            and the header does not show ahead of it.
          - once the area has opened, what loads inside it uses its own loader.
          - an area that follows the route (follow-route) opens again every time the route
            changes. The page layout puts one around the content under the tabs, so changing tab
            is one loader in the same place for every tab, with the header staying put. A
            settings page puts one around its form pane, so its side menu stays put too.
          - a busy action can name the area it belongs to (hand-to="page" or "tab"): copying an
            instance concerns the whole page, wherever the button that started it sits.

        A reload of something that is already on screen does not bring the loader back: the
        content stays, dimmed and out of reach, with a small loader over it until the
        new data is in (`reloading`, usually from mixins/FirstLoad.js). A control that asked for
        the reload can show it too (see the refresh button in TopicHierarchy).
    -->
    <div class="ff-loading-area flex flex-col flex-1 w-full min-h-0" :class="{ 'ff-loading-area--loading': loaderVisible }">
        <!-- the loader is laid over the area, which changes size the moment the content comes back.
             holdInPlace keeps the fading loader where it was, so it does not jump on its way out -->
        <transition name="ff-area-swap" @before-leave="holdInPlace">
            <ff-loader v-if="loaderVisible" :size="kind === 'page' ? 'page' : 'regular'" :message="shownMessage" :context="context" />
        </transition>
        <!-- the content fades in but leaves at once: a child can report that it is loading only after
             the first render, and fading content would show that first, not yet loaded, frame.
             Left to itself the transition keeps a leaving element on screen for two frames while it
             looks for a css transition to wait for; hideAtOnce ends the leave on the spot -->
        <transition name="ff-area-reveal" @leave="hideAtOnce">
            <div
                v-show="!loaderVisible"
                class="ff-loading-area__content flex flex-col flex-1 w-full min-h-0"
                :class="{ 'ff-loading-area__content--reloading': reloading }"
                :aria-busy="reloading"
                data-el="loading-area-content"
            >
                <slot />
            </div>
        </transition>
        <transition name="ff-area-swap">
            <div v-if="reloading && !loaderVisible" class="ff-loading-area__reloading" data-el="loading-area-reloading">
                <ff-loader size="inline" :context="context" />
            </div>
        </transition>
    </div>
</template>

<script>
import { computed } from 'vue'

import Loader from './Loader.vue'
import { LOADER_MINIMUM_POSES, createLoaderGate } from './gate.js'

import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'LoadingArea',
    components: { 'ff-loader': Loader },
    // an area inside another one (a tab inside a page) asks the outer one whether it is already
    // showing a loader, so the user never sees two at once, and whether it is still opening, in
    // which case the outer one does the loading for it (see report)
    inject: {
        injectedArea: { from: 'ffLoadingArea', default: null }
    },
    provide () {
        return {
            ffLoadingArea: {
                covered: computed(() => this.covered),
                opening: computed(() => this.opening),
                report: this.report,
                holdRoute: this.holdRoute
            }
        }
    },
    props: {
        loading: {
            type: Boolean,
            default: false
        },
        message: {
            type: String,
            default: null
        },
        // the fewest poses the loader draws before it may leave
        minimumPoses: {
            type: Number,
            default: LOADER_MINIMUM_POSES
        },
        context: {
            type: String,
            default: 'Platform'
        },
        // the content is on screen and being fetched again (see the notes at the top)
        reloading: {
            type: Boolean,
            default: false
        },
        // what the area is, for inner areas that address it with hand-to. Set by the page layout
        kind: {
            type: String,
            default: null
        },
        // show this area's loading in the nearest outer area of that kind ('page' or 'tab'),
        // also after that one has opened. With no such area around, the outermost one shows it
        handTo: {
            type: String,
            default: null
        },
        // open again whenever the route changes (see the notes at the top)
        followRoute: {
            type: Boolean,
            default: false
        }
    },
    // tells the owner whether the area is waiting on anything, its own loading or an inner area
    // it has taken on. The page layout passes this to the store for the app loader
    emits: ['waiting'],
    data () {
        return {
            // the area has not shown its content yet. It ends the first time the area is at rest
            // with nothing loading (see settle)
            opening: true,
            // the inner areas that are loading right now, by id: the label each asked for and
            // whether it addressed this area by name (hand-to)
            inner: {},
            // inner areas that follow the route themselves, by id (see holdRoute)
            routeHolders: {},
            // the loader is on screen: it outlasts `loading` so it can finish its pose (see gate.js)
            loaderVisible: false,
            // the label on the loader. A busy state often clears its message the moment it ends,
            // while the loader is still finishing its pose, so the last one given is kept
            shownMessage: null
        }
    },
    computed: {
        // the outermost area has the app loader above it, which covers the whole window
        // A dialog is an area of its own. It is declared inside a page but sits on top of it, so it
        // never hands its loading to the page or the tab, and is not covered by them either.
        outerArea () {
            return this.kind === 'dialog' ? null : this.injectedArea
        },
        outerCovered () {
            return this.outerArea ? this.outerArea.covered.value : useUxLoadingStore().appLoaderVisible
        },
        // this area or one around it has a loader up
        covered () {
            return this.loaderVisible || this.outerCovered
        },
        // the inner loading this area shows as its own: all of it while the area is opening,
        // afterwards only what was handed to it by name
        adopted () {
            return Object.values(this.inner).filter(entry => this.opening || entry.named)
        },
        waiting () {
            return this.loading || this.adopted.length > 0
        },
        // what the loader says: the area's own label, or the one of the inner area it loads for
        label () {
            return this.loading ? this.message : this.adopted[0]?.message
        },
        // an outer area shows the loader for this one: it was named, or it is still opening
        handedOver () {
            return !!this.outerArea && (!!this.handTo || this.outerArea.opening.value)
        },
        needsLoader () {
            return this.waiting && !this.outerCovered && !this.handedOver
        }
    },
    watch: {
        // a busy area can move on to its next step without a break
        message (message) {
            if (message && this.loading) this.shownMessage = message
        },
        needsLoader: {
            immediate: true,
            handler (needsLoader) {
                this.loaderGate = this.loaderGate || createLoaderGate(visible => {
                    this.loaderVisible = visible
                    if (!visible) this.settle()
                })
                // the label is taken when the loader comes up and kept until it has left
                if (needsLoader && !this.loaderVisible) {
                    this.shownMessage = this.label
                }
                this.loaderGate(needsLoader, this.minimumPoses)
            }
        },
        waiting: {
            immediate: true,
            handler (waiting) {
                this.$emit('waiting', waiting)
                // hand the loading up while the outer area is opening
                if (this.outerArea) this.outerArea.report(this.$.uid, waiting, this.label, this.handTo)
            }
        },
        '$route.path' () {
            if (!this.followRoute) return
            // when an inner area that follows the route was here before the change and is still
            // here after it, the change happened inside it and is its to show: the side menu of a
            // settings page changes the form pane, not the whole tab
            const before = Object.keys(this.routeHolders)
            this.$nextTick(() => {
                if (!before.some(id => id in this.routeHolders)) {
                    this.opening = true
                    this.$nextTick(this.settle)
                }
            })
        },
        // an outer loader came up over this one: drop ours at once. The two would otherwise count
        // their poses separately and ours could still be drawing when the outer one leaves
        outerCovered (covered) {
            if (covered) {
                this.loaderGate.reset()
                this.loaderVisible = false
            } else {
                this.settle()
            }
        }
    },
    mounted () {
        // an area with nothing to load is open as soon as its content has had the chance to say
        // otherwise: a tab that fetches when it is mounted has reported by the next tick
        this.$nextTick(this.settle)
        if (this.followRoute && this.outerArea) this.outerArea.holdRoute(this.$.uid, true)
    },
    beforeUnmount () {
        this.loaderGate.reset()
        if (this.outerArea) {
            this.outerArea.report(this.$.uid, false, null, this.handTo)
            if (this.followRoute) this.outerArea.holdRoute(this.$.uid, false)
        }
    },
    methods: {
        // called by an inner area when it starts or stops loading
        report (id, loading, message = null, handTo = null) {
            // addressed to another kind of area: pass it on outwards, or keep it when this is
            // the outermost area there is
            if (handTo && handTo !== this.kind && this.outerArea) {
                this.outerArea.report(id, loading, message, handTo)
                return
            }
            if (loading) {
                this.inner[id] = { message, named: !!handTo }
            } else {
                delete this.inner[id]
            }
        },
        // called by an inner area that follows the route, when it arrives and when it leaves.
        // Areas that do not follow the route pass it on to the one around them that does
        holdRoute (id, holding) {
            if (!this.followRoute && this.outerArea) {
                this.outerArea.holdRoute(id, holding)
                return
            }
            if (holding) {
                this.routeHolders[id] = true
            } else {
                delete this.routeHolders[id]
            }
        },
        // the area has opened once it is on screen with no loader over it and nothing left to wait
        // for. From then on inner areas show their own loaders
        settle () {
            if (!this.loaderVisible && !this.outerCovered && !this.waiting) {
                this.opening = false
            }
        },
        holdInPlace (el) {
            el.style.height = `${el.offsetHeight}px`
            el.style.bottom = 'auto'
        },
        // taking the done callback tells the transition not to wait for anything
        hideAtOnce (el, done) {
            done()
        }
    }
}
</script>

<style lang="scss">
.ff-loading-area {
    position: relative;

    // laid over the area, so the loader and the content can cross-fade without pushing each other around
    > .ff-loader {
        position: absolute;
        inset: 0;
    }

    // with its content hidden an area that is not stretched by its parent would collapse to nothing
    // and squash the loader, so it keeps room for the mark and its label
    &--loading {
        min-height: 16rem;
    }

    &__content {
        transition: opacity 0.18s ease;

        // still readable, but clearly not current and not to be clicked while it is replaced
        &--reloading {
            opacity: 0.5;
            pointer-events: none;
        }
    }

    // centred over the dimmed content, which stays where it is underneath. A long list keeps it
    // near the top, where it can be seen without scrolling.
    &__reloading {
        position: absolute;
        top: min(50%, 12rem);
        left: 0;
        right: 0;
        display: flex;
        justify-content: center;
        transform: translateY(-50%);
        pointer-events: none;
    }
}
</style>
