<template>
    <!--
        The page area: the page header and the main content under it.
        Pages do not render a loader themselves. They call setPageLoader() on the ux-loading store
        and this layout shows the loader for them, so every page loads the same way.
        The loader and the page live inside this one wrapper and cross-fade.
        The page is hidden (v-show), not removed, while the loader is up: many pages leave the
        loading to a child component (a table, a browser), and removing the page would unmount
        that child mid-fetch and start it again once the loader left.
    -->
    <div class="ff-page-area flex flex-col flex-1 w-full min-h-0" data-el="page">
        <transition name="ff-area-swap">
            <ff-loader v-if="loaderVisible" :message="pageLoaderMessage" context="Platform" />
        </transition>
        <!-- the page fades in but leaves at once: a child can report that it is loading only after the
             first render, and a fading page would show that first, not yet loaded, frame.
             Left to itself the transition keeps a leaving element on screen for two frames while it
             looks for a css transition to wait for; hideAtOnce ends the leave on the spot -->
        <transition name="ff-area-reveal" @leave="hideAtOnce">
            <div v-show="!loaderVisible" class="flex flex-col flex-1 w-full min-h-0" data-el="page-content">
                <slot name="header" />
                <main :class="mainClasses">
                    <slot name="default" />
                </main>
            </div>
        </transition>
    </div>
</template>

<script>
import { mapState } from 'pinia'

import { createLoaderGate } from '@/components/loader/gate.js'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'PageLayout',
    props: {
        noPadding: {
            type: Boolean,
            default: false
        }
    },
    data () {
        return {
            // the loader is on screen: it outlasts `pageLoader` so it can finish its pose (see gate.js)
            loaderVisible: false
        }
    },
    computed: {
        ...mapState(useUxLoadingStore, ['appLoaderVisible', 'pageLoader', 'pageLoaderMessage']),
        // while the app loader covers the window the page does not need a loader of its own
        needsLoader () {
            return this.pageLoader && !this.appLoaderVisible
        },
        mainClasses () {
            const classes = ['flex-1', 'overflow-auto', 'h-full', 'w-full', 'flex', 'flex-col']
            if (!this.noPadding && !this.hasRouteDeclaredNoPadding) {
                classes.push('px-7', 'py-7')
            }
            return classes
        },
        hasRouteDeclaredNoPadding () {
            return this.$route.meta?.noPagePadding ?? false
        }
    },
    watch: {
        needsLoader: {
            immediate: true,
            handler (needsLoader) {
                this.loaderGate = this.loaderGate || createLoaderGate(visible => { this.loaderVisible = visible })
                this.loaderGate(needsLoader)
            }
        }
    },
    beforeUnmount () {
        this.loaderGate.reset()
    },
    methods: {
        // taking the done callback tells the transition not to wait for anything
        hideAtOnce (el, done) {
            done()
        }
    }
}
</script>

<style lang="scss">
// the same background as the page's main content, so nothing changes colour when the loader
// gives way to the page
.ff-page-area {
    position: relative;
    background-color: var(--ff-color-bg-surface);

    // laid over the area, so the loader and the page can cross-fade without pushing each other around
    > .ff-loader {
        position: absolute;
        inset: 0;
    }
}
</style>
