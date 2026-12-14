import { describe, expect, test } from 'vitest'

import { findReferenceProblems } from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/components/referenceProblems.ts'

const messages = (doc) => findReferenceProblems(JSON.stringify(doc)).map(problem => problem.message)
const keywords = (doc) => messages(doc).map(message => message.split(' ')[0])

describe('findReferenceProblems', () => {
    test('accepts $defs at the top level, $anchor, and a $ref inside the document', () => {
        expect(messages({
            $defs: { reading: { $anchor: 'reading', type: 'number' } },
            properties: { a: { $ref: '#/$defs/reading' }, b: { $ref: '#reading' } },
            $ref: '#'
        })).toEqual([])
    })

    test('reports what the backend refuses or does not support, with its message', () => {
        expect(messages({
            $dynamicRef: '#',
            $recursiveRef: '#',
            definitions: {},
            $dynamicAnchor: 'a',
            $recursiveAnchor: true,
            properties: { a: { $ref: 'other.json' }, b: { $id: 'urn:y' }, c: { $defs: {} } }
        })).toEqual([
            '$dynamicRef is not a supported keyword',
            '$recursiveRef is not a supported keyword',
            'definitions is not a supported keyword',
            '$dynamicAnchor is not a supported keyword',
            '$recursiveAnchor is not a supported keyword',
            '$ref can only point inside this schema',
            '$id is only allowed at the top level',
            '$defs is not a supported keyword'
        ])
    })

    test('allows a top level $id', () => {
        expect(messages({ $id: 'urn:x' })).toEqual([])
    })

    test('finds problems inside subschemas, lists, maps and $defs', () => {
        expect(keywords({
            items: { $ref: 'x' },
            allOf: [{ $ref: 'x' }],
            properties: { a: { $ref: 'x' } },
            $defs: { b: { $ref: 'x' } }
        })).toEqual(['$ref', '$ref', '$ref', '$ref'])
    })

    test('does not treat property names or data as references', () => {
        expect(keywords({
            properties: { definitions: { type: 'object' }, $ref: { type: 'string' } },
            default: { $ref: 'x' },
            const: { definitions: 1 }
        })).toEqual([])
    })

    test('allows a top level $schema and walks if, then, else, patternProperties and dependentSchemas', () => {
        expect(keywords({
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            if: { $ref: 'x' },
            then: { $ref: 'x' },
            else: { $ref: 'x' },
            patternProperties: { '^a': { $ref: 'x' } },
            dependentSchemas: { a: { $ref: 'x' } }
        })).toEqual(['$ref', '$ref', '$ref', '$ref', '$ref'])
    })

    test('points at the key in the text', () => {
        const text = '{ "items": { "$ref": "x" } }'
        const [problem] = findReferenceProblems(text)
        expect(text.slice(problem.offset, problem.offset + problem.length)).toBe('"$ref"')
    })
})
