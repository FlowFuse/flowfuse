import { mount } from '@vue/test-utils'
import { describe, expect, test } from 'vitest'

import SchemaPublished from '../../../../../../../frontend/src/pages/team/Schemas/Schema/Published.vue'

const PUBLISHED = { version: '1.2.0', status: 'published', schema: { type: 'object' }, notes: '', publishedAt: '2026-11-01T00:00:00Z', publishedBy: null }

function mountPublished ({ draft = null, latestPublished = null, readOnly = false } = {}) {
    return mount(SchemaPublished, {
        props: { draft, latestPublished, readOnly },
        global: {
            stubs: {
                'ff-button': { props: ['to'], template: '<button :data-to="to && to.name"><slot /></button>' },
                VersionView: { props: ['version'], template: '<div data-el="version-view">{{ version.version }}</div>' },
                EmptyState: { template: '<div data-el="empty"><slot name="header" /><slot name="actions" /></div>' }
            }
        }
    })
}

describe('Schema published tab', () => {
    test('shows the latest published version', () => {
        const tab = mountPublished({ latestPublished: PUBLISHED, draft: { status: 'draft' } })
        expect(tab.find('[data-el="schema-published"]').text()).toBe('1.2.0')
        expect(tab.find('[data-el="published-empty"]').exists()).toBe(false)
    })

    test('offers to create a draft when nothing is published and there is no draft', async () => {
        const tab = mountPublished()
        expect(tab.find('[data-el="published-empty"]').text()).toContain('Nothing published yet')
        await tab.find('[data-action="create-draft"]').trigger('click')
        expect(tab.emitted('create-draft')).toHaveLength(1)
    })

    test('links to the draft when nothing is published but a draft exists', () => {
        const tab = mountPublished({ draft: { status: 'draft' } })
        expect(tab.find('[data-action="open-draft"]').attributes('data-to')).toBe('team-schema-draft')
        expect(tab.find('[data-action="create-draft"]').exists()).toBe(false)
    })

    test('offers no actions to someone who can\'t edit and has no draft to open', () => {
        const tab = mountPublished({ readOnly: true })
        expect(tab.find('button').exists()).toBe(false)
    })
})
