import { mount } from '@vue/test-utils'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../../../frontend/src/composables/Permissions.js', () => ({
    default: () => ({ hasPermission: () => true })
}))

const TimelineEvent = (await import('../../../../../frontend/src/components/version-history/timeline/TimelineEvent.vue')).default

// A name that looks like template syntax and must be displayed as is
const TEMPLATE_LIKE_NAME = '{{ 1 + 1 }}'

const stubs = {
    'timeline-graph': true,
    'ff-kebab-menu': true,
    'ff-kebab-item': true,
    'router-link': { template: '<a><slot /></a>' }
}

function mountEvent (event, data) {
    return mount(TimelineEvent, {
        props: {
            event: { event, data, createdAt: new Date().toISOString(), user: { name: 'user' } },
            timeline: [],
            instance: {}
        },
        global: { stubs }
    })
}

function titleOf (wrapper) {
    return wrapper.find('[data-el="timeline-event-title"]')
}

describe('TimelineEvent', () => {
    describe('renders names as text, even when they look like template syntax', () => {
        const snapshot = { name: TEMPLATE_LIKE_NAME }
        const cases = {
            'project.snapshot.imported': { snapshot },
            'project.snapshot.imported (pipeline)': { snapshot, sourceProject: { id: 'p1', name: TEMPLATE_LIKE_NAME } },
            'project.snapshot.rolled-back': { snapshot },
            'project.snapshot.created': { snapshot, info: { snapshotExists: true } },
            'device.snapshot.created': { snapshot, info: { snapshotExists: false } },
            'device.pipeline.deployed': { snapshot, pipeline: { name: TEMPLATE_LIKE_NAME }, info: { snapshotExists: true } },
            'device.project.deployed': { snapshot, project: { id: 'p1', name: TEMPLATE_LIKE_NAME }, info: { snapshotExists: false } },
            'device.snapshot.deployed': { snapshot, info: { snapshotExists: true } },
            'device.snapshot.target-set': { snapshot, info: { snapshotExists: false } }
        }

        for (const [name, data] of Object.entries(cases)) {
            test(name, () => {
                const wrapper = mountEvent(name.split(' ')[0], data)
                const title = titleOf(wrapper)
                expect(title.text()).toContain(TEMPLATE_LIKE_NAME)
                expect(title.text()).not.toContain('2')
            })
        }
    })

    test('an unknown event name is rendered as text', () => {
        const wrapper = mountEvent(TEMPLATE_LIKE_NAME, {})
        expect(titleOf(wrapper).text()).toBe(TEMPLATE_LIKE_NAME)
    })

    test('links to the snapshot while it exists and previews it on click', async () => {
        const snapshot = { name: 'my snapshot' }
        const wrapper = mountEvent('project.snapshot.created', { snapshot, info: { snapshotExists: true } })
        await titleOf(wrapper).find('a').trigger('click')
        expect(wrapper.emitted('preview-snapshot')[0]).toEqual([snapshot])
    })

    test('does not link to a deleted snapshot', () => {
        const wrapper = mountEvent('project.snapshot.created', { snapshot: { name: 'gone' }, info: { snapshotExists: false } })
        expect(titleOf(wrapper).find('a').exists()).toBe(false)
        expect(titleOf(wrapper).find('i').text()).toBe('gone')
    })

    test('only the part before " - Deploy" is shown for imported snapshots', () => {
        const wrapper = mountEvent('project.snapshot.imported', { snapshot: { name: 'release - Deploy 1' } })
        expect(titleOf(wrapper).text()).toBe('Imported release snapshot')
    })

    test('an imported event without a snapshot name does not break the timeline', () => {
        const wrapper = mountEvent('project.snapshot.imported', { snapshot: {} })
        expect(titleOf(wrapper).text()).toContain('Imported')
        expect(titleOf(wrapper).find('a').exists()).toBe(false)
    })
})
