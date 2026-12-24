<template>
    <!--
        The page area: the page header and the main content under it.
        Pages do not render a loader themselves. They say they are loading, either with the
        `loading` prop here (<ff-page :loading="loading" loading-message="Loading Brokers">) or, when
        the page needs more say (a forced minimum, a state decided far from the template), by
        calling setPageLoader() on the ux-loading store. Both end up in the store, because the app
        loader reads it too: it waits for the page the app opens on (see needsAppLoader in App.vue).
        The showing, hiding and timing is done by the loading area (components/loader/LoadingArea.vue).
    -->
    <ff-loading-area
        class="ff-page-area"
        data-el="page"
        kind="page"
        :loading="pageLoader"
        :message="pageLoaderMessage"
        :minimum-poses="pageLoaderMinimumPoses"
        @waiting="setPageWaiting"
    >
        <slot name="header" />
        <main :class="mainClasses">
            <!-- the area under the page header. It opens again on every route change, so a tab
                 that loads when you switch to it is shown here, in the same place for every
                 tab, and tabs only need to say that they are loading -->
            <ff-loading-area kind="tab" follow-route data-el="page-tab-area">
                <slot name="default" />
            </ff-loading-area>
        </main>
    </ff-loading-area>
</template>

<script>
import { mapActions, mapState } from 'pinia'

import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'PageLayout',
    props: {
        noPadding: {
            type: Boolean,
            default: false
        },
        // the page is loading or busy. Left out (undefined) by pages that call setPageLoader() themselves
        loading: {
            type: Boolean,
            default: undefined
        },
        loadingMessage: {
            type: String,
            default: null
        }
    },
    computed: {
        ...mapState(useUxLoadingStore, ['pageLoader', 'pageLoaderMessage', 'pageLoaderMinimumPoses']),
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
        loading: {
            immediate: true,
            handler (loading) {
                if (loading !== undefined) this.setPageLoader(loading, this.loadingMessage)
            }
        },
        // a busy page can move on to its next step (creating, then redirecting) without a break
        loadingMessage (message) {
            if (this.loading) this.setPageLoader(true, message)
        }
    },
    beforeUnmount () {
        // the flag is shared by every page, so a page leaving mid-load must not leave it on
        if (this.loading !== undefined) this.setPageLoader(false)
    },
    methods: {
        ...mapActions(useUxLoadingStore, ['setPageLoader', 'setPageWaiting'])
    }
}
</script>

<style lang="scss">
// the same background as the page's main content, so nothing changes colour when the loader
// gives way to the page
.ff-page-area {
    background-color: var(--ff-color-bg-surface);
}
</style>
