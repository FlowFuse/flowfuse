<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Dashboards">
                <template #context>
                    A list of Node-RED instances with Dashboards belonging to this Team.
                </template>
            </ff-page-header>
        </template>
        <DashboardList scope="team" @loading="loadingStore.setPageLoader($event, 'Loading Dashboards')" />
    </ff-page>
</template>

<script setup>
import { onBeforeUnmount } from 'vue'

import DashboardList from '@/components/dashboard/DashboardList.vue'
import { useUxLoadingStore } from '@/stores/ux-loading.js'

defineOptions({ name: 'TeamDashboards' })

// The list owns its fetch; this page only passes its first load on to the page loader (layouts/Page.vue),
// which hides the page (without unmounting it) until the list has answered.
const loadingStore = useUxLoadingStore()

// the flag is shared by every page, so a page leaving mid-load must not leave it on
onBeforeUnmount(() => loadingStore.setPageLoader(false))
</script>
