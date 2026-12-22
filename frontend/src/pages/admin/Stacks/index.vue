<template>
    <!-- the loader is for the first load: "Load more" adds rows to tables that stay on screen -->
    <ff-page :loading="(loadingActive && !activeStacks.length) || (loadingInactive && !inactiveStacks.length)" loading-message="Loading Stacks">
        <template #header>
            <ff-page-header title="Stacks" />
        </template>
        <div class="space-y-6">
            <FormHeading>Active Stacks</FormHeading>
            <ff-data-table
                data-el="active-stacks"
                :columns="activeColumns"
                :rows="activeStacks"
                :show-search="true"
                search-placeholder="Search by Stack Name..."
                no-data-message="No Active Stacks Found"
            >
                <template #actions>
                    <ff-button @click="showCreateStackDialog">
                        <template #icon-right>
                            <PlusSmallIcon />
                        </template>
                        Create stack
                    </ff-button>
                </template>
                <template #context-menu="{row}">
                    <ff-kebab-item label="Create New Version" @click="stackAction('createNewVersion', row.id)" />
                    <ff-kebab-item label="Edit Properties" @click="stackAction('editProperties', row.id)" />
                    <ff-kebab-item label="Delete Stack" kind="danger" @click="stackAction('delete', row.id)" />
                </template>
            </ff-data-table>
            <div v-if="nextActiveCursor">
                <a v-if="!loadingActive" class="forge-button-inline" data-action="load-more-active" @click.stop="loadActiveItems">Load more...</a>
                <div v-else class="text-gray-500">Loading...</div>
            </div>
            <FormHeading>Inactive Stacks</FormHeading>
            <ff-data-table
                data-el="inactive-stacks"
                :columns="inactiveColumns"
                :rows="inactiveStacks"
                :show-search="true"
                search-placeholder="Search by Stack Name..."
                no-data-message="No Inactive Stacks Found"
            >
                <template #context-menu="{row}">
                    <ff-kebab-item label="Create New Version" @click="stackAction('createNewVersion', row.id)" />
                    <ff-kebab-item label="Edit Properties" @click="stackAction('editProperties', row.id)" />
                    <ff-kebab-item label="Delete Stack" kind="danger" @click="stackAction('delete', row.id)" />
                </template>
            </ff-data-table>
            <div v-if="nextInactiveCursor">
                <a v-if="!loadingInactive" class="forge-button-inline" data-action="load-more-inactive" @click.stop="loadInactiveItems">Load more...</a>
                <div v-else class="text-gray-500">Loading...</div>
            </div>
        </div>
        <AdminStackEditDialog ref="adminStackEditDialog" @stack-created="stackCreated" @stack-updated="stackUpdated" />
    </ff-page>
</template>

<script>
import { ComputerDesktopIcon, PlusSmallIcon } from '@heroicons/vue/24/outline'
import { markRaw } from 'vue'

import instanceTypesApi from '../../../api/instanceTypes.js'
import stacksApi from '../../../api/stacks.js'

import FormHeading from '../../../components/FormHeading.vue'
import Alerts from '../../../services/alerts.js'
import Dialog from '../../../services/dialog.js'

import StackPropertiesCell from './components/StackPropertiesCell.vue'
import AdminStackEditDialog from './dialogs/AdminStackEditDialog.vue'

const StackName = {
    template: `<div class="flex items-center">
        <ComputerDesktopIcon class="w-6 mr-2 text-gray-500" />
        <div class="flex grow flex-col space-y-1">
            <span class="text-lg">{{label || name}}</span>
            <span class="text-xs text-gray-500">name: {{ name }}</span>
            <span class="text-xs text-gray-500">id: {{id}}</span>
            <span v-if="projectTypeName" class="text-xs text-gray-500">type: {{projectTypeName}}</span>
        </div>
    </div>`,
    props: ['id', 'name', 'label', 'description', 'projectTypeName'],
    components: { ComputerDesktopIcon }
}

function comparator (A, B) {
    if (A.projectType === B.projectType) {
        return A.createdAt.localeCompare(B.createdAt)
    } else {
        if (!A.projectType) {
            return -1
        }
        if (!B.projectType) {
            return 1
        }
        return this.instanceTypes[A.projectType].order - this.instanceTypes[B.projectType].order
    }
}

export default {
    name: 'AdminStacks',
    components: {
        FormHeading,
        AdminStackEditDialog,
        PlusSmallIcon
    },
    data () {
        return {
            allStacks: new Map(),
            instanceTypes: [],
            // both lists are loading from the start: they are fetched after the instance types,
            // and the page must not show its empty tables in the meantime
            loadingActive: true,
            loadingInactive: true,
            nextActiveCursor: null,
            nextInactiveCursor: null,
            activeColumns: [
                { label: 'Stack', key: 'name', component: { is: markRaw(StackName) } },
                { label: 'Properties', component: { is: markRaw(StackPropertiesCell) } },
                { label: 'Instance Count', key: 'instanceCount', class: ['w-32', 'text-center'] }
            ],
            inactiveColumns: [
                { label: 'Stack', component: { is: markRaw(StackName) } },
                { label: 'Properties', component: { is: markRaw(StackPropertiesCell) } },
                { label: 'Replaced By', key: 'replacedBy', class: ['w-56'] },
                { label: 'Instance Count', key: 'instanceCount', class: ['w-32', 'text-center'] }
            ]
        }
    },
    computed: {
        stacksArray () {
            return Array.from(this.allStacks.values())
        },
        activeStacks () {
            return this.stacksArray.filter((stack) => stack.active).sort(comparator.bind(this))
        },
        inactiveStacks () {
            return this.stacksArray.filter((stack) => !stack.active).sort(comparator.bind(this))
        }
    },
    async created () {
        try {
            const result = await instanceTypesApi.getInstanceTypes(null, 100, 'all')
            result.types.forEach(pt => {
                this.instanceTypes[pt.id] = pt
            })
        } catch (err) {
            // the stacks are still worth listing without the names of their instance types
            console.warn(err)
        }
        this.loadInactiveItems()
        this.loadActiveItems()
    },
    methods: {
        stackAction (action, stackId) {
            const stack = this.allStacks.get(stackId)
            if (stack) {
                switch (action) {
                case 'editProperties':
                    this.$refs.adminStackEditDialog.showEdit(stack)
                    break
                case 'delete': {
                    const text = stack.instanceCount > 0 ? 'You cannot delete a stack that is still being used by instances.' : 'Are you sure you want to delete this stack?'
                    Dialog.show({
                        header: 'Delete Stack',
                        kind: 'danger',
                        text,
                        confirmLabel: 'Delete',
                        disablePrimary: stack.instanceCount > 0
                    }, async () => {
                        // on confirm - delete the stack
                        stacksApi.deleteStack(stack.id)
                            .then(() => {
                                this.allStacks.delete(stack.id)
                            })
                            .catch((err) => {
                                if (err.response && err.response.data && err.response.data.error) {
                                    Alerts.emit(err.response.data.error, 'warning')
                                } else {
                                    Alerts.emit(err.message, 'warning')
                                }
                            })
                    })
                    break
                }
                case 'createNewVersion':
                    this.$refs.adminStackEditDialog.showCreateVersion(stack)
                }
            }
        },
        showCreateStackDialog () {
            this.$refs.adminStackEditDialog.showCreate()
        },
        async stackCreated (stack, replaced) {
            // stack.onedit = (data) => { this.showEditStackDialog(stack) }
            // stack.ondelete = (data) => { this.showConfirmStackDeleteDialog(stack) }
            this.allStacks.set(stack.id, stack)

            if (stack.projectType) {
                stack.projectTypeName = this.instanceTypes[stack.projectType]?.name
            }
            if (replaced) {
                this.stackUpdated(replaced)
            }
        },
        async stackUpdated (stack) {
            this.allStacks.set(stack.id, stack)

            if (stack.projectType) {
                stack.projectTypeName = this.instanceTypes[stack.projectType]?.name
            }
        },
        loadActiveItems: async function () {
            this.loadingActive = true
            try {
                const result = await stacksApi.getStacks(this.nextActiveCursor, 30, 'active')
                this.nextActiveCursor = result.meta.next_cursor
                result.stacks.forEach(stack => {
                    if (stack.projectType) {
                        stack.projectTypeName = this.instanceTypes[stack.projectType]?.name
                    }
                    this.allStacks.set(stack.id, stack)
                })
            } finally {
                // also when the request fails: the page loader waits on this flag
                this.loadingActive = false
            }
        },
        loadInactiveItems: async function () {
            this.loadingInactive = true
            try {
                const result = await stacksApi.getStacks(this.nextInactiveCursor, 30, 'inactive')
                this.nextInactiveCursor = result.meta.next_cursor
                result.stacks.forEach(stack => {
                    if (stack.projectType) {
                        stack.projectTypeName = this.instanceTypes[stack.projectType]?.name
                    }
                    this.allStacks.set(stack.id, stack)
                })
            } finally {
                this.loadingInactive = false
            }
        }
    }
}
</script>
