<template>
    <template v-if="name">
        <a v-if="exists" href="#" @click.prevent.stop="$emit('preview')">{{ name }}</a>
        <i v-else>{{ name }}</i>
    </template>
</template>

<script>
export default {
    name: 'TimelineSnapshotLink',
    props: {
        // an imported event can have no snapshot name, so nothing is rendered for it
        name: {
            type: String,
            default: ''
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
