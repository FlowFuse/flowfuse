import { describe, expect, test } from 'vitest'

import { validatePayload } from '../../../../../../../../forge/ee/lib/schemas/document.js'
import { typeLabel } from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/components/schemaTypes.ts'
import { exampleFromSchema, sampleForPattern, validationRows } from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/components/validation.ts'

const SCHEMA = {
    type: 'object',
    required: ['value', 'unit'],
    properties: {
        value: { type: 'number', minimum: -50, maximum: 200 },
        unit: { type: 'string', enum: ['Cel', 'degF'] },
        fault_code: { type: ['string', 'null'] },
        sensor: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^TS-\\d{4}$' }, line: { type: 'integer', minimum: 1 } } },
        tags: { type: 'array', items: { type: 'string' }, uniqueItems: true },
        calibration: { oneOf: [{ type: 'object', required: ['offset'], properties: { offset: { type: 'number' } } }, { type: 'null' }] }
    }
}

const rowsFor = (schema, payload) => validationRows(schema, payload, validatePayload(schema, payload).errors)
const summary = (rows) => rows.map(row => [row.path, row.result, row.message])

describe('validation rows', () => {
    test('passes every field the message has, and says which optional ones it leaves out', () => {
        expect(summary(rowsFor(SCHEMA, { value: 21.4, unit: 'Cel', sensor: { id: 'TS-0042' } }))).toEqual([
            ['/value', 'pass', 'Passes'],
            ['/unit', 'pass', 'Passes'],
            ['/fault_code', 'optional', 'Not present (optional)'],
            ['/sensor', 'pass', 'Passes'],
            ['/sensor/id', 'pass', 'Passes'],
            ['/sensor/line', 'optional', 'Not present (optional)'],
            ['/tags', 'optional', 'Not present (optional)'],
            ['/calibration', 'optional', 'Not present (optional)']
        ])
    })

    test('puts each error on its field, a missing required one included', () => {
        const rows = rowsFor(SCHEMA, { value: 250, sensor: { id: 'T-42', line: 0 }, tags: ['a', 'a'] })
        const failed = rows.filter(row => row.result === 'fail').map(row => [row.path, row.message])
        expect(failed).toEqual([
            ['/value', 'must be <= 200'],
            ['/unit', 'must have required property \'unit\''],
            ['/sensor/id', 'must match pattern "^TS-\\d{4}$"'],
            ['/sensor/line', 'must be >= 1'],
            ['/tags', 'must NOT have duplicate items (items ## 1 and 0 are identical)']
        ])
        expect(rows.find(row => row.path === '/unit')).toMatchObject({ present: false, value: 'missing' })
    })

    test('says what is allowed when the message has something else', () => {
        const rows = rowsFor(SCHEMA, { value: 'hot', unit: 'kelvin', fault_code: 42 })
        const messages = Object.fromEntries(rows.filter(row => row.result === 'fail').map(row => [row.path, row.message]))
        expect(messages).toEqual({
            '/value': 'must be number',
            '/unit': 'must be one of "Cel" or "degF"',
            '/fault_code': 'must be string or null'
        })
    })

    test('shows a oneOf failure once, with the oneOf message', () => {
        const row = rowsFor(SCHEMA, { value: 1, unit: 'Cel', calibration: { offset: 'x' } }).find(row => row.path === '/calibration')
        expect([row.result, row.message, row.type]).toEqual(['fail', 'must match exactly one schema in oneOf', 'oneOf (2)'])
    })

    test('lists fields the schema does not have, failing them when the schema allows no others', () => {
        expect(summary(rowsFor(SCHEMA, { value: 1, unit: 'Cel', temp_f: 78.5 })).at(-1)).toEqual(['/temp_f', 'extra', 'Not in schema (additionalProperties: true)'])
        const closed = { ...SCHEMA, additionalProperties: false }
        expect(summary(rowsFor(closed, { value: 1, unit: 'Cel', temp_f: 78.5 })).at(-1)).toEqual(['/temp_f', 'fail', 'must NOT have additional properties'])
    })

    test('says what decides a field the schema does not list', () => {
        const schema = { type: 'object', properties: {}, patternProperties: { '^x-': { type: 'string' } }, additionalProperties: { type: 'number' } }
        expect(summary(rowsFor(schema, { 'x-a': 'ok', other: 1 }))).toEqual([
            ['/x-a', 'extra', 'Checked by patternProperties'],
            ['/other', 'extra', 'Checked by the additionalProperties schema']
        ])
    })

    test('keeps the index and field of an error inside an array item', () => {
        const schema = { type: 'object', properties: { readings: { type: 'array', items: { type: 'object', properties: { value: { type: 'number' } } } } } }
        expect(summary(rowsFor(schema, { readings: [{ value: 1 }, { value: 'x' }] }))).toEqual([['/readings', 'fail', '/1/value: must be number']])
    })

    test('has no rows for a message that passes a schema with no fields', () => {
        expect(rowsFor({ type: 'object' }, {})).toEqual([])
    })

    test('does not fail a missing field on its own', () => {
        expect(summary(validationRows(SCHEMA, { value: 1 }, []))).toContainEqual(['/unit', 'optional', 'Not present (optional)'])
    })

    test('leaves out the fields of an object the message does not have', () => {
        expect(rowsFor(SCHEMA, { value: 1, unit: 'Cel' }).some(row => row.path.startsWith('/sensor/'))).toBe(false)
    })

    test('gives the message a row of its own when it fails as a whole', () => {
        expect(summary(rowsFor(SCHEMA, [1, 2]))).toEqual([['/', 'fail', 'must be object']])
        expect(summary(rowsFor({ type: 'string' }, 'hi'))).toEqual([['/', 'pass', 'Passes']])
    })

    test('lists the fields of what a $ref points to, at the top level and on a field', () => {
        const schema = {
            $defs: {
                msg: { type: 'object', properties: { id: { type: 'string' }, sensor: { $ref: '#sensor' } } },
                sensor: { $anchor: 'sensor', type: 'object', required: ['line'], properties: { line: { type: 'integer' } }, additionalProperties: false }
            },
            $ref: '#/$defs/msg'
        }
        expect(summary(rowsFor(schema, { id: 'a', sensor: { line: 2, extra: 1 } }))).toEqual([
            ['/id', 'pass', 'Passes'],
            ['/sensor', 'pass', 'Passes'],
            ['/sensor/line', 'pass', 'Passes'],
            ['/sensor/extra', 'fail', 'must NOT have additional properties']
        ])
    })

    test('lists the fields next to a $ref along with those of its target', () => {
        const schema = { $defs: { base: { properties: { id: { type: 'string' } } } }, type: 'object', properties: { a: { $ref: '#/$defs/base', properties: { kind: { type: 'string' } } } } }
        expect(summary(rowsFor(schema, { a: { id: 'x', kind: 'y' } })).map(([path]) => path)).toEqual(['/a', '/a/id', '/a/kind'])
    })

    test('labels types the way the builder writes them', () => {
        expect(typeLabel({ type: ['string', 'null'] })).toBe('string | null')
        expect(typeLabel({ type: 'array', items: { type: 'string' } })).toBe('array of string')
        expect(typeLabel({ anyOf: [{}, {}, {}] })).toBe('anyOf (3)')
        expect(typeLabel({ enum: ['idle', 'fault'] })).toBe('enum')
    })

    test('lists a field that an allOf, anyOf, oneOf, then or else branch declares as a field, not as one outside the schema', () => {
        const schema = {
            type: 'object',
            properties: { status: { enum: ['idle', 'fault'] } },
            allOf: [{ properties: { code: { type: 'integer', minimum: 1 } } }],
            if: { required: ['status'] },
            then: { properties: { reason: { type: 'string' } } },
            unevaluatedProperties: false
        }
        expect(rowsFor(schema, { status: 'idle', code: 3, reason: 'x' }).map(row => [row.path, row.type, row.result, row.message])).toEqual([
            ['/status', 'enum', 'pass', 'Passes'],
            ['/code', 'integer', 'pass', 'Passes'],
            ['/reason', 'string', 'pass', 'Passes']
        ])
        expect(summary(rowsFor(schema, { status: 'idle', code: 0 }))).toEqual([
            ['/status', 'pass', 'Passes'],
            ['/code', 'fail', 'must be >= 1']
        ])
    })

    test('lists the fields of an object that only has them in allOf, missing ones too', () => {
        const schema = { type: 'object', allOf: [{ properties: { id: { type: 'string' } } }, { properties: { count: { type: 'integer' } } }] }
        expect(rowsFor(schema, { id: 'a' }).map(row => [row.path, row.type, row.result])).toEqual([
            ['/id', 'string', 'pass'],
            ['/count', 'integer', 'optional']
        ])
    })

    test('gives a field that branches declare differently the type of the branch its value fits', () => {
        const schema = { type: 'object', oneOf: [{ properties: { value: { type: 'number' } } }, { properties: { value: { type: 'string' } } }] }
        expect(rowsFor(schema, { value: 'x' }).map(row => [row.path, row.type])).toEqual([['/value', 'string']])
        expect(rowsFor(schema, { value: 2 }).map(row => [row.path, row.type])).toEqual([['/value', 'number']])
    })
})

describe('example from the schema', () => {
    const REFERENCES = {
        $defs: {
            reading: { $anchor: 'reading', type: 'number', minimum: 1 },
            sensor: { type: 'object', required: ['id', 'unit'], properties: { id: { type: 'string' }, unit: { $ref: '#/$defs/unit' } } },
            unit: { type: 'string', enum: ['Cel', 'degF'] }
        },
        type: 'object',
        required: ['a', 'b', 'list', 'sensor'],
        properties: { a: { $ref: '#/$defs/reading' }, b: { $ref: '#reading' }, list: { type: 'array', items: { $ref: '#/$defs/reading' } }, sensor: { $ref: '#/$defs/sensor', description: 'Where it came from' } }
    }
    const NEXT_TO_REFERENCES = { $defs: { n: { type: 'number', minimum: 5 } }, type: 'object', properties: { low: { $ref: '#/$defs/n', minimum: 10 }, whole: { $ref: '#/$defs/n', type: 'integer' } } }
    const FIXTURES = {
        'every type and constraint': SCHEMA,
        formats: { type: 'object', required: ['at', 'day', 'mail', 'link', 'id'], properties: { at: { type: 'string', format: 'date-time' }, day: { type: 'string', format: 'date' }, mail: { type: 'string', format: 'email' }, link: { type: 'string', format: 'uri' }, id: { type: 'string', format: 'uuid' } } },
        bounds: { type: 'object', properties: { low: { type: 'integer', minimum: 5, maximum: 9 }, high: { type: 'number', maximum: -3 }, open: { type: 'number', exclusiveMinimum: 10 }, code: { type: 'string', minLength: 6 } } },
        'patterns with lengths': { type: 'object', properties: { code: { type: 'string', pattern: '^[a-z]{3}-\\d{2}$' } } },
        'arrays of objects': { type: 'array', minItems: 2, items: { type: 'object', required: ['id'], properties: { id: { type: 'string', pattern: '^[A-Z]{2}-\\d+$' } } } },
        'examples and defaults': { type: 'object', properties: { a: { type: 'string', examples: ['picked'] }, b: { type: 'number', default: 7 }, c: { const: 'fixed' } } },
        allOf: { allOf: [{ type: 'object', properties: { a: { type: 'string' } } }, { type: 'object', properties: { b: { type: 'boolean' } } }] },
        'fields next to anyOf': { type: 'object', properties: { id: { type: 'string' }, kind: { type: 'string' } }, anyOf: [{ required: ['id'] }, { required: ['kind'] }] },
        references: REFERENCES,
        'constraints next to a $ref': NEXT_TO_REFERENCES,
        'a chain of refs 50 deep': {
            $defs: { leaf: { type: 'object' }, end: { type: 'object' }, ...Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`d${index}`, { $ref: '#/$defs/leaf', required: ['n'], properties: { n: { $ref: index === 49 ? '#/$defs/end' : `#/$defs/d${index + 1}` } } }])) },
            $ref: '#/$defs/d0'
        },
        'over ten thousand values': {
            $defs: { w: { properties: Object.fromEntries(Array.from({ length: 120 }, (_, index) => [`f${index}`, { const: 1 }])) } },
            properties: Object.fromEntries(Array.from({ length: 110 }, (_, index) => [`p${index}`, { $ref: '#/$defs/w' }]))
        },
        'many items': { type: 'array', minItems: 6000, items: { type: 'object', required: ['a'], properties: { a: { type: 'string' } } } },
        'a definition reused next to its own $ref': {
            $defs: { leaf: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } },
            type: 'object',
            required: ['a'],
            properties: { a: { $ref: '#/$defs/leaf', required: ['b'], properties: { b: { $ref: '#/$defs/leaf' } } } }
        },
        'every definition extending a base': {
            $defs: {
                base: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
                order: { $ref: '#/$defs/base', required: ['customer'], properties: { customer: { $ref: '#/$defs/customer' } } },
                customer: { $ref: '#/$defs/base', required: ['address'], properties: { address: { $ref: '#/$defs/address' } } },
                address: { $ref: '#/$defs/base', properties: { city: { type: 'string' } } }
            },
            $ref: '#/$defs/order'
        },
        'aliases of a definition': {
            $defs: { ...Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`h${index}`, { $ref: `#/$defs/h${index + 1}` }])), h6: { type: 'integer' } },
            properties: Object.fromEntries(Array.from({ length: 8750 }, (_, index) => [`p${index}`, { $ref: '#/$defs/h0' }]))
        },
        'a long chain of refs to many fields': {
            $defs: { ...Object.fromEntries(Array.from({ length: 120 }, (_, index) => [`h${index}`, { $ref: `#/$defs/h${index + 1}` }])), h120: { type: 'object', properties: Object.fromEntries(Array.from({ length: 7600 }, (_, index) => [`f${index}`, { type: 'string' }])) } },
            $ref: '#/$defs/h0'
        },
        'many refs to one definition': {
            $defs: { leaf: { type: 'string', minLength: 2 }, ...Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`d${index}`, { type: 'object', required: ['f0'], properties: Object.fromEntries(Array.from({ length: 30 }, (_, field) => [`f${field}`, { $ref: '#/$defs/leaf' }])) }])) },
            type: 'object',
            properties: Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`p${index}`, { $ref: `#/$defs/d${index}` }]))
        },
        'fields next to oneOf branches': { properties: { id: { type: 'string' } }, required: ['id'], oneOf: [{ properties: { kind: { const: 'a' } }, required: ['kind'] }, { properties: { kind: { const: 'b' } } }] },
        'more formats': {
            type: 'object',
            properties: Object.fromEntries(['duration', 'ipv6', 'uri-reference', 'url', 'iso-date-time', 'iso-time', 'regex', 'json-pointer', 'json-pointer-uri-fragment', 'relative-json-pointer', 'byte'].map(format => [format, { type: 'string', format }]))
        },
        'tuples with prefixItems': { type: 'object', properties: { zones: { type: 'array', prefixItems: [{ type: 'number', minimum: 150 }, { type: 'string' }], items: false, minItems: 2 }, trace: { type: 'array', prefixItems: [{ type: 'string' }], unevaluatedItems: { type: 'number' }, minItems: 3 } } },
        contains: { type: 'array', items: { type: 'string' }, contains: { pattern: '^ALARM' }, minContains: 1, maxContains: 2 },
        patternProperties: { type: 'object', patternProperties: { '^c_[a-z]+$': { type: 'integer' } }, additionalProperties: false, minProperties: 1 },
        'steps with multipleOf': { type: 'object', properties: { whole: { type: 'integer', minimum: 1, multipleOf: 5 }, decimal: { type: 'number', minimum: 0.3, multipleOf: 0.25 }, tenths: { type: 'number', exclusiveMinimum: 0, multipleOf: 0.1 } } },
        'steps with more decimals': { type: 'object', properties: { large: { type: 'number', minimum: 12.5, multipleOf: 12.5 }, small: { type: 'number', minimum: 0.375, multipleOf: 0.375 }, below: { type: 'integer', maximum: -7, multipleOf: 5 } } },
        'steps under an exclusive maximum': { type: 'object', properties: { tenths: { type: 'number', minimum: 0.5, exclusiveMaximum: 1, multipleOf: 0.1 }, fifths: { type: 'number', minimum: 0.2, exclusiveMaximum: 1, multipleOf: 0.2 }, between: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 0.5, multipleOf: 0.1 } } },
        'contains looser than items': { type: 'array', items: { type: 'integer', minimum: 12.5 }, contains: { minimum: 1 }, uniqueItems: true },
        'formats with lengths': { type: 'object', properties: { pattern: { type: 'string', format: 'regex', minLength: 6 }, short: { type: 'string', format: 'date', maxLength: 10 } } },
        'a branch const over listed examples': { type: 'object', properties: { unit: { type: 'string', examples: ['degF'] }, level: { type: 'integer', default: 1 } }, allOf: [{ properties: { unit: { const: 'Cel' }, level: { minimum: 5 } } }] },
        'close exclusive bounds': { type: 'object', properties: { both: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 0.5 }, mixed: { type: 'number', exclusiveMinimum: 2, maximum: 2.5 } } },
        'unique items': {
            type: 'object',
            properties: {
                words: { type: 'array', items: { type: 'string' }, uniqueItems: true, minItems: 3 },
                options: { type: 'array', items: { enum: ['a', 'b', 'c'] }, uniqueItems: true, minItems: 2 },
                steps: { type: 'array', items: { type: 'integer', minimum: 1, multipleOf: 2 }, uniqueItems: true, minItems: 3 },
                tenths: { type: 'array', items: { type: 'number', minimum: 0.1, multipleOf: 0.1 }, uniqueItems: true, minItems: 3 }
            }
        },
        'unique items with contains': { type: 'array', items: { type: 'string' }, contains: { pattern: '^ALARM' }, uniqueItems: true, minItems: 2 },
        'branches narrowing listed fields': {
            type: 'object',
            properties: { status: { enum: ['fault', 'idle'] }, reason: { type: 'string' }, code: { type: 'integer' } },
            if: { properties: { status: { const: 'fault' } }, required: ['status'] },
            then: { properties: { reason: { minLength: 1 } }, required: ['reason'] },
            else: { properties: { code: { minimum: 10 } } },
            allOf: [{ properties: { code: { maximum: 99 } } }]
        },
        'if, then and else': {
            type: 'object',
            properties: { status: { enum: ['idle', 'fault'] } },
            required: ['status'],
            allOf: [{ properties: { code: { type: 'integer', minimum: 1 } } }],
            if: { properties: { status: { const: 'fault' } }, required: ['status'] },
            then: { required: ['code'] },
            else: { not: { required: ['code'] } },
            unevaluatedProperties: false
        }
    }

    for (const [name, schema] of Object.entries(FIXTURES)) {
        test(`passes its own schema: ${name}`, () => {
            const example = exampleFromSchema(schema)
            expect(validatePayload(schema, example)).toEqual({ valid: true, errors: [] })
        })
    }

    test('fills the fields listed next to a oneOf or anyOf, and the first branch', () => {
        expect(exampleFromSchema(FIXTURES['fields next to anyOf'])).toEqual({ id: 'text', kind: 'text' })
        expect(exampleFromSchema(FIXTURES['fields next to oneOf branches'])).toEqual({ id: 'text', kind: 'a' })
    })

    test('fills tuples, contains and patternProperties', () => {
        expect(exampleFromSchema(FIXTURES['tuples with prefixItems'])).toEqual({ zones: [150, 'text'], trace: ['text', 0, 0] })
        expect(exampleFromSchema(FIXTURES.contains)).toEqual(['ALARM'])
        expect(exampleFromSchema(FIXTURES.patternProperties)).toEqual({ c_a: 0 })
    })

    test('keeps numbers to multipleOf and between close exclusive bounds', () => {
        expect(exampleFromSchema(FIXTURES['steps with multipleOf'])).toEqual({ whole: 5, decimal: 0.5, tenths: 1 })
        expect(exampleFromSchema(FIXTURES['close exclusive bounds'])).toEqual({ both: 0.25, mixed: 2.25 })
        expect(exampleFromSchema(FIXTURES['steps with more decimals'])).toEqual({ large: 12.5, small: 0.375, below: -10 })
        expect(exampleFromSchema(FIXTURES['steps under an exclusive maximum'])).toEqual({ tenths: 0.5, fifths: 0.2, between: 0.4 })
    })

    test('makes unique items different from each other', () => {
        expect(exampleFromSchema(FIXTURES['unique items'])).toEqual({ words: ['text', 'text2', 'text3'], options: ['a', 'b'], steps: [2, 4, 6], tenths: [0.1, 0.2, 0.4] })
        expect(exampleFromSchema(FIXTURES['unique items with contains'])).toEqual(['ALARM', 'text'])
        expect(exampleFromSchema(FIXTURES['contains looser than items'])).toEqual([13])
    })

    test('fills the branch of a simple if that applies, and leaves out the fields it forbids', () => {
        expect(exampleFromSchema(FIXTURES['if, then and else'])).toEqual({ status: 'idle' })
        const fault = { ...FIXTURES['if, then and else'], properties: { status: { const: 'fault' } } }
        expect(exampleFromSchema(fault)).toEqual({ status: 'fault', code: 1 })
    })

    test('fills a field a branch narrows over the one the schema lists', () => {
        expect(exampleFromSchema(FIXTURES['branches narrowing listed fields'])).toEqual({ status: 'fault', reason: 'text', code: 0 })
        const idle = { ...FIXTURES['branches narrowing listed fields'], properties: { ...FIXTURES['branches narrowing listed fields'].properties, status: { const: 'idle' } } }
        expect(exampleFromSchema(idle)).toEqual({ status: 'idle', reason: 'text', code: 10 })
        expect(exampleFromSchema(FIXTURES['a branch const over listed examples'])).toEqual({ unit: 'Cel', level: 5 })
    })

    test('fills a $ref with an example of what it points to', () => {
        expect(exampleFromSchema(REFERENCES)).toEqual({ a: 1, b: 1, list: [1], sensor: { id: 'text', unit: 'Cel' } })
    })

    test('keeps the constraints next to a $ref along with those of its target', () => {
        expect(exampleFromSchema(NEXT_TO_REFERENCES)).toEqual({ low: 10, whole: 5 })
    })

    test('finds an anchor only on a subschema, not in data such as default', () => {
        const schema = {
            $defs: {
                holder: { type: 'object', default: { $anchor: 't', type: 'integer' }, properties: { default: { $anchor: 'u', type: 'boolean' } } },
                real: { $anchor: 't', type: 'string' }
            },
            type: 'object',
            properties: { a: { $ref: '#t' }, b: { $ref: '#u' } }
        }
        expect(exampleFromSchema(schema)).toEqual({ a: 'text', b: false })
    })

    test('follows a pointer only through subschemas, not into data such as default', () => {
        const schema = {
            $defs: { n: { type: 'integer' }, holder: { type: 'object', default: { x: { type: 'integer' } } } },
            type: 'object',
            properties: {
                data: { $ref: '#/$defs/holder/default/x' },
                nested: { $ref: '#/$defs/n/const' },
                kept: { $ref: '#/$defs/n' },
                encoded: { $ref: '#/%24defs/n' },
                listed: { $ref: '#/$defs/either/allOf/0' }
            }
        }
        schema.$defs.either = { allOf: [{ type: 'boolean' }] }
        expect(exampleFromSchema(schema)).toEqual({ data: null, nested: null, kept: 0, encoded: 0, listed: false })
    })

    test('gives up on a $ref that points nowhere or leads back to itself', () => {
        expect(exampleFromSchema({ type: 'object', properties: { a: { $ref: '#/$defs/missing' } } })).toEqual({ a: null })
        expect(JSON.stringify(exampleFromSchema({ type: 'object', properties: { child: { $ref: '#' } } }))).toMatch(/^(\{"child":)+null\}+$/)
    })

    test('stops filling in refs that fan out once the example is large', () => {
        const names = Array.from({ length: 10 }, (_, index) => `d${index}`)
        const $defs = Object.fromEntries(names.map(name => [name, { type: 'object', properties: Object.fromEntries(names.filter(other => other !== name).map(other => [other, { $ref: `#/$defs/${other}` }])) }]))
        const example = exampleFromSchema({ $defs, $ref: '#/$defs/d0' })
        expect(JSON.stringify(example, null, 2).length).toBeLessThan(2_000_000)
    })

    test('stops filling in nested items once the example is large', () => {
        const nested = [1, 2, 3, 4].reduce(items => ({ type: 'array', minItems: 50, items }), { type: 'string' })
        expect(JSON.stringify(exampleFromSchema(nested)).length).toBeLessThan(1_000_000)
    })

    test('counts large values and long strings towards the size of the example', () => {
        const big = { $defs: { big: { const: 'x'.repeat(100_000) } }, type: 'array', minItems: 1000, items: { $ref: '#/$defs/big' } }
        expect(JSON.stringify(exampleFromSchema(big), null, 2).length).toBeLessThan(2_000_000)
        expect(exampleFromSchema({ type: 'string', minLength: 1e9 })).toBe(null)
    })

    test('counts strings built from a pattern towards the size, and gives up on huge repeats', () => {
        const long = { type: 'array', minItems: 1000, items: { type: 'string', pattern: '^' + 'a{1000}'.repeat(100) + '$' } }
        expect(JSON.stringify(exampleFromSchema(long), null, 2).length).toBeLessThan(2_000_000)
        expect(sampleForPattern('^a{10000000000}$')).toBeUndefined()
    })

    test('does not let a negative minLength add to the size', () => {
        const schema = { type: 'object', properties: { a: { type: 'string', minLength: -1e12 }, b: { type: 'array', minItems: 1e7, items: { type: 'number' } } } }
        expect(JSON.stringify(exampleFromSchema(schema), null, 2).length).toBeLessThan(2_000_000)
    })

    test('keeps filling arrays in once the size runs out, without failing', () => {
        const schema = { type: 'object', properties: { a: { type: 'array', minItems: 1e8, items: { type: 'string' } }, b: { type: 'array', items: { type: 'object', properties: { x: { type: 'string' } } } } } }
        expect(() => exampleFromSchema(schema)).not.toThrow()
    })

    test('gives up on a long chain of refs without running out of stack', () => {
        const $defs = Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`d${index}`, { $ref: `#/$defs/d${index + 1}` }]))
        $defs.d20000 = { type: 'string' }
        expect(exampleFromSchema({ $defs, $ref: '#/$defs/d0' })).toBe(null)
        const through = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`c${index}`, { type: 'object', allOf: [{ properties: { n: { $ref: `#/$defs/c${index + 1}` } } }] }]))
        through.c1000 = { type: 'string' }
        expect(() => exampleFromSchema({ $defs: through, $ref: '#/$defs/c0' })).not.toThrow()
    })

    test('prefers examples, then the default, the const and the first allowed value', () => {
        expect(exampleFromSchema(FIXTURES['examples and defaults'])).toEqual({ a: 'picked', b: 7, c: 'fixed' })
        expect(exampleFromSchema({ type: 'string', enum: ['Cel', 'degF'] })).toBe('Cel')
    })

    test('follows simple patterns and gives up on involved ones', () => {
        expect(sampleForPattern('^TS-\\d{4}$')).toBe('TS-0000')
        expect(sampleForPattern('^[A-Z]{2}-\\d+$')).toBe('AA-0')
        expect(sampleForPattern('^a?b*c$')).toBe('c')
        expect(sampleForPattern('^(a|b)$')).toBeUndefined()
        expect(sampleForPattern('^[^x]$')).toBeUndefined()
    })
})
