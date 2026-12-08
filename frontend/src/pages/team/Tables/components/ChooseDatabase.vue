<template>
    <DatabaseChooser :options="options" :loading="loading" />
</template>

<script>
import { mapActions, mapState } from 'pinia'
import { defineComponent } from 'vue'

import DatabaseChooser from '@/components/DatabaseChooser.vue'
import { useContextStore } from '@/stores/context.js'
import { useProductTablesStore } from '@/stores/product-tables.js'

export default defineComponent({
    name: 'NewDatabase',
    components: {
        DatabaseChooser
    },
    data () {
        return {
            loading: false
        }
    },
    computed: {
        ...mapState(useContextStore, ['team']),
        options () {
            return [
                {
                    ribbon: 'Recommended',
                    title: 'Managed PostgreSQL',
                    content: [
                        'Production-ready PostgreSQL included in your plan'
                    ],
                    handler: this.onPgTableCreate
                }
            ]
        }
    },
    methods: {
        ...mapActions(useProductTablesStore, ['createDatabase']),
        onPgTableCreate () {
            this.loading = true
            return this.createDatabase({ teamId: this.team.id })
                .then(() => {
                    this.$router.push({
                        name: 'team-tables',
                        params: { team_slug: this.team.slug }
                    })
                })
                .catch(e => e)
                .finally(() => {
                    this.loading = false
                })
        }
    }
})
</script>
