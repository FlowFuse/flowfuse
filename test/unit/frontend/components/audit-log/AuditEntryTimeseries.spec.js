import { mount } from '@vue/test-utils'
import { describe, expect, test } from 'vitest'

import AuditEntryIcon from '../../../../../frontend/src/components/audit-log/AuditEntryIcon.vue'
import AuditEntryVerbose from '../../../../../frontend/src/components/audit-log/AuditEntryVerbose.vue'

const database = { name: 'Factory data' }

function verbose (event, body = {}) {
    return mount(AuditEntryVerbose, { props: { entry: { event, body: { database, ...body } } } }).text()
}

describe('Time-series audit log entries', () => {
    test.each([
        ['team.timeseries.created', 'Time-Series Database Created', "Database 'Factory data' created"],
        ['team.timeseries.updated', 'Time-Series Database Updated', "Database 'Factory data' updated"],
        ['team.timeseries.credentials-rotated', 'Time-Series Database Credentials Rotated', "Credentials rotated for database 'Factory data'"],
        ['team.timeseries.deleted', 'Time-Series Database Deleted', "Database 'Factory data' and all its data deleted"]
    ])('describes %s', (event, label, text) => {
        const shown = verbose(event)
        expect(shown).toContain(label)
        expect(shown).toContain(text)
    })

    test('describes a rename', () => {
        expect(verbose('team.timeseries.updated', { updates: [{ key: 'name', old: 'Factory data', new: 'Line 2' }] }))
            .toContain("Database renamed from 'Factory data' to 'Line 2'")
    })

    test.each([
        ['team_suspended', 'the team was suspended'],
        ['trial_ended', "the team's trial ended"],
        ['feature_disabled', 'the team type no longer included time-series databases']
    ])('explains a %s suspension and resume', (reason, because) => {
        const suspended = verbose('team.timeseries.suspended', { info: { reason } })
        expect(suspended).toContain('Time-Series Database Suspended')
        expect(suspended).toContain(`Database 'Factory data' suspended because ${because}`)
        const resumed = verbose('team.timeseries.resumed', { info: { reason } })
        expect(resumed).toContain('Time-Series Database Resumed')
        expect(resumed).toContain(`Database 'Factory data' resumed after it was suspended because ${because}`)
    })

    test('shows only the label when the event failed', () => {
        const shown = verbose('team.timeseries.created', { error: { code: 'already_exists', error: 'The team already has a time-series database' } })
        expect(shown).toContain('Time-Series Database Created')
        expect(shown).not.toContain("Database 'Factory data' created")
    })

    test.each([
        'team.timeseries.created', 'team.timeseries.updated', 'team.timeseries.credentials-rotated',
        'team.timeseries.deleted', 'team.timeseries.suspended', 'team.timeseries.resumed'
    ])('gives %s the time-series icon', (event) => {
        const icon = mount(AuditEntryIcon, { props: { event } })
        expect(icon.vm.icon).toBe('timeseries')
    })
})
