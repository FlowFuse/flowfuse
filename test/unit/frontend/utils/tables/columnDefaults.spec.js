import { describe, expect, test } from 'vitest'

import { formatColumnDefault } from '../../../../../frontend/src/utils/tables/columnDefaults.ts'

describe('formatColumnDefault', () => {
    test('shows a serial column as auto-increment', () => {
        expect(formatColumnDefault("nextval('devices_id_seq'::regclass)")).toBe('auto-increment')
        expect(formatColumnDefault("nextval('operations.shifts_id_seq'::regclass)")).toBe('auto-increment')
    })

    test('leaves out the cast Postgres adds to a literal', () => {
        expect(formatColumnDefault("'UK'::text")).toBe("'UK'")
        expect(formatColumnDefault("'it''s'::character varying")).toBe("'it''s'")
        expect(formatColumnDefault("'{}'::text[]")).toBe("'{}'")
        expect(formatColumnDefault('0::numeric')).toBe('0')
        expect(formatColumnDefault('-1.5::double precision')).toBe('-1.5')
    })

    test('leaves other expressions as they are', () => {
        expect(formatColumnDefault('now()')).toBe('now()')
        expect(formatColumnDefault('true')).toBe('true')
        expect(formatColumnDefault("('a'::text || 'b'::text)")).toBe("('a'::text || 'b'::text)")
    })

    test('shows none when there is no default', () => {
        expect(formatColumnDefault(null)).toBe('none')
        expect(formatColumnDefault(undefined)).toBe('none')
    })
})
