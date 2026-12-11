import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { Roles } from '../../../../../../forge/lib/roles.js'
import Connection from '../../../../../../frontend/src/pages/team/TimeSeries/Connection.vue'
import { useContextStore } from '../../../../../../frontend/src/stores/context.js'
import { useDataFarmTimeseriesStore } from '../../../../../../frontend/src/stores/data-farm-timeseries.ts'

const mocks = vi.hoisted(() => ({ alerts: { emit: vi.fn() }, dialog: { showAsync: vi.fn() } }))
vi.mock('@/services/alerts.js', () => ({ default: mocks.alerts }))
vi.mock('@/services/dialog.js', () => ({ default: mocks.dialog }))

const QWP = { protocol: 'wss', host: 'abc.ts.example.com', port: 443, authType: 'basic', username: 't_abc', password: 'secret', tlsVerify: true }

function mountConnection ({ role = Roles.Owner, state = 'ready', connection = { qwp: QWP }, failed = false } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useContextStore(pinia).teamMembership = { role }
    const store = useDataFarmTimeseriesStore(pinia)
    store.database = { id: 'db-1', name: 'Factory data', state, stateDetail: null, connection }
    store.connectionLoadFailed = failed
    const page = mount(Connection, {
        global: {
            plugins: [pinia],
            stubs: {
                'ff-loading': { props: ['message'], template: '<div data-el="loading">{{ message }}</div>' },
                'ff-button': { props: ['disabled'], emits: ['click'], template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>' },
                TextCopier: { props: ['text'], template: '<span class="copier">{{ text }}</span>' },
                PasswordField: { props: ['password'], template: '<span data-el="password" :data-password="password" />' }
            }
        }
    })
    return { page, store }
}

describe('Time-Series Connection', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('tells a member only owners can see the details', () => {
        const { page } = mountConnection({ role: Roles.Member, connection: null })
        expect(page.find('[data-el="timeseries-connection-hidden"]').text()).toBe('Only team owners can see the connection details.')
        expect(page.text()).not.toContain('abc.ts.example.com')
        expect(page.find('[data-action="rotate-credentials"]').exists()).toBe(false)
    })

    test('tells an owner the details come once the database is ready', () => {
        const { page } = mountConnection({ state: 'provisioning', connection: null })
        expect(page.find('[data-el="timeseries-connection-unavailable"]').text()).toBe('The connection details are available once the database is ready.')
    })

    test('shows progress while the details load', () => {
        const { page } = mountConnection({ connection: null })
        expect(page.find('[data-el="loading"]').text()).toBe('Loading connection details...')
    })

    test('offers Try again when the details fail to load', async () => {
        const { page, store } = mountConnection({ connection: null, failed: true })
        expect(page.find('[data-el="timeseries-connection-failed"]').text()).toContain('The connection details could not be loaded.')
        await page.find('[data-action="retry-load-connection"]').trigger('click')
        expect(store.loadConnection).toHaveBeenCalledOnce()
    })

    test('shows the connection details and the password field', () => {
        const { page } = mountConnection()
        const details = page.find('[data-el="timeseries-connection-details"]')
        const copied = details.findAll('.copier').map(c => c.text())
        expect(copied).toEqual(['wss', 'abc.ts.example.com', '443', 'true', 't_abc'])
        expect(details.find('[data-el="password"]').attributes('data-password')).toBe('secret')
    })

    test('leaves out TLS verification when the connection has none', () => {
        const { page } = mountConnection({ connection: { qwp: { ...QWP, protocol: 'ws', port: 80, tlsVerify: undefined } } })
        expect(page.findAll('.copier').map(c => c.text())).toEqual(['ws', 'abc.ts.example.com', '80', 't_abc'])
    })

    describe('rotating credentials', () => {
        test('asks first, then rotates', async () => {
            const { page, store } = mountConnection()
            mocks.dialog.showAsync.mockResolvedValue('confirm')
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            await flushPromises()
            expect(mocks.dialog.showAsync).toHaveBeenCalledWith({
                header: 'Rotate credentials',
                text: 'The server restarts briefly with a new password. Your instances and devices reconnect on their own; any other clients need the new password.',
                confirmLabel: 'Rotate',
                kind: 'danger'
            })
            expect(store.rotateCredentials).toHaveBeenCalledOnce()
        })

        test('does nothing when cancelled', async () => {
            const { page, store } = mountConnection()
            mocks.dialog.showAsync.mockResolvedValue('cancel')
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            await flushPromises()
            expect(store.rotateCredentials).not.toHaveBeenCalled()
        })

        test('disables Rotate while the rotation is being sent', async () => {
            const { page, store } = mountConnection()
            mocks.dialog.showAsync.mockResolvedValue('confirm')
            store.rotateCredentials.mockReturnValue(new Promise(() => {}))
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            await flushPromises()
            expect(page.find('[data-action="rotate-credentials"]').attributes('disabled')).toBeDefined()
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            expect(mocks.dialog.showAsync).toHaveBeenCalledOnce()
        })

        test('enables Rotate again after a failed rotation', async () => {
            const { page, store } = mountConnection()
            mocks.dialog.showAsync.mockResolvedValue('confirm')
            store.rotateCredentials.mockRejectedValue({ response: { data: { error: 'The database is not ready' } } })
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            await flushPromises()
            expect(page.find('[data-action="rotate-credentials"]').attributes('disabled')).toBeUndefined()
        })

        test('warns when rotating fails', async () => {
            const { page, store } = mountConnection()
            mocks.dialog.showAsync.mockResolvedValue('confirm')
            store.rotateCredentials.mockRejectedValue({ response: { data: { error: 'The database is not ready' } } })
            await page.find('[data-action="rotate-credentials"]').trigger('click')
            await flushPromises()
            expect(mocks.alerts.emit).toHaveBeenCalledWith('The database is not ready', 'warning')
        })
    })
})
