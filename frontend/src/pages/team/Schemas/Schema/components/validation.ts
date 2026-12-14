import { escapePointer, isObject, unescapePointer } from './pointer'
import { SUBSCHEMA_KEYWORDS, SUBSCHEMA_LIST_KEYWORDS, SUBSCHEMA_MAP_KEYWORDS } from './referenceProblems'
import { COMBINATORS, type Schema, typeLabel, typesOf } from './schemaTypes'

import type { ValidationError } from '@/api/schemas'

export type RowResult = 'pass' | 'fail' | 'optional' | 'extra'

export interface ValidationRow {
    path: string
    type: string
    value: string
    present: boolean
    result: RowResult
    message: string
}

const MISSING = Symbol('missing')

const DEFAULT_MESSAGES: Record<RowResult, string> = {
    pass: 'Passes',
    fail: '',
    optional: 'Not present (optional)',
    extra: 'Not in schema (additionalProperties: true)'
}

// What lets an object have a field its schema does not list
function extraMessage (objectSchema: Schema, name: string): string {
    const patterns = isObject(objectSchema.patternProperties) ? Object.keys(objectSchema.patternProperties) : []
    if (patterns.some(pattern => matches(pattern, name))) {
        return 'Checked by patternProperties'
    }
    if (isObject(objectSchema.additionalProperties)) {
        return 'Checked by the additionalProperties schema'
    }
    return DEFAULT_MESSAGES.extra
}

function matches (pattern: string, text: string): boolean {
    try {
        return new RegExp(pattern, 'u').test(text)
    } catch {
        return false
    }
}

export function valueLabel (value: unknown): string {
    if (isObject(value)) {
        const count = Object.keys(value).length
        return `{ ${count} ${count === 1 ? 'field' : 'fields'} }`
    }
    return JSON.stringify(value)
}

/**
 * One row per field of the schema, and per field the message has that the schema does not list.
 * Fields of an object the message does not have are left out, as they can only be missing too.
 * A row fails only from an error of the server. Each error goes to the row of its field, or of the closest field
 * above it, for errors inside arrays and inside `oneOf` / `anyOf` branches. A row with several errors shows the
 * combinator's own one, or else the first.
 */
export function validationRows (schema: Schema, payload: unknown, errors: ValidationError[]): ValidationRow[] {
    const rows: ValidationRow[] = []
    const context = contextFor(schema)

    function visit (fieldSchema: Schema, value: unknown, path: string) {
        const present = value !== MISSING
        rows.push({ path: path || '/', type: typeLabel(fieldSchema), value: present ? valueLabel(value) : 'missing', present, result: present ? 'pass' : 'optional', message: '' })
        const objectSchema = withReferences(fieldSchema, context)
        if (!present || !isObject(value) || !isObject(objectSchema.properties)) {
            return
        }
        for (const [name, child] of Object.entries(objectSchema.properties)) {
            visit(child, Object.hasOwn(value, name) ? value[name] : MISSING, `${path}/${escapePointer(name)}`)
        }
        for (const name of Object.keys(value)) {
            if (Object.hasOwn(objectSchema.properties, name)) {
                continue
            }
            rows.push({ path: `${path}/${escapePointer(name)}`, type: 'not in schema', value: valueLabel(value[name]), present: true, result: 'extra', message: extraMessage(objectSchema, name) })
        }
    }
    visit(schema, payload, '')

    const byPath = new Map(rows.map(row => [row.path, row]))
    const rowFor = (path: string) => {
        let current = path || '/'
        while (!byPath.has(current)) {
            current = current.slice(0, current.lastIndexOf('/')) || '/'
        }
        return byPath.get(current)!
    }
    const rowErrors = new Map<ValidationRow, ValidationError[]>()
    for (const error of errors) {
        const row = rowFor(error.path)
        rowErrors.set(row, [...(rowErrors.get(row) ?? []), error])
    }
    for (const [row, list] of rowErrors) {
        const shown = list.find(error => error.path === row.path && COMBINATORS.includes(error.keyword)) ??
            list.find(error => error.path === row.path) ??
            list[0]
        row.result = 'fail'
        const inside = shown.path.slice(row.path === '/' ? 0 : row.path.length)
        row.message = inside ? `${inside}: ${shown.message}` : shown.message
    }
    // The message itself only gets a row of its own when it fails as a whole, as an object's fields say more
    if (rows[0].result !== 'fail' && isObject(schema) && isObject(payload)) {
        rows.shift()
    }
    for (const row of rows) {
        if (row.message) {
            continue
        }
        row.message = DEFAULT_MESSAGES[row.result]
    }
    return rows
}

const SAMPLE_FORMATS: Record<string, string> = {
    'date-time': '2026-01-01T00:00:00Z',
    date: '2026-01-01',
    time: '00:00:00Z',
    email: 'name@example.com',
    uri: 'https://example.com',
    uuid: '00000000-0000-4000-8000-000000000000',
    hostname: 'example.com',
    ipv4: '192.0.2.1'
}

/**
 * A string matching a simple pattern: literal characters, `\d`, `\w`, character classes and `{n}`, `{n,m}`, `?`, `+`, `*`.
 * Groups, alternation and lookarounds are beyond this, which gives `undefined`.
 */
export function sampleForPattern (pattern: string): string | undefined {
    let source = pattern
    if (source.startsWith('^')) source = source.slice(1)
    if (source.endsWith('$') && !source.endsWith('\\$')) source = source.slice(0, -1)
    let result = ''
    let index = 0
    while (index < source.length) {
        let piece: string
        const char = source[index]
        if ('()|'.includes(char)) return undefined
        if (char === '\\') {
            const escaped = source[index + 1]
            if (escaped === undefined) return undefined
            piece = escaped === 'd' ? '0' : escaped === 'w' ? 'a' : escaped === 's' ? ' ' : /[a-zA-Z]/.test(escaped) ? '' : escaped
            if (piece === '') return undefined
            index += 2
        } else if (char === '[') {
            const end = source.indexOf(']', index + 1)
            if (end === -1 || source[index + 1] === '^') return undefined
            const set = source.slice(index + 1, end)
            piece = set.startsWith('\\d') ? '0' : set.startsWith('\\w') ? 'a' : set[0]
            if (!piece || piece === '\\') return undefined
            index = end + 1
        } else if (char === '.') {
            piece = 'a'
            index += 1
        } else if ('*+?{'.includes(char)) {
            return undefined
        } else {
            piece = char
            index += 1
        }
        let count = 1
        const quantifier = source.slice(index).match(/^(\{(\d+)(,(\d*))?\}|\?|\*|\+)/)
        if (quantifier) {
            count = quantifier[2] !== undefined ? parseInt(quantifier[2]) : quantifier[0] === '+' ? 1 : 0
            index += quantifier[0].length
        }
        // the backend's regex engine allows no more repeats than this
        if (count > 1000) return undefined
        result += piece.repeat(count)
    }
    return result
}

function sampleNumber (schema: Schema, integer: boolean): number {
    const minimum = typeof schema.minimum === 'number' ? schema.minimum : typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum + 1 : undefined
    const maximum = typeof schema.maximum === 'number' ? schema.maximum : typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum - 1 : undefined
    let value = minimum ?? Math.min(0, maximum ?? 0)
    if (integer) value = Math.ceil(value)
    return value
}

/**
 * A message that matches the schema, to start from: `examples`, then `default`, `const` and the first `enum` value,
 * then a value per type that keeps to the simple constraints. Every field is filled in, optional ones too.
 * A string with a `pattern` too involved to follow is a placeholder to replace.
 */
export function exampleFromSchema (schema: Schema): unknown {
    return sample(schema, contextFor(schema)) ?? null
}

function contextFor (schema: Schema): Context {
    const context: Context = { subschemas: new Map(), anchors: new Map(), following: new Set(), depth: 0, nesting: 0, sizeLeft: MAX_EXAMPLE_SIZE }
    indexSubschemas(schema, '', context)
    return context
}

// Validated documents have no recursive refs, so the chain ends
function withReferences (schema: Schema, context: Context): Schema {
    let merged: Schema = {}
    for (let current: Schema | undefined = schema; isObject(current); current = typeof current.$ref === 'string' ? resolveReference(current.$ref, context) : undefined) {
        merged = mergeOver(current, merged)
    }
    return merged
}

// The keywords next to a `$ref` win over those of its target, and both lists of fields are kept
function mergeOver (target: Schema, own: Schema): Schema {
    const properties = isObject(target.properties) || isObject(own.properties) ? { properties: { ...target.properties, ...own.properties } } : {}
    return { ...target, ...own, ...properties }
}

interface Context {
    // by escaped pointer
    subschemas: Map<string, Schema>
    anchors: Map<string, Schema>
    // the `$ref`s being followed on the way to the current value, so one met again has led back to itself
    following: Set<Schema>
    depth: number
    // of the example's objects and arrays, which sets its indentation
    nesting: number
    // roughly, in characters of the example as the page shows it, indented
    sizeLeft: number
}

// The example is built from the draft, before the backend refuses refs that loop or expand too far. Twice the
// backend's depth limit, as the keywords next to a `$ref` are a level further down here
const MAX_EXAMPLE_DEPTH = 256
const MAX_EXAMPLE_SIZE = 2_000_000

// Only subschemas can be `$ref` targets, as for the backend, so a pointer or anchor into data such as `default` points nowhere
function indexSubschemas (schema: unknown, pointer: string, context: Context) {
    if (!isObject(schema)) return
    context.subschemas.set(pointer, schema as Schema)
    if (typeof schema.$anchor === 'string' && !context.anchors.has(schema.$anchor)) context.anchors.set(schema.$anchor, schema as Schema)
    for (const [keyword, value] of Object.entries(schema)) {
        if (SUBSCHEMA_KEYWORDS.includes(keyword)) {
            indexSubschemas(value, `${pointer}/${keyword}`, context)
        } else if (SUBSCHEMA_LIST_KEYWORDS.includes(keyword) && Array.isArray(value)) {
            value.forEach((child, index) => indexSubschemas(child, `${pointer}/${keyword}/${index}`, context))
        } else if ((SUBSCHEMA_MAP_KEYWORDS.includes(keyword) || (pointer === '' && keyword === '$defs')) && isObject(value)) {
            for (const [name, child] of Object.entries(value)) indexSubschemas(child, `${pointer}/${keyword}/${escapePointer(name)}`, context)
        }
    }
}

function resolveReference (ref: string, context: Context): Schema | undefined {
    if (!ref.startsWith('#')) return undefined
    const fragment = ref.slice(1)
    if (fragment !== '' && !fragment.startsWith('/')) return context.anchors.get(fragment)
    try {
        // Per segment, as the backend does, so an encoded `/` stays inside one name
        return context.subschemas.get(fragment.split('/').map(segment => escapePointer(unescapePointer(decodeURIComponent(segment)))).join('/'))
    } catch {
        return undefined
    }
}

// Two examples for the same value: objects are combined, otherwise the later one wins unless it has nothing to say
function combine (first: unknown, second: unknown): unknown {
    if (isObject(first) && isObject(second)) return { ...first, ...second }
    return second === undefined ? first : second
}

// Undefined when the schema says nothing about the value, so that a branch with only `required` doesn't replace it
function sample (schema: Schema, context: Context): unknown {
    if (!isObject(schema) || context.depth >= MAX_EXAMPLE_DEPTH || context.sizeLeft <= 0) return undefined
    context.depth++
    try {
        return sampleSchema(schema, context)
    } finally {
        context.depth--
    }
}

function sampleSchema (schema: Schema, context: Context): unknown {
    const target = typeof schema.$ref === 'string' ? resolveReference(schema.$ref, context) : undefined
    // A `$ref` is counted where its target is filled in, so a chain of them counts once
    if (target) return sampleReference(schema, target, context)
    context.sizeLeft -= 20 + 2 * context.nesting
    if (Array.isArray(schema.examples) && schema.examples.length) return given(schema.examples[0], context)
    if (Object.hasOwn(schema, 'default')) return given(schema.default, context)
    if (Object.hasOwn(schema, 'const')) return given(schema.const, context)
    if (Array.isArray(schema.enum) && schema.enum.length) return given(schema.enum[0], context)
    // A schema can list fields and combine branches at the same level, so the value also has to match the first
    // branch of each `oneOf` / `anyOf` and every part of `allOf`
    const parts: Schema[] = Array.isArray(schema.allOf) ? [...schema.allOf as Schema[]] : []
    for (const keyword of ['oneOf', 'anyOf']) {
        const branches = schema[keyword]
        if (Array.isArray(branches) && branches.length) parts.push(branches[0])
    }
    return parts.reduce((merged: unknown, part) => combine(merged, sample(part, context)), sampleOwnType(schema, context))
}

// A value the schema gives can be of any size, so it is counted as it is
function given (value: unknown, context: Context): unknown {
    const size = JSON.stringify(value)?.length ?? 0
    if (size > context.sizeLeft) return undefined
    context.sizeLeft -= size
    return value
}

// Its closing bracket takes a line of its own
function nested<T> (context: Context, fill: () => T): T {
    context.sizeLeft -= 2 + 2 * context.nesting
    context.nesting++
    try {
        return fill()
    } finally {
        context.nesting--
    }
}

function sampleReference (schema: Schema, target: Schema, context: Context): unknown {
    const own = { ...schema }
    delete own.$ref
    // Keyed by the `$ref`, not its target, as the keywords next to it are filled with the target and may reuse it
    if (context.following.has(schema)) return sample(own, context)
    context.following.add(schema)
    const value = sample(mergeOver(target, own), context)
    context.following.delete(schema)
    return value
}

function sampleOwnType (schema: Schema, context: Context): unknown {
    const types = typesOf(schema)
    const type = types.find(candidate => candidate !== 'null') ?? types[0] ?? (isObject(schema.properties) ? 'object' : undefined)
    switch (type) {
    case 'object':
        return nested(context, () => Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, child]) => [name, sample(child, context) ?? null])))
    case 'array': {
        const count = Math.max(1, typeof schema.minItems === 'number' ? schema.minItems : 1)
        const items = schema.items
        if (!isObject(items)) return []
        // with unique items, a fixed value per item would repeat, so one item is all that is given
        const before = context.sizeLeft
        const item = nested(context, () => sample(items, context) ?? null)
        const perItem = Math.max(1, before - context.sizeLeft)
        const copies = schema.uniqueItems ? 0 : Math.max(0, Math.min(count - 1, Math.floor(context.sizeLeft / perItem)))
        context.sizeLeft -= copies * perItem
        return Array(1 + copies).fill(item)
    }
    case 'string': {
        if (typeof schema.format === 'string' && SAMPLE_FORMATS[schema.format]) return SAMPLE_FORMATS[schema.format]
        const matching = typeof schema.pattern === 'string' ? sampleForPattern(schema.pattern) : undefined
        if (matching !== undefined) return given(matching, context)
        const text = 'text'
        const minLength = typeof schema.minLength === 'number' ? Math.max(0, schema.minLength) : 0
        if (minLength > context.sizeLeft) return undefined
        context.sizeLeft -= minLength
        return text.padEnd(minLength, 'x').slice(0, typeof schema.maxLength === 'number' ? Math.max(schema.maxLength, minLength) : undefined)
    }
    case 'number':
        return sampleNumber(schema, false)
    case 'integer':
        return sampleNumber(schema, true)
    case 'boolean':
        return false
    case 'null':
        return null
    default:
        return undefined
    }
}
