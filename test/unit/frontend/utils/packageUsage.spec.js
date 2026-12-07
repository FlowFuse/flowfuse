import { describe, expect, test } from 'vitest'

import packageUsage from '../../../../frontend/src/utils/packageUsage.ts'

const name = '@flowfuse-team1/my-node'

function child (id, type, dependencies) {
    return { id, name: `${type}-${id}`, type, state: 'running', dependencies }
}

describe('packageUsage', () => {
    test('finds every Hosted and Remote Instance with the package, grouped by version, newest first', () => {
        const bom = [
            {
                id: 'app1',
                name: 'App One',
                children: [
                    child('i1', 'instance', [{ name, version: { wanted: '^1.0.0', current: '1.2.0' } }]),
                    child('d1', 'device', [{ name, version: { wanted: '1.10.0', current: null } }]),
                    child('i2', 'instance', [{ name: 'node-red-dashboard', version: { wanted: '3.0.0', current: '3.0.0' } }])
                ]
            },
            {
                id: 'app2',
                name: 'App Two',
                children: [
                    child('d2', 'device', [{ name, version: { wanted: '1.2.0', current: '1.2.0' } }])
                ]
            }
        ]

        const usage = packageUsage(bom, name)

        expect(usage.map(([version]) => version)).toEqual(['1.10.0', '1.2.0'])
        expect(usage[0][1].map(i => i.id)).toEqual(['d1'])
        expect(usage[1][1].map(i => i.id)).toEqual(['i1', 'd2'])
        expect(usage[1][1][1].app).toEqual({ id: 'app2', name: 'App Two' })
    })

    test('does not match a package with the same name in another scope', () => {
        const bom = [{ id: 'app1', name: 'App One', children: [child('i1', 'instance', [{ name: 'my-node', version: { current: '1.0.0' } }])] }]
        expect(packageUsage(bom, name)).toEqual([])
    })

    test('uses N/A when no version is known', () => {
        const bom = [{ id: 'app1', name: 'App One', children: [child('i1', 'instance', [{ name, version: {} }])] }]
        expect(packageUsage(bom, name)[0][0]).toBe('N/A')
    })
})
