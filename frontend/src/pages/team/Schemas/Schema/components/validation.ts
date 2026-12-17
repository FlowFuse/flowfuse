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

// The fields an object always has a schema for: its own, then those its `allOf` parts list
function listedFields (objectSchema: Schema, context: Context): Map<string, Schema> {
    const fields = new Map(Object.entries(isObject(objectSchema.properties) ? objectSchema.properties : {}))
    for (const [name, declarations] of fieldsOf(Array.isArray(objectSchema.allOf) ? objectSchema.allOf as Schema[] : [], context)) {
        if (!fields.has(name)) {
            fields.set(name, declarations[0])
        }
    }
    return fields
}

// The fields only some of an object's `anyOf`, `oneOf`, `then` and `else` branches list, with each branch's schema for them
function branchFields (objectSchema: Schema, context: Context): Map<string, Schema[]> {
    return fieldsOf([
        ...['anyOf', 'oneOf'].flatMap(keyword => Array.isArray(objectSchema[keyword]) ? objectSchema[keyword] as Schema[] : []),
        objectSchema.then as Schema,
        objectSchema.else as Schema
    ], context)
}

function fieldsOf (branches: Schema[], context: Context): Map<string, Schema[]> {
    const fields = new Map<string, Schema[]>()
    for (const branch of branches) {
        if (!isObject(branch)) {
            continue
        }
        const resolved = withReferences(branch, context)
        for (const [name, child] of Object.entries(isObject(resolved.properties) ? resolved.properties : {})) {
            fields.set(name, [...(fields.get(name) ?? []), child])
        }
    }
    return fields
}

// Of the branches that declare a field, the first whose type fits the value, as no other can be the one it passes
function declarationFor (declarations: Schema[], value: unknown, context: Context): Schema | undefined {
    const type = jsonType(value)
    return declarations.find(declaration => {
        const types = typesOf(withReferences(declaration, context))
        return !types.length || types.includes(type) || (type === 'integer' && types.includes('number'))
    }) ?? declarations[0]
}

function jsonType (value: unknown): string {
    if (value === null) return 'null'
    if (Array.isArray(value)) return 'array'
    if (Number.isInteger(value)) return 'integer'
    return typeof value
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
        if (!present || !isObject(value)) {
            return
        }
        const objectSchema = withReferences(fieldSchema, context)
        const listed = listedFields(objectSchema, context)
        const branches = branchFields(objectSchema, context)
        if (!isObject(objectSchema.properties) && !listed.size && !branches.size) {
            return
        }
        for (const [name, child] of listed) {
            visit(child, Object.hasOwn(value, name) ? value[name] : MISSING, `${path}/${escapePointer(name)}`)
        }
        for (const name of Object.keys(value)) {
            if (listed.has(name)) {
                continue
            }
            const fieldPath = `${path}/${escapePointer(name)}`
            const declared = declarationFor(branches.get(name) ?? [], value[name], context)
            if (declared) {
                visit(declared, value[name], fieldPath)
                continue
            }
            rows.push({ path: fieldPath, type: 'not in schema', value: valueLabel(value[name]), present: true, result: 'extra', message: extraMessage(objectSchema, name) })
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
    'iso-date-time': '2026-01-01T00:00:00Z',
    'iso-time': '00:00:00Z',
    duration: 'P1D',
    email: 'name@example.com',
    uri: 'https://example.com',
    'uri-reference': 'https://example.com',
    'uri-template': 'https://example.com',
    url: 'https://example.com',
    uuid: '00000000-0000-4000-8000-000000000000',
    hostname: 'example.com',
    ipv4: '192.0.2.1',
    ipv6: '2001:db8::1',
    regex: '.*',
    'json-pointer': '/field',
    'json-pointer-uri-fragment': '#/field',
    'relative-json-pointer': '0',
    byte: 'dGV4dA=='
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
    let minimum = typeof schema.minimum === 'number' ? schema.minimum : typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum + 1 : undefined
    const maximum = typeof schema.maximum === 'number' ? schema.maximum : typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum - 1 : undefined
    // An exclusive minimum less than 1 below the upper bound leaves no room for the step of 1 above, so the value goes in between
    const upper = typeof schema.maximum === 'number' ? schema.maximum : schema.exclusiveMaximum
    if (typeof schema.minimum !== 'number' && typeof schema.exclusiveMinimum === 'number' && typeof upper === 'number' && schema.exclusiveMinimum + 1 >= upper) {
        minimum = (schema.exclusiveMinimum + upper) / 2
    }
    let value = minimum ?? Math.min(0, maximum ?? 0)
    if (integer) value = Math.ceil(value)
    if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
        const step = schema.multipleOf
        // The first multiple at or above the value, or the next one for an exclusive minimum. When neither fits under
        // the upper bound, such as a negative maximum below the default of 0, the last multiple at or below it
        const above = Math.ceil(value / step - 1e-9)
        const below = typeof upper === 'number' ? Math.floor(upper / step + 1e-9) : above
        const tries = Array.from({ length: 10 }, (_, index) => index)
        const multiples = [...tries.map(index => above + index), ...tries.map(index => below - index)].map(steps => withoutFloatError(steps * step, step))
        value = multiples.find(candidate => withinBounds(schema, candidate) && isMultipleOf(candidate, step)) ?? multiples[0]
    }
    return value
}

// As the backend checks it: the quotient has to be a whole number, which some decimal multiples miss, such as 0.3 / 0.1
function isMultipleOf (value: number, step: number): boolean {
    return Number.isInteger(value / step)
}

function withinBounds (schema: Schema, value: number): boolean {
    return !(typeof schema.minimum === 'number' && value < schema.minimum) &&
        !(typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) &&
        !(typeof schema.maximum === 'number' && value > schema.maximum) &&
        !(typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum)
}

// Without the binary rounding errors of decimal steps, such as 0.30000000000000004 for 3 × 0.1:
// a sum or product keeps no more decimals than the numbers it comes from
function withoutFloatError (value: number, ...sources: number[]): number {
    const decimals = Math.max(...sources.map(decimalsOf))
    return Number(value.toFixed(Math.min(decimals, 20)))
}

// 0.375 has 3, 12.5 has 1, and 1e-7 has 7
function decimalsOf (number: number): number {
    const [mantissa, exponent = '0'] = String(number).split('e')
    return Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent))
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

const LOWER_BOUNDS = ['minimum', 'exclusiveMinimum', 'minLength', 'minItems']
const UPPER_BOUNDS = ['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems']

// A schema the value has to match as well as the base, such as `contains` over `items`: the narrower one wins, and of
// two bounds the stricter one
function narrowedBy (base: Schema, narrower: Schema): Schema {
    const merged = mergeOver(base, narrower)
    for (const [keywords, stricter] of [[LOWER_BOUNDS, Math.max], [UPPER_BOUNDS, Math.min]] as const) {
        for (const keyword of keywords) {
            if (typeof base[keyword] === 'number' && typeof narrower[keyword] === 'number') {
                merged[keyword] = stricter(base[keyword], narrower[keyword])
            }
        }
    }
    return merged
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
    const value = parts.reduce((merged: unknown, part) => combine(merged, sample(overListed(schema, part), context)), sampleOwnType(schema, context))
    return withConditional(schema, value, context)
}

// A branch's field often only narrows one the schema lists, such as a `minLength` for a string, so it is filled in
// over it. The listed field's `examples` and `default` are left out, as the branch may not allow them
function overListed (schema: Schema, branch: Schema): Schema {
    const listed = schema.properties
    if (!isObject(listed) || !isObject(branch) || !isObject(branch.properties)) {
        return branch
    }
    const properties = Object.fromEntries(Object.entries(branch.properties).map(([name, child]) => {
        if (!isObject(listed[name])) {
            return [name, child]
        }
        const narrowed = narrowedBy(listed[name], child)
        for (const keyword of ['examples', 'default']) {
            if (!Object.hasOwn(child, keyword)) {
                delete narrowed[keyword]
            }
        }
        return [name, narrowed]
    }))
    return { ...branch, properties }
}

/**
 * The value with the `then` or `else` branch that applies to it filled in, when the `if` only compares fields
 * with `const` or `enum` and lists required ones. A branch's `not: { required }` drops those fields.
 */
function withConditional (schema: Schema, value: unknown, context: Context): unknown {
    if (!isObject(schema.if) || !isObject(value)) {
        return value
    }
    const holds = simpleCondition(schema.if as Schema, value)
    const branch = holds === undefined ? undefined : holds ? schema.then : schema.else
    if (!isObject(branch)) {
        return value
    }
    const result = combine(value, sample(overListed(schema, branch as Schema), context)) as Record<string, unknown>
    const forbidden = isObject(branch.not) && hasOnlyKeywords(branch.not, ['required']) && Array.isArray(branch.not.required) ? branch.not.required : []
    return Object.fromEntries(Object.entries(result).filter(([name]) => !forbidden.includes(name)))
}

// Whether a simple `if` holds for the value, or undefined when the `if` is beyond this
function simpleCondition (condition: Schema, value: Record<string, unknown>): boolean | undefined {
    if (!hasOnlyKeywords(condition, ['properties', 'required'])) {
        return undefined
    }
    const checks = Object.entries(isObject(condition.properties) ? condition.properties : {})
    if (!checks.every(([, check]) => isObject(check) && hasOnlyKeywords(check, ['const', 'enum']))) {
        return undefined
    }
    const required = Array.isArray(condition.required) ? condition.required : []
    return required.every(name => Object.hasOwn(value, name)) &&
        checks.every(([name, check]) => !Object.hasOwn(value, name) || allowedValues(check).every(options => options.some(option => sameJson(option, value[name]))))
}

function hasOnlyKeywords (schema: object, keywords: string[]): boolean {
    return Object.keys(schema).every(keyword => keywords.includes(keyword))
}

// The lists of values a schema allows, one per `const` and `enum`, each of which the value has to be in
function allowedValues (schema: Schema): unknown[][] {
    const lists: unknown[][] = []
    if (Object.hasOwn(schema, 'const')) {
        lists.push([schema.const])
    }
    if (Array.isArray(schema.enum)) {
        lists.push(schema.enum)
    }
    return lists
}

function sameJson (a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b)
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

// Every listed field, and one field per `patternProperties` pattern simple enough to follow
function sampleObject (schema: Schema, context: Context): Record<string, unknown> {
    const value: Record<string, unknown> = Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, child]) => [name, sample(child, context) ?? null]))
    for (const [pattern, child] of Object.entries(isObject(schema.patternProperties) ? schema.patternProperties : {})) {
        const name = sampleForPattern(pattern)
        if (name && !Object.hasOwn(value, name)) {
            value[name] = sample(child as Schema, context) ?? null
        }
    }
    return value
}

/**
 * One item per `prefixItems` entry, one matching `contains`, then items up to `minItems`.
 * With unique items, a fixed value per item would repeat, so the items are made distinct where that is simple.
 */
function sampleArray (schema: Schema, context: Context): unknown[] {
    const value: unknown[] = Array.isArray(schema.prefixItems) ? schema.prefixItems.map(entry => sample(entry, context) ?? null) : []
    const rest = itemsAfterPrefix(schema)
    if (isObject(schema.contains)) {
        // `contains` often only narrows the items, such as a pattern for strings, so it is filled in over them
        const matching = sample(rest ? narrowedBy(rest, schema.contains as Schema) : schema.contains as Schema, context)
        if (matching !== undefined) {
            value.push(matching)
        }
    }
    if (!rest) {
        return value
    }
    const count = Math.max(1, typeof schema.minItems === 'number' ? schema.minItems : 1)
    if (value.length >= count) {
        return value
    }
    const before = context.sizeLeft
    const item = sample(rest, context) ?? null
    const perItem = Math.max(1, before - context.sizeLeft)
    const copies = Math.max(0, Math.min(count - value.length - 1, Math.floor(context.sizeLeft / perItem)))
    context.sizeLeft -= copies * perItem
    if (schema.uniqueItems) {
        // The items already there, such as the one matching `contains`, can't come again
        const candidates = distinctItems(withReferences(rest, context), item, value.length + 1 + copies)
        return [...value, ...candidates.filter(candidate => !value.some(taken => sameJson(taken, candidate))).slice(0, 1 + copies)]
    }
    return [...value, ...Array(1 + copies).fill(item)]
}

/**
 * `count` different items, starting with `first`: the next allowed values, or numbered strings and numbers one step apart
 * when nothing else limits them. Otherwise only `first`, as a value that keeps to the constraints can't be found here.
 */
function distinctItems (schema: Schema, first: unknown, count: number): unknown[] {
    if (Array.isArray(schema.enum)) {
        return schema.enum.slice(0, count)
    }
    const limited = ['const', 'pattern', 'format', 'maxLength', 'maximum', 'exclusiveMaximum'].some(keyword => Object.hasOwn(schema, keyword))
    if (limited) {
        return [first]
    }
    if (typeof first === 'string') {
        return Array.from({ length: count }, (_, index) => index ? `${first}${index + 1}` : first)
    }
    if (typeof first === 'number') {
        const step = typeof schema.multipleOf === 'number' ? schema.multipleOf : 1
        const values = Array.from({ length: count * 10 }, (_, index) => withoutFloatError(first + index * step, first, step))
        return values.filter(value => typeof schema.multipleOf !== 'number' || isMultipleOf(value, step)).slice(0, count)
    }
    return [first]
}

// Past the prefix, items follow `items`, or `unevaluatedItems` when there is no `items`. `items: false` allows none
function itemsAfterPrefix (schema: Schema): Schema | undefined {
    if (isObject(schema.items)) {
        return schema.items
    }
    if (schema.items === undefined && isObject(schema.unevaluatedItems)) {
        return schema.unevaluatedItems as Schema
    }
    return undefined
}

function sampleOwnType (schema: Schema, context: Context): unknown {
    const types = typesOf(schema)
    const type = types.find(candidate => candidate !== 'null') ?? types[0] ??
        (isObject(schema.properties) || isObject(schema.patternProperties) ? 'object' : Array.isArray(schema.prefixItems) ? 'array' : undefined)
    switch (type) {
    case 'object':
        return nested(context, () => sampleObject(schema, context))
    case 'array':
        return nested(context, () => sampleArray(schema, context))
    case 'string': {
        const minLength = typeof schema.minLength === 'number' ? Math.max(0, schema.minLength) : 0
        const formatted = typeof schema.format === 'string' ? SAMPLE_FORMATS[schema.format] : undefined
        // A format's sample of the wrong length can't be padded, so the plain text below is the closer guess
        if (formatted && formatted.length >= minLength && !(typeof schema.maxLength === 'number' && formatted.length > schema.maxLength)) return formatted
        const matching = typeof schema.pattern === 'string' ? sampleForPattern(schema.pattern) : undefined
        if (matching !== undefined) return given(matching, context)
        const text = 'text'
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
