import { createTestingPinia } from '@pinia/testing'
import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

import TeamTimeSeries from '../../../../../frontend/src/pages/team/TimeSeries/index.vue'
import { useAccountSettingsStore } from '../../../../../frontend/src/stores/account-settings.js'

function mountPage (featuresCheck) {
    const pinia = createTestingPinia({ createSpy: vi.fn })
    useAccountSettingsStore(pinia).featuresCheck = featuresCheck
    return mount(TeamTimeSeries, {
        global: {
            plugins: [pinia],
            stubs: {
                'ff-page': { template: '<div data-el="timeseries-page"><slot name="header" /><slot /></div>' },
                'ff-page-header': true,
                FeatureUnavailable: { template: '<div data-el="platform-unavailable" />' },
                FeatureUnavailableToTeam: { template: '<div data-el="team-unavailable" />' }
            }
        }
    })
}

const enabled = { isTimeseriesFeatureEnabled: true, isTimeseriesFeatureEnabledForPlatform: true, isTimeseriesFeatureEnabledForTeam: true }

describe('Team Time-Series page', () => {
    test('shows the page without a banner when the feature is on', () => {
        const wrapper = mountPage(enabled)
        expect(wrapper.find('[data-el="timeseries-page"]').exists()).toBe(true)
        expect(wrapper.text()).not.toContain('Time-Series is not available!')
    })

    test('shows the not available state without a banner when the feature flag is off', () => {
        const wrapper = mountPage({ ...enabled, isTimeseriesFeatureEnabled: false })
        expect(wrapper.find('[data-el="timeseries-page"]').exists()).toBe(true)
        expect(wrapper.text()).toContain('Time-Series is not available!')
        expect(wrapper.find('[data-el="platform-unavailable"]').exists()).toBe(false)
        expect(wrapper.find('[data-el="team-unavailable"]').exists()).toBe(false)
    })

    test('shows the platform banner when the platform does not have the feature', () => {
        const wrapper = mountPage({ ...enabled, isTimeseriesFeatureEnabledForPlatform: false })
        expect(wrapper.find('[data-el="platform-unavailable"]').exists()).toBe(true)
        expect(wrapper.text()).toContain('Time-Series is not available!')
    })

    test('shows the team banner when the team type does not have the feature', () => {
        const wrapper = mountPage({ ...enabled, isTimeseriesFeatureEnabledForTeam: false })
        expect(wrapper.find('[data-el="team-unavailable"]').exists()).toBe(true)
        expect(wrapper.find('[data-el="platform-unavailable"]').exists()).toBe(false)
    })
})
