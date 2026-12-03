<template>
    <a v-if="exists" href="#" @click.prevent.stop="$emit('preview')">{{ name }}</a>
    <i v-else>{{ name }}</i>
</template>

<script>
export default {
    name: 'TimelineSnapshotLink',
    props: {
        name: {
            type: String,
            required: true
        },
        // a snapshot that has since been deleted can no longer be previewed
        exists: {
            type: Boolean,
            default: true
        }
    },
    emits: ['preview']
}
</script>
