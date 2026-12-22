import { defineStore } from 'pinia'

import { LOADER_MINIMUM_POSES } from '@/components/loader/gate.js'

/*
 * Loading state for the two outer UI areas.
 *   app:  the whole window (sign in, first load, switching team), shown by App.vue
 *   page: the page header and main content, shown by layouts/Page.vue
 * The store only says "this area is loading". When a loader actually shows, and for how long,
 * is decided by the component that draws it (see components/loader/gate.js).
 */
export const useUxLoadingStore = defineStore('ux-loading', {
    state: () => ({
        appLoader: true,
        appLoaderMessage: null,
        // the app loader is on screen. App.vue owns this; the page layout reads it so it does not
        // put a second loader under the first
        appLoaderVisible: false,
        offline: null,
        pageLoader: false,
        // the page area is still waiting on something: pageLoader, or a tab that is loading while
        // the page opens (see components/loader/LoadingArea.vue). The page layout owns this and
        // the app loader reads it
        pageWaiting: false,
        pageLoaderMessage: null,
        // the fewest poses the page loader draws, for pages that want more than the default
        pageLoaderMinimumPoses: LOADER_MINIMUM_POSES
    }),
    actions: {
        setAppLoader (value, message = null) {
            this.appLoader = value
            // only set on the way in: the label has to stay while the loader finishes its pose
            if (value) {
                this.appLoaderMessage = message
            }
        },
        clearAppLoader () {
            this.setAppLoader(false)
        },
        setAppLoaderVisible (value) {
            this.appLoaderVisible = value
        },
        setOffline (value) {
            this.offline = value
        },
        setPageWaiting (value) {
            this.pageWaiting = value
        },
        setPageLoader (value, message = null, minimumPoses = LOADER_MINIMUM_POSES) {
            this.pageLoader = value
            if (value) {
                this.pageLoaderMessage = message
                this.pageLoaderMinimumPoses = minimumPoses
            }
        }
    }
})
