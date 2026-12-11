import { createTestingPinia } from '@pinia/testing'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { Roles } from '../../../../../../forge/lib/roles.js'
import Overview from '../../../../../../frontend/src/pages/team/TimeSeries/Overview.vue'
import { useContextStore } from '../../../../../../frontend/src/stores/context.js'
import { useDataFarmTimeseriesStore } from '../../../../../../frontend/src/stores/data-farm-timeseries.ts'

const alerts = vi.hoisted(() => ({ emit: vi.fn() }))
vi.mock('@/services/alerts.js', () => ({ default: alerts }))

function mountOverview (database, { role = Roles.Owner } = {}) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useContextStore(pinia).teamMembership = { role }
    const store = useDataFarmTimeseriesStore(pinia)
    store.database = { id: 'db-1', name: 'Factory data', stateDetail: null, ...database }
    const page = mount(Overview, {
        global: {
            plugins: [pinia],
            stubs: {
                'ff-loading': { props: ['message'], template: '<div data-el="loading">{{ message }}</div>' },
                'ff-button': { props: ['disabled'], emits: ['click'], template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>' }
            }
        }
    })
    return { page, store }
}

describe('Time-Series Overview', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows the database name', () => {
        expect(mountOverview({ state: 'ready' }).page.find('[data-el="timeseries-overview"]').text()).toContain('Factory data')
    })

    test.each([
        [{ state: 'provisioning' }, 'Setting up your database...'],
        [{ state: 'provisioning', stateDetail: 'Resuming' }, 'Resuming your database...'],
        [{ state: 'provisioning', stateDetail: 'Recreating after restart' }, 'Restarting your database...'],
        [{ state: 'provisioning', stateDetail: 'Rotating credentials' }, 'Rotating credentials...'],
        [{ state: 'deleting' }, 'Deleting your database...']
    ])('shows progress for a %o database', (database, message) => {
        expect(mountOverview(database).page.find('[data-el="loading"]').text()).toBe(message)
    })

    test('shows no progress once ready', () => {
        expect(mountOverview({ state: 'ready' }).page.find('[data-el="loading"]').exists()).toBe(false)
    })

    test.each([
        ['stopped', 'The database server is not running'],
        ['error', 'The database server is not running'],
        ['starting', 'The database server is starting']
    ])('warns when a ready database server is %s', (status, message) => {
        const banner = mountOverview({ state: 'ready', status }).page.find('[data-el="timeseries-server-down"]')
        expect(banner.text()).toContain(message)
        expect(banner.classes()).toContain('ff-page-banner')
    })

    test.each(['running', 'unknown', undefined])('shows no server warning when the server is %s', (status) => {
        expect(mountOverview({ state: 'ready', status }).page.find('[data-el="timeseries-server-down"]').exists()).toBe(false)
    })

    describe('when suspended', () => {
        test.each([
            ['team_suspended', 'This team is suspended, so the database is stopped. It will start again when the team is reactivated.'],
            ['trial_ended', 'Your trial has ended, so the database is stopped.']
        ])('explains a %s suspension', (stateDetail, message) => {
            const { page } = mountOverview({ state: 'suspended', stateDetail })
            const suspended = page.find('[data-el="timeseries-suspended"]')
            expect(suspended.text()).toContain(message)
            expect(suspended.classes()).toContain('ff-page-banner')
        })

        test('offers an owner Resume after a trial ends', () => {
            const { page } = mountOverview({ state: 'suspended', stateDetail: 'trial_ended' })
            expect(page.find('[data-action="resume-database"]').exists()).toBe(true)
        })

        test('offers an owner Resume without the member hint after a trial ends', () => {
            const { page } = mountOverview({ state: 'suspended', stateDetail: 'trial_ended' })
            expect(page.find('[data-el="timeseries-suspended"]').text()).not.toContain('A team owner can resume it.')
        })

        test('tells a member an owner can resume it after a trial ends, with no Resume', () => {
            const { page } = mountOverview({ state: 'suspended', stateDetail: 'trial_ended' }, { role: Roles.Member })
            expect(page.find('[data-action="resume-database"]').exists()).toBe(false)
            expect(page.find('[data-el="timeseries-suspended"]').text()).toContain('Your trial has ended, so the database is stopped. A team owner can resume it.')
        })

        test('offers no Resume for other suspensions', () => {
            const { page } = mountOverview({ state: 'suspended', stateDetail: 'team_suspended' })
            expect(page.find('[data-action="resume-database"]').exists()).toBe(false)
        })

        test('resumes once and disables Resume while it is sent', async () => {
            const { page, store } = mountOverview({ state: 'suspended', stateDetail: 'trial_ended' })
            store.resumeDatabase.mockReturnValue(new Promise(() => {}))
            await page.find('[data-action="resume-database"]').trigger('click')
            await page.find('[data-action="resume-database"]').trigger('click')
            expect(store.resumeDatabase).toHaveBeenCalledOnce()
            expect(page.find('[data-action="resume-database"]').attributes('disabled')).toBeDefined()
        })

        test('warns when resuming fails and lets the owner try again', async () => {
            const { page, store } = mountOverview({ state: 'suspended', stateDetail: 'trial_ended' })
            store.resumeDatabase.mockRejectedValue({ response: { data: { error: 'The team is suspended' } } })
            await page.find('[data-action="resume-database"]').trigger('click')
            await flushPromises()
            expect(alerts.emit).toHaveBeenCalledWith('The team is suspended', 'warning')
            expect(page.find('[data-action="resume-database"]').attributes('disabled')).toBeUndefined()
        })
    })

    test('shows the reason when in error, without telling anyone to delete it', () => {
        const { page } = mountOverview({ state: 'error', stateDetail: 'QuestDB did not become ready within 120s' })
        const error = page.find('[data-el="timeseries-error"]')
        expect(error.text()).toBe('The database has an error: QuestDB did not become ready within 120s')
        expect(error.classes()).toContain('ff-page-banner')
    })
})
