// For a component with a `loading` flag (data or prop) that it switches on every time it fetches.
// The loader is for the first load only: once the content has been on screen it stays there while
// it is fetched again (after an action, a filter, a refresh button), and whatever asked for the
// reload shows the progress. Use `firstLoad` where the template decides between loader and content.
export default {
    data () {
        return {
            hasLoaded: false
        }
    },
    computed: {
        firstLoad () {
            return this.loading && !this.hasLoaded
        },
        // fetching again with the content already on screen
        reloading () {
            return this.loading && this.hasLoaded
        }
    },
    watch: {
        loading (loading) {
            if (!loading) this.hasLoaded = true
        }
    }
}
