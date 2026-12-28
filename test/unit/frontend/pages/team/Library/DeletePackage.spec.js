import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

enableAutoUnmount(afterEach)

const settingsStore = reactive({ featuresCheck: {} })
const dialogStore = { setDisablePrimary: vi.fn() }
const mocks = vi.hoisted(() => ({
    teamAPI: { getDependencies: vi.fn() },
    dialog: { close: vi.fn() }
}))

vi.mock('@/stores/account-settings.js', () => ({ useAccountSettingsStore: () => settingsStore }))
vi.mock('@/stores/ux-dialog.js', () => ({ useUxDialogStore: () => dialogStore }))
vi.mock('../../../../../../frontend/src/api/team.js', () => ({ default: mocks.teamAPI }))
vi.mock('../../../../../../frontend/src/services/dialog.js', () => ({ default: mocks.dialog }))

// imported after mocks so vi.mock hoisting resolves correctly
import DeletePackage from '../../../../../../frontend/src/pages/team/Library/Registry/dialogs/DeletePackage.vue'

const name = '@flowfuse-team1/my-node'

const bom = [{
    id: 'app1',
    name: 'App One',
    children: [
        { id: 'i1', name: 'instance-one', type: 'instance', state: 'running', dependencies: [{ name, version: { current: '1.0.0' } }] },
        { id: 'd1', name: 'device-one', type: 'device', state: 'running', dependencies: [{ name, version: { current: '1.0.0' } }] }
    ]
}]

function mountDialog (props = {}) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/', component: {} }, { path: '/elsewhere', component: {} }]
    })
    const wrapper = mount(DeletePackage, {
        props: { name, teamId: 'team1', ...props },
        global: {
            plugins: [router],
            stubs: {
                'ff-loading-area': { props: ['loading'], template: '<div><div v-if="loading" data-el="loading" /><slot /></div>' },
                'ff-text-input': {
                    props: ['modelValue', 'disabled'],
                    emits: ['update:modelValue'],
                    template: '<input data-form="delete-package-name" :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)">'
                },
                VersionsList: { props: ['version', 'instances'], template: '<div data-el="versions-list" :data-version="version">{{ instances.length }}</div>' },
                NoticeBanner: { props: ['text'], template: '<div data-el="notice">{{ text }}</div>' }
            }
        }
    })
    return { wrapper, router }
}

describe('DeletePackage dialog', () => {
    beforeEach(() => {
        settingsStore.featuresCheck = { isBOMFeatureEnabled: true }
        mocks.teamAPI.getDependencies.mockReset()
        mocks.teamAPI.getDependencies.mockResolvedValue(bom)
        mocks.dialog.close.mockReset()
        dialogStore.setDisablePrimary.mockReset()
    })

    test('keeps Delete disabled until the full package name is typed', async () => {
        const { wrapper } = mountDialog()
        await flushPromises()
        expect(dialogStore.setDisablePrimary).toHaveBeenLastCalledWith(true)

        await wrapper.get('[data-form="delete-package-name"]').setValue('my-node')
        expect(dialogStore.setDisablePrimary).toHaveBeenLastCalledWith(true)

        await wrapper.get('[data-form="delete-package-name"]').setValue(name)
        expect(dialogStore.setDisablePrimary).toHaveBeenLastCalledWith(false)
    })

    test('disables Delete and the name input while the delete is running', async () => {
        const { wrapper } = mountDialog()
        await wrapper.get('[data-form="delete-package-name"]').setValue(name)

        await wrapper.setProps({ deleting: true })

        expect(dialogStore.setDisablePrimary).toHaveBeenLastCalledWith(true)
        expect(wrapper.get('[data-form="delete-package-name"]').element.disabled).toBe(true)
    })

    test('lists where the package is installed, grouped by version', async () => {
        const { wrapper } = mountDialog()
        await wrapper.vm.$nextTick()
        expect(wrapper.find('[data-el="loading"]').exists()).toBe(true)
        await flushPromises()

        expect(mocks.teamAPI.getDependencies).toHaveBeenCalledWith('team1')
        expect(wrapper.find('[data-el="loading"]').exists()).toBe(false)
        expect(wrapper.get('[data-el="notice"]').text()).toContain('installed on 2 Instances')
        expect(wrapper.get('[data-el="notice"]').text()).toContain('will fail to start the next time they restart')
        const versions = wrapper.findAll('[data-el="versions-list"]')
        expect(versions).toHaveLength(1)
        expect(versions[0].attributes('data-version')).toBe('1.0.0')
        expect(versions[0].text()).toBe('2')
    })

    test('says so when the package is not installed anywhere', async () => {
        mocks.teamAPI.getDependencies.mockResolvedValue([])
        const { wrapper } = mountDialog()
        await flushPromises()

        expect(wrapper.find('[data-el="package-not-installed"]').exists()).toBe(true)
        expect(wrapper.find('[data-el="notice"]').exists()).toBe(false)
    })

    test('shows the general warning without the Bill of Materials feature', async () => {
        settingsStore.featuresCheck = { isBOMFeatureEnabled: false }
        const { wrapper } = mountDialog()
        await flushPromises()

        expect(mocks.teamAPI.getDependencies).not.toHaveBeenCalled()
        expect(wrapper.get('[data-el="notice"]').text()).toContain('will fail to start the next time they restart')
    })

    test('shows the general warning when the Bill of Materials cannot be loaded', async () => {
        mocks.teamAPI.getDependencies.mockRejectedValue(new Error('nope'))
        const { wrapper } = mountDialog()
        await flushPromises()

        expect(wrapper.get('[data-el="notice"]').text()).toContain('will fail to start the next time they restart')
        expect(wrapper.find('[data-el="versions-list"]').exists()).toBe(false)
    })

    test('shows the error the page hands it', async () => {
        const { wrapper } = mountDialog()
        await wrapper.setProps({ error: 'Something went wrong' })
        expect(wrapper.get('[data-el="delete-package-error"]').text()).toBe('Something went wrong')
    })

    test('closes when one of the instance links is followed', async () => {
        const { router } = mountDialog()
        await router.isReady()
        await flushPromises()

        await router.push('/elsewhere')
        await flushPromises()

        expect(mocks.dialog.close).toHaveBeenCalled()
    })
})
