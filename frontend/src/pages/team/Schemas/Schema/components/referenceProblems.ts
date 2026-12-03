import { type Node, parseTree } from 'jsonc-parser'

export interface ReferenceProblem {
    offset: number
    length: number
    message: string
}

// Copied from forge/ee/lib/schemas/document.js, which the frontend can't import; keep the lists and messages in sync
const UNSUPPORTED_KEYWORDS = ['$dynamicRef', '$dynamicAnchor', '$recursiveRef', '$recursiveAnchor', 'definitions']
export const SUBSCHEMA_KEYWORDS = ['additionalProperties', 'propertyNames', 'items', 'contains', 'not', 'if', 'then', 'else', 'unevaluatedItems', 'unevaluatedProperties', 'contentSchema']
export const SUBSCHEMA_LIST_KEYWORDS = ['allOf', 'anyOf', 'oneOf', 'prefixItems']
export const SUBSCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', 'dependentSchemas']

export function keywordProblem (keyword: string, value: unknown, isRoot: boolean): string {
    if (UNSUPPORTED_KEYWORDS.includes(keyword) || (keyword === '$defs' && !isRoot)) {
        return `${keyword} is not a supported keyword`
    }
    if (keyword === '$id' && !isRoot) {
        return '$id is only allowed at the top level'
    }
    if (keyword === '$ref' && typeof value === 'string' && !value.startsWith('#')) {
        return '$ref can only point inside this schema'
    }
    return ''
}

function walk (schema: Node | undefined, isRoot: boolean, problems: ReferenceProblem[]) {
    if (schema?.type !== 'object') return
    for (const property of schema.children ?? []) {
        const [keyNode, valueNode] = property.children ?? []
        const keyword = keyNode?.value
        const message = keywordProblem(keyword, valueNode?.value, isRoot)
        if (message) {
            problems.push({ offset: keyNode.offset, length: keyNode.length, message })
        }
        if (SUBSCHEMA_KEYWORDS.includes(keyword)) {
            walk(valueNode, false, problems)
        } else if (SUBSCHEMA_LIST_KEYWORDS.includes(keyword) && valueNode?.type === 'array') {
            valueNode.children?.forEach(child => walk(child, false, problems))
        } else if ((SUBSCHEMA_MAP_KEYWORDS.includes(keyword) || (isRoot && keyword === '$defs')) && valueNode?.type === 'object') {
            valueNode.children?.forEach(entry => walk(entry.children?.[1], false, problems))
        }
    }
}

export function findReferenceProblems (text: string): ReferenceProblem[] {
    const problems: ReferenceProblem[] = []
    walk(parseTree(text), true, problems)
    return problems
}
