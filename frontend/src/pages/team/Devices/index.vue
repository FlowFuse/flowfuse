<template>
    <ff-page>
        <template #header>
            <ff-page-header title="Remote Instances">
                <template #context>
                    FlowFuse provides infrastructure to manage your Node-RED Instances running remotely on your own hardware. These instances are managed using the <a class="ff-link" href="https://flowfuse.com/docs/device-agent/" target="_blank">FlowFuse Device Agent</a>.
                </template>
                <template #pictogram>
                    <img src="../../../images/pictograms/devices_red.png">
                </template>
                <template #helptext>
                    <p>FlowFuse can be used to manage instances of Node-RED running on remote hardware.</p>
                    <p>Each Remote Instance is managed through the <a href="https://flowfuse.com/docs/device-agent/" target="_blank">FlowFuse Device Agent</a>, which connects back to the platform to receive updates, and permits development of your flows, directly from FlowFuse.</p>
                    <p>Devices are registered to a Team, and assigned to an Application.</p>
                    <p>Flows can then be deployed remotely to the devices via Pipelines, or developed directly using "Developer Mode".</p>
                </template>
            </ff-page-header>
        </template>
        <!-- the browser is the whole page here, so its first load is the page load (layouts/Page.vue) -->
        <DevicesBrowser @loading="setPageLoader($event, 'Loading Remote Instances')" />
    </ff-page>
</template>

<script>
import { mapActions } from 'pinia'

import DevicesBrowser from '../../../components/DevicesBrowser.vue'

import { useUxLoadingStore } from '@/stores/ux-loading.js'

export default {
    name: 'TeamDevices',
    components: {
        DevicesBrowser
    },
    beforeUnmount () {
        // the flag is shared by every page, so a page leaving mid-load must not leave it on
        this.setPageLoader(false)
    },
    methods: {
        ...mapActions(useUxLoadingStore, ['setPageLoader'])
    }
}
</script>
