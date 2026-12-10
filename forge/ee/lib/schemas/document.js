const Ajv2020 = require('ajv/dist/2020')
const addFormats = require('ajv-formats')
const { RE2JS } = require('re2js')

const SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema'

const MAX_DOCUMENT_BYTES = 256 * 1024
const MAX_DOCUMENT_DEPTH = 32
const MAX_PAYLOAD_BYTES = 1024 * 1024
const MAX_PAYLOAD_DEPTH = 64
const MAX_VALIDATION_ERRORS = 100
// AJV's compile time grows with the square of the number of different `$ref` targets
const MAX_REFERENCE_TARGETS = 1000
// AJV compiles each level of a `$ref` chain recursively, so a long chain overflows the stack
const MAX_EXPANDED_DEPTH = 128

// Annotation keywords that are not part of JSON Schema but are accepted in a document
const ANNOTATION_KEYWORDS = ['unit']

// A nested `$id` would let a `$ref` leave the document
const TOP_LEVEL_KEYWORDS = ['$schema', '$id', '$defs']

// Keywords whose value is a subschema, a list of subschemas or a map of subschemas.
// Only these are walked, so a property named `$ref` or a `$ref` inside `default` is not a reference.
const SUBSCHEMA_KEYWORDS = ['additionalProperties', 'propertyNames', 'items', 'contains', 'not', 'if', 'then', 'else', 'unevaluatedItems', 'unevaluatedProperties', 'contentSchema']
const SUBSCHEMA_LIST_KEYWORDS = ['allOf', 'anyOf', 'oneOf', 'prefixItems']
const SUBSCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', 'dependentSchemas']

// Every keyword a schema may use. Anything else is reported, so a keyword is never accepted without being screened.
const ACCEPTED_KEYWORDS = new Set([
    ...SUBSCHEMA_KEYWORDS,
    ...SUBSCHEMA_LIST_KEYWORDS,
    ...SUBSCHEMA_MAP_KEYWORDS,
    ...ANNOTATION_KEYWORDS,
    '$comment', '$ref', '$anchor',
    'type', 'enum', 'const',
    'multipleOf', 'maximum', 'exclusiveMaximum', 'minimum', 'exclusiveMinimum',
    'maxLength', 'minLength', 'pattern', 'format',
    'maxItems', 'minItems', 'uniqueItems', 'maxContains', 'minContains',
    'maxProperties', 'minProperties', 'required', 'dependentRequired',
    'contentEncoding', 'contentMediaType',
    'title', 'description', 'default', 'deprecated', 'readOnly', 'writeOnly', 'examples'
])

/**
 * A document that is rejected outright rather than saved with problems.
 */
class SchemaDocumentError extends Error {
    /**
     * @param {'external_references_not_supported' | 'document_too_large' | 'document_too_deep' | 'payload_too_large' | 'payload_too_deep' | 'invalid_schema'} code
     * @param {string} message
     * @param {string} [path] JSON Pointer into the document
     */
    constructor (code, message, path) {
        super(message)
        this.code = code
        this.path = path
    }
}

function isPlainObject (value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function escapePointer (segment) {
    return segment.replace(/~/g, '~0').replace(/\//g, '~1')
}

function jsonDepth (value, limit) {
    let maxDepth = 0
    const stack = [[value, 1]]
    while (stack.length > 0) {
        const [current, depth] = stack.pop()
        if (current === null || typeof current !== 'object') {
            continue
        }
        if (depth > maxDepth) {
            maxDepth = depth
            if (maxDepth > limit) {
                return maxDepth
            }
        }
        for (const child of Object.values(current)) {
            stack.push([child, depth + 1])
        }
    }
    return maxDepth
}

function serializedBytes (value) {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8')
}

function checkLimits (doc) {
    if (jsonDepth(doc, MAX_DOCUMENT_DEPTH) > MAX_DOCUMENT_DEPTH) {
        throw new SchemaDocumentError('document_too_deep', `The schema is nested more than ${MAX_DOCUMENT_DEPTH} levels deep`)
    }
    if (serializedBytes(doc) > MAX_DOCUMENT_BYTES) {
        throw new SchemaDocumentError('document_too_large', `The schema is larger than ${MAX_DOCUMENT_BYTES / 1024} KB`)
    }
}

// Key order, so a duplicate anchor is reported at the later one
function childSubschemas (schema, path, includeDefs = false) {
    const children = []
    for (const [keyword, value] of Object.entries(schema)) {
        if (SUBSCHEMA_KEYWORDS.includes(keyword)) {
            children.push([value, `${path}/${keyword}`])
        } else if (SUBSCHEMA_LIST_KEYWORDS.includes(keyword) && Array.isArray(value)) {
            value.forEach((subschema, index) => children.push([subschema, `${path}/${keyword}/${index}`]))
        } else if ((SUBSCHEMA_MAP_KEYWORDS.includes(keyword) || (includeDefs && keyword === '$defs')) && isPlainObject(value)) {
            for (const [name, subschema] of Object.entries(value)) {
                children.push([subschema, `${path}/${keyword}/${escapePointer(name)}`])
            }
        }
    }
    return children
}

function walkSchema (schema, path, visit) {
    if (typeof schema === 'boolean') {
        visit(schema, path)
        return
    }
    if (!isPlainObject(schema)) {
        return
    }
    visit(schema, path)
    for (const [subschema, subpath] of childSubschemas(schema, path, path === '')) {
        walkSchema(subschema, subpath, visit)
    }
}

// Only walked subschemas, so a `$ref` into `default` can't skip the checks
function resolveReference (ref, subschemas, anchors) {
    const fragment = ref.slice(1)
    if (fragment !== '' && !fragment.startsWith('/')) {
        return anchors.get(fragment)?.schema
    }
    try {
        // Per segment, as AJV does, so an encoded `/` stays inside one name
        const names = fragment.split('/').map(segment => decodeURIComponent(segment).replace(/~1/g, '/').replace(/~0/g, '~'))
        return subschemas.get(names.map(escapePointer).join('/'))
    } catch {
        return undefined
    }
}

function ownBytes (schema, isRoot) {
    const children = childSubschemas(schema, '').map(([subschema]) => subschema).filter(isPlainObject)
    if (isRoot && Object.hasOwn(schema, '$defs')) {
        children.push(schema.$defs)
    }
    const replaced = typeof schema.$ref === 'string' ? serializedBytes({ $ref: schema.$ref }) : 0
    return children.reduce((bytes, child) => bytes - serializedBytes(child), serializedBytes(schema) - replaced)
}

// Walks from the top, as validation does, so a subschema reached again before it is counted means a loop
function expandReferences (root, targets, refPaths) {
    const size = new Map()
    const depth = new Map()
    const open = new Map()
    const edges = (schema) => {
        const next = childSubschemas(schema, '').map(([child]) => [child, false])
        if (targets.has(schema)) {
            next.push([targets.get(schema), true])
        }
        return next.filter(([child]) => isPlainObject(child))
    }
    const stack = [{ schema: root, next: edges(root), at: 0, viaRef: false }]
    open.set(root, 0)
    while (stack.length > 0) {
        const frame = stack[stack.length - 1]
        if (frame.at < frame.next.length) {
            const [child, viaRef] = frame.next[frame.at++]
            if (open.has(child)) {
                // Report at a `$ref` in the loop, as plain subschemas only ever lead downwards
                const start = open.get(child)
                const entered = viaRef ? stack.length - 1 : start + stack.slice(start + 1).findIndex(f => f.viaRef)
                return { loop: refPaths.get(stack[entered].schema) }
            }
            if (!size.has(child)) {
                open.set(child, stack.length)
                stack.push({ schema: child, next: edges(child), at: 0, viaRef })
            }
            continue
        }
        stack.pop()
        open.delete(frame.schema)
        const total = frame.next.reduce((sum, [child]) => sum + size.get(child), ownBytes(frame.schema, frame.schema === root))
        size.set(frame.schema, Math.min(total, MAX_DOCUMENT_BYTES + 1))
        depth.set(frame.schema, frame.next.reduce((deepest, [child]) => Math.max(deepest, depth.get(child) + 1), 1))
    }
    return { bytes: size.get(root), depth: depth.get(root) }
}

function referenceProblems (doc) {
    const problems = []
    const subschemas = new Map()
    const anchors = new Map()
    const refs = []
    walkSchema(doc, '', (schema, path) => {
        subschemas.set(path, schema)
        if (typeof schema.$anchor === 'string') {
            const first = anchors.get(schema.$anchor)
            if (first) {
                problems.push({ path: `${path}/$anchor`, message: `${schema.$anchor} is already the anchor at ${first.path || 'the top level'}` })
            } else {
                anchors.set(schema.$anchor, { path, schema })
            }
        }
        if (typeof schema.$ref === 'string') {
            if (!schema.$ref.startsWith('#')) {
                throw new SchemaDocumentError('external_references_not_supported', '$ref can only point inside this schema', `${path}/$ref`)
            }
            refs.push({ path, schema })
        }
    })
    const targets = new Map()
    for (const { path, schema } of refs) {
        const target = resolveReference(schema.$ref, subschemas, anchors)
        if (target === undefined) {
            problems.push({ path: `${path}/$ref`, message: `${schema.$ref} does not point to a subschema of this schema` })
        } else {
            targets.set(schema, target)
        }
    }
    if (problems.length > 0 || refs.length === 0) {
        return problems
    }
    if (new Set(targets.values()).size > MAX_REFERENCE_TARGETS) {
        return [{ path: '', message: `$ref points to more than ${MAX_REFERENCE_TARGETS} different subschemas` }]
    }
    const { loop, bytes, depth } = expandReferences(doc, targets, new Map(refs.map(({ path, schema }) => [schema, path])))
    if (loop !== undefined) {
        return [{ path: `${loop}/$ref`, message: '$ref leads back to the schema holding it, and recursive references are not supported' }]
    }
    if (depth > MAX_EXPANDED_DEPTH) {
        return [{ path: '', message: `The schema is nested more than ${MAX_EXPANDED_DEPTH} levels deep once its references are expanded` }]
    }
    if (bytes > MAX_DOCUMENT_BYTES) {
        return [{ path: '', message: `The schema is larger than ${MAX_DOCUMENT_BYTES / 1024} KB once its references are expanded` }]
    }
    return []
}

/**
 * Patterns run on RE2, which matches in linear time, so no pattern can stall validation.
 * RE2 has no lookaround or backreferences.
 * @returns {string | null} why the pattern cannot be used, or null when it can
 */
function patternProblem (pattern) {
    try {
        RE2JS.compile(pattern)
        return null
    } catch (err) {
        return `${err.message}; patterns cannot use lookaround or backreferences`
    }
}

// AJV calls this for every `pattern` and `patternProperties` key in place of `new RegExp`.
// AJV caches compiled patterns by `toString()`, so it must differ per pattern.
function re2RegExp (pattern) {
    const regex = RE2JS.compile(pattern)
    return {
        test: (value) => regex.matcher(value).find(),
        toString: () => `/${pattern}/`
    }
}

function createAjv () {
    // A new instance per compile, so a document's $id never clashes with one compiled earlier
    const ajv = new Ajv2020({
        allErrors: true,
        strictTypes: false,
        strictTuples: false,
        logger: false,
        code: { regExp: re2RegExp }
    })
    addFormats(ajv)
    // AJV resolves `$anchor` but strict mode doesn't know it
    ajv.addKeyword('$anchor')
    for (const keyword of ANNOTATION_KEYWORDS) {
        ajv.addKeyword({ keyword, schemaType: 'string' })
    }
    return ajv
}

function compileDocument (doc) {
    if (!isPlainObject(doc)) {
        throw new SchemaDocumentError('invalid_schema', 'The schema must be a JSON object')
    }
    checkLimits(doc)

    const problems = []
    // Problems that stop the document reaching AJV, which would report them again
    let unsupported = false
    walkSchema(doc, '', (schema, path) => {
        for (const keyword of Object.keys(schema)) {
            if (path === '' && TOP_LEVEL_KEYWORDS.includes(keyword)) {
                continue
            }
            if (keyword === '$id') {
                throw new SchemaDocumentError('external_references_not_supported', '$id is only allowed at the top level', `${path}/$id`)
            }
            if (!ACCEPTED_KEYWORDS.has(keyword)) {
                unsupported = true
                problems.push({ path: `${path}/${escapePointer(keyword)}`, message: `${keyword} is not a supported keyword` })
            }
        }
        if (typeof schema.pattern === 'string') {
            const message = patternProblem(schema.pattern)
            if (message) {
                unsupported = true
                problems.push({ path: `${path}/pattern`, message })
            }
        }
        if (isPlainObject(schema.patternProperties)) {
            for (const pattern of Object.keys(schema.patternProperties)) {
                const message = patternProblem(pattern)
                if (message) {
                    unsupported = true
                    problems.push({ path: `${path}/patternProperties/${escapePointer(pattern)}`, message })
                }
            }
        }
    })

    const references = referenceProblems(doc)
    if (unsupported || references.length > 0) {
        return { problems: [...problems, ...references] }
    }

    if (Object.hasOwn(doc, '$schema') && doc.$schema !== SCHEMA_DIALECT) {
        problems.push({ path: '/$schema', message: `$schema must be ${SCHEMA_DIALECT}` })
        return { problems }
    }

    const ajv = createAjv()
    if (!ajv.validateSchema(doc)) {
        for (const error of ajv.errors) {
            problems.push({ path: error.instancePath, message: error.message })
        }
        return { problems }
    }
    try {
        return { problems, validate: ajv.compile(doc) }
    } catch (err) {
        problems.push({ path: '', message: err.message })
    }
    return { problems }
}

/**
 * Check a schema document.
 *
 * Throws a `SchemaDocumentError` for a document that cannot be saved at all: one that is not an object,
 * one over the size or depth limits, or one with references outside it. Anything else that stops the document
 * compiling is returned as a problem, so a draft can be saved while it is being written.
 * @param {*} doc the parsed document
 * @returns {{ problems: { path: string, message: string }[] }}
 */
function checkDocument (doc) {
    return { problems: compileDocument(doc).problems }
}

/**
 * @returns {object} a copy of the document without its top level `$id`
 */
function removeId (doc) {
    const { $id, ...rest } = doc
    return rest
}

/**
 * @returns {object} a copy of the document with the `$id` the platform gives a published version
 */
function setId (doc, schemaId, version) {
    return { $id: `urn:flowfuse:schema:${schemaId}:${version}`, ...removeId(doc) }
}

const MAX_LISTED_VALUES = 10

const listOr = (items) => items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}` : items[0]

/**
 * AJV's message, apart from the keywords whose message leaves out what is expected although `params` has it:
 * the allowed values of `enum` and `const`, and the types of `type`
 */
function describeError (error) {
    const { keyword, params } = error
    if (keyword === 'enum' && Array.isArray(params.allowedValues)) {
        const values = params.allowedValues.map(value => JSON.stringify(value))
        if (values.length > MAX_LISTED_VALUES) {
            return `must be one of ${values.slice(0, MAX_LISTED_VALUES).join(', ')} and ${values.length - MAX_LISTED_VALUES} more`
        }
        return `must be one of ${listOr(values)}`
    }
    if (keyword === 'const' && Object.hasOwn(params, 'allowedValue')) {
        return `must be ${JSON.stringify(params.allowedValue)}`
    }
    if (keyword === 'type') {
        const types = Array.isArray(params.type) ? params.type : String(params.type).split(',')
        return `must be ${listOr(types)}`
    }
    return error.message
}

/**
 * Validate a payload against a schema document. Nothing is stored or cached.
 * Throws a `SchemaDocumentError` when the payload is over the size or depth limit or the document has problems.
 * Returns at most `MAX_VALIDATION_ERRORS` errors.
 * @returns {{ valid: boolean, errors: { path: string, keyword: string, message: string, params: object }[] }}
 */
function validatePayload (doc, payload) {
    if (jsonDepth(payload, MAX_PAYLOAD_DEPTH) > MAX_PAYLOAD_DEPTH) {
        throw new SchemaDocumentError('payload_too_deep', `The payload is nested more than ${MAX_PAYLOAD_DEPTH} levels deep`)
    }
    if (serializedBytes(payload) > MAX_PAYLOAD_BYTES) {
        throw new SchemaDocumentError('payload_too_large', `The payload is larger than ${MAX_PAYLOAD_BYTES / 1024 / 1024} MB`)
    }
    const { problems, validate } = compileDocument(doc)
    if (problems.length > 0) {
        throw new SchemaDocumentError('invalid_schema', 'The schema has problems and cannot be used for validation', problems[0].path)
    }
    if (validate(payload)) {
        return { valid: true, errors: [] }
    }
    const errors = validate.errors.slice(0, MAX_VALIDATION_ERRORS).map(error => {
        let path = error.instancePath
        if (error.keyword === 'required') {
            path = `${path}/${escapePointer(error.params.missingProperty)}`
        }
        if (error.keyword === 'additionalProperties') {
            path = `${path}/${escapePointer(error.params.additionalProperty)}`
        }
        return { path, keyword: error.keyword, message: describeError(error), params: error.params }
    })
    return { valid: false, errors }
}

module.exports = {
    SCHEMA_DIALECT,
    MAX_DOCUMENT_BYTES,
    MAX_DOCUMENT_DEPTH,
    MAX_PAYLOAD_BYTES,
    MAX_PAYLOAD_DEPTH,
    MAX_VALIDATION_ERRORS,
    MAX_REFERENCE_TARGETS,
    MAX_EXPANDED_DEPTH,
    SchemaDocumentError,
    checkDocument,
    removeId,
    setId,
    validatePayload
}
