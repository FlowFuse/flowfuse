import { describe, expect, test } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import routes from '../../../../../../frontend/src/pages/team/Schemas/routes.js'

describe('Schema routes', () => {
    test('opens the Comparison tab from a Compare link kept from when it was under Versions', async () => {
        const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/team/:team_slug', children: routes }] })
        await router.push('/team/acme/schemas/abc/versions/compare?from=1.0.0&to=draft')
        expect(router.currentRoute.value.name).toBe('team-schema-compare')
        expect(router.currentRoute.value.params).toMatchObject({ team_slug: 'acme', schemaId: 'abc' })
        expect(router.currentRoute.value.query).toEqual({ from: '1.0.0', to: 'draft' })
    })
})
