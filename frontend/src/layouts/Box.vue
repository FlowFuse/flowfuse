<template>
    <!--
        The box every sign in page sits in (login, password reset, sign up and so on).

        With one column (no splash content) the logo belongs to the layout and must not move while
        the content under it changes, for example between the steps of the login form. The card is
        therefore placed from its top and only ever grows or shrinks downward, see
        `.ff-layout--box--single` in stylesheets/layouts.scss for how that position is worked out.

        A page hands its loading state to the layout (`loading`, `loading-message`) and the layout
        swaps the content for the loader under the logo, so every page gets the same fade and the
        same sliding card without repeating it.
    -->
    <div class="ff-layout--box" :class="{ 'ff-layout--box--single': !hasSplash }">
        <div class="ff-layout--box--wrapper" :class="{'md:grid-cols-2 max-w-6xl': hasSplash, 'max-w-2xl': !hasSplash}">
            <div v-if="hasSplash" class="ff-layout--box--left flex">
                <div class="ff-layout--box--content">
                    <div class="ff-logo">
                        <img class="ff-logo--light" src="/ff-logo--wordmark--light.png">
                        <img class="ff-logo--dark" src="/ff-logo--wordmark--dark.png">
                    </div>
                    <slot name="splash-content" />
                </div>
            </div>
            <div class="ff-layout--box--right">
                <div ref="card" class="ff-layout--box--content">
                    <div v-if="!hasSplash" class="ff-logo">
                        <img class="ff-logo--light" src="/ff-logo--wordmark--light.png">
                        <img class="ff-logo--dark" src="/ff-logo--wordmark--dark.png">
                    </div>
                    <!-- out-in: the content fades out, then the loader fades in (and back again).
                         The hooks slide the card to its new height in between, see slideHeight -->
                    <transition
                        name="ff-area-swap"
                        mode="out-in"
                        @before-leave="holdHeight"
                        @enter="slideHeight"
                        @after-enter="releaseHeight"
                    >
                        <!-- the page size: on these pages the box is the page -->
                        <ff-loader v-if="loading" key="loader" size="page" :message="loadingMessage" />
                        <div v-else key="body" class="ff-layout--box--body">
                            <slot />
                        </div>
                    </transition>
                </div>
            </div>
        </div>
        <PlatformAlerts />
    </div>
</template>

<script>
import PlatformAlerts from '../components/PlatformAlerts.vue'

export default {
    name: 'ff-layout-box',
    components: { PlatformAlerts },
    props: {
        // swaps everything under the logo for the loader
        loading: {
            default: false,
            type: Boolean
        },
        loadingMessage: {
            default: null,
            type: String
        }
    },
    // shown: the content is back after a loader, the moment a page can focus a field in it
    emits: ['shown'],
    computed: {
        hasSplash () {
            return !!this.$slots['splash-content']
        }
    },
    methods: {
        // A card sized by its content jumps to the new height the instant the content is swapped.
        // So the height is pinned while the old content leaves, and then moved to what the new
        // content needs with a css transition (`height` on the card, in layouts.scss).
        holdHeight () {
            const card = this.$refs.card
            card.style.height = `${card.offsetHeight}px`
            // the new content is laid out at full height while the card is still on its way there
            card.style.overflow = 'hidden'
        },
        slideHeight () {
            const card = this.$refs.card
            const from = card.offsetHeight
            // let go for a moment to read the height the new content wants
            card.style.height = ''
            const to = card.offsetHeight
            card.style.height = `${from}px`
            // read the height back, so the browser takes `from` as the starting point
            // eslint-disable-next-line no-unused-expressions
            card.offsetHeight
            card.style.height = `${to}px`
        },
        releaseHeight (el) {
            const card = this.$refs.card
            // back to following its content, so an error message or a resize can still grow it
            card.style.height = ''
            card.style.overflow = ''
            if (!this.loading) {
                this.$emit('shown')
            }
        }
    }
}
</script>
