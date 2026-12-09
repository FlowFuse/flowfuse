<template>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div class="list-disc " v-html="renderedMarkdown" />
</template>
<script>

import { sanitize } from '../../../composables/strings/String.js'

const marked = require('marked')

export default {
    name: 'MarkdownCell',
    props: {
        markdown: {
            type: String,
            default: ''
        }
    },
    computed: {
        renderedMarkdown () {
            return sanitize(marked.parse(this.markdown))
        }
    }
}
</script>
