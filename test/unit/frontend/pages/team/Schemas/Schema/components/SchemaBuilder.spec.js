import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { markRaw } from 'vue'

import SchemaBuilder from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/components/SchemaBuilder.vue'
import { parseSchema } from '../../../../../../../../frontend/src/pages/team/Schemas/Schema/components/builder.ts'
import Dialog from '../../../../../../../../frontend/src/services/dialog.js'

vi.mock('../../../../../../../../frontend/src/services/dialog.js', () => ({ default: { showAsync: vi.fn() } }))

// the app passes the parsed schema as a plain object, which structuredClone needs
const parse = (text) => {
    const schema = parseSchema(text)
    return schema ? markRaw(schema) : null
}

const SCHEMA = { type: 'object', required: ['location'], properties: { location: { type: 'object', properties: { site: { type: 'string' } } }, calibration: { anyOf: [{ type: 'number' }] } }, additionalProperties: false }

function mountBuilder (text = JSON.stringify(SCHEMA), readOnly = true, published = null) {
    const builder = mount(SchemaBuilder, {
        props: { schema: parse(text), readOnly, published: published ? markRaw(published) : null, publishedVersion: '1.2.0', 'onUpdate:schemaText': (text) => builder.setProps({ schema: parse(text) }) },
        global: {
            stubs: {
                'ff-data-table': { template: '<table><tbody><slot name="rows" /></tbody></table>' },
                'ff-data-table-row': { template: '<tr><slot /></tr>' },
                'ff-data-table-cell': { template: '<td><slot /></td>' },
                'ff-button': { template: '<button><slot /></button>' },
                'ff-checkbox': { props: ['modelValue'], emits: ['update:modelValue'], template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">' },
                'ff-drag-handle': { emits: ['dragstart', 'dragend'], template: '<span draggable="true" @dragstart="$emit(\'dragstart\', $event)" @dragend="$emit(\'dragend\', $event)" />' },
                'ff-kebab-menu': { template: '<div><slot /></div>' },
                'ff-kebab-item': { props: ['label', 'disabled'], template: '<button :data-item="label" :disabled="disabled">{{ label }}</button>' },
                DiffTypeBadge: { props: ['type'], template: '<b>{{ type }}</b>' },
                FieldEditPanel: { props: ['root', 'pointer'], emits: ['apply', 'cancel'], template: '<div data-el="panel" :data-pointer="pointer" />' }
            }
        }
    })
    return builder
}

// The dialog's body as its paragraphs and, marked with •, the items of its lists
function dialogLines (call = 0) {
    const { is } = Dialog.showAsync.mock.calls[call][0]
    const body = mount(is.component, { props: is.payload })
    return body.findAll('p, li').map(node => node.element.tagName === 'LI' ? `• ${node.text()}` : node.text())
}

const paths = (builder) => builder.findAll('[data-el^="builder-row-"]').map(row => row.attributes('data-el').replace('builder-row-', ''))

describe('Schema builder', () => {
    beforeEach(() => vi.clearAllMocks())

    test('expands and collapses an object', async () => {
        const builder = mountBuilder()
        expect(paths(builder)).toEqual(['/location', '/calibration'])
        await builder.find('[data-action="builder-toggle"]').trigger('click')
        expect(paths(builder)).toEqual(['/location', '/location/site', '/calibration'])
        await builder.find('[data-action="builder-toggle"]').trigger('click')
        expect(paths(builder)).toEqual(['/location', '/calibration'])
    })

    test('says what the top level of the schema has that it cannot show, with a way to the JSON', async () => {
        expect(mountBuilder().find('[data-el="builder-root-notes"]').exists()).toBe(false)
        const builder = mountBuilder(JSON.stringify({ ...SCHEMA, anyOf: [{ required: ['location'] }] }))
        expect(builder.find('[data-el="builder-root-notes"]').text()).toContain('anyOf at its top level')
        await builder.find('[data-action="builder-root-to-json"]').trigger('click')
        expect(builder.emitted('edit-json')).toHaveLength(1)
    })

    test('keeps room for a toggle on a field that has none, so names line up', () => {
        const builder = mountBuilder()
        const row = builder.find('[data-el="builder-row-/calibration"]')
        expect(row.find('[data-action="builder-toggle"]').exists()).toBe(false)
        expect(row.find('span.ff-icon-sm[aria-hidden="true"]').exists()).toBe(true)
    })

    test('sends a field it cannot show to the JSON view', async () => {
        const builder = mountBuilder()
        await builder.find('[data-action="builder-edit-in-json"]').trigger('click')
        expect(builder.emitted('edit-json')).toHaveLength(1)
    })

    test('keeps the description of a field it cannot show next to the way to the JSON', () => {
        const builder = mountBuilder('{"$defs": {"n": {"type": "number"}}, "type": "object", "properties": {"a": {"$ref": "#/$defs/n", "description": "Reading in Cel"}}}')
        const row = builder.find('[data-el="builder-row-/a"]')
        expect(row.text()).toContain('Reading in Cel')
        expect(row.find('[data-action="builder-edit-in-json"]').exists()).toBe(true)
    })

    test('shows whether fields the schema does not list are allowed', () => {
        const builder = mountBuilder()
        expect(builder.find('[data-el="builder-other-fields"]').text()).toContain('Not allowed (additionalProperties: false)')
    })

    test('says nothing about other fields when the message is not an object', () => {
        expect(mountBuilder('{"type": "array"}').find('[data-el="builder-other-fields"]').exists()).toBe(false)
    })

    test('asks for the JSON to be fixed when it is not a schema object', async () => {
        const builder = mountBuilder('{"type": ')
        expect(builder.find('[data-el="builder-blocked"]').exists()).toBe(true)
        await builder.find('[data-action="builder-to-json"]').trigger('click')
        expect(builder.emitted('edit-json')).toHaveLength(1)
    })

    describe('on a draft', () => {
        const text = (builder) => JSON.parse(builder.emitted('update:schemaText').at(-1)[0])

        test('opens a field\'s edit panel under it from its menu', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-el="builder-row-/location"] [data-item="Edit"]').trigger('click')
            expect(builder.find('[data-el="panel"]').attributes('data-pointer')).toBe('/properties/location')
            expect(builder.find('[data-el="builder-row-/calibration"] [data-item="Edit"]').exists()).toBe(false)
        })

        test('writes the change back as JSON and closes the panel, keeping a renamed object open', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-el="builder-row-/location"] [data-action="builder-toggle"]').trigger('click')
            await builder.find('[data-el="builder-row-/location"] [data-item="Edit"]').trigger('click')
            const renamed = structuredClone(SCHEMA)
            renamed.properties = { place: renamed.properties.location, calibration: renamed.properties.calibration }
            builder.findComponent('[data-el="panel"]').vm.$emit('apply', { root: renamed, pointer: '/properties/place' })
            await builder.vm.$nextTick()
            expect(Object.keys(text(builder).properties)).toEqual(['place', 'calibration'])
            expect(builder.find('[data-el="panel"]').exists()).toBe(false)
            expect(builder.find('[data-el="builder-row-/place/site"]').exists()).toBe(true)
        })

        // the panel as the app's would answer: with the schema it was given, which has the new field in it
        const applyPanel = async (builder) => {
            const panel = builder.findComponent('[data-el="panel"]')
            panel.vm.$emit('apply', { root: panel.props('root'), pointer: panel.props('pointer') })
            await builder.vm.$nextTick()
        }
        const written = (builder) => builder.emitted('update:schemaText') ?? []

        test('shows a new field in an expanded object, or in the message, and opens it for editing', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-el="builder-row-/location"] [data-action="builder-toggle"]').trigger('click')
            await builder.find('[data-action="builder-add-field"]').trigger('click')
            expect(paths(builder)).toEqual(['/location', '/location/site', '/location/new_field', '/calibration'])
            expect(builder.find('[data-el="panel"]').attributes('data-pointer')).toBe('/properties/location/properties/new_field')
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            expect(paths(builder)).toEqual(['/location', '/location/site', '/calibration', '/new_field'])
        })

        test('keeps a new field out of the schema until it is applied, so saving meanwhile does not take it along', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            expect(written(builder)).toHaveLength(0)
            await applyPanel(builder)
            expect(Object.keys(text(builder).properties)).toEqual(['location', 'calibration', 'new_field'])
            expect(builder.find('[data-el="panel"]').exists()).toBe(false)
        })

        test('adds a field to the object drilled into', async () => {
            const deep = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'array', items: { type: 'object', properties: { d: { type: 'string' } } } } } } } } } }
            const builder = mountBuilder(JSON.stringify(deep), false)
            await builder.find('[data-el="builder-row-/a"] [data-action="builder-toggle"]').trigger('click')
            await builder.find('[data-el="builder-row-/a/b"] [data-action="builder-toggle"]').trigger('click')
            await builder.find('[data-el="builder-row-/a/b/c"] [data-action="builder-drill-in"]').trigger('click')
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            await applyPanel(builder)
            expect(Object.keys(text(builder).properties.a.properties.b.properties.c.items.properties)).toEqual(['d', 'new_field'])
        })

        test('forgets a new field that is cancelled, without touching the schema', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            builder.findComponent('[data-el="panel"]').vm.$emit('cancel')
            await builder.vm.$nextTick()
            expect(paths(builder)).toEqual(['/location', '/calibration'])
            expect(builder.find('[data-el="panel"]').exists()).toBe(false)
            await builder.find('[data-el="builder-row-/location"] [data-item="Edit"]').trigger('click')
            builder.findComponent('[data-el="panel"]').vm.$emit('cancel')
            expect(written(builder)).toHaveLength(0)
        })

        test('closes the panel, and forgets a new field, when the schema becomes read-only', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            await builder.setProps({ readOnly: true })
            expect(builder.find('[data-el="panel"]').exists()).toBe(false)
            expect(paths(builder)).toEqual(['/location', '/calibration'])
        })

        test('drops a new field that was not applied when another field is edited or added instead', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            await builder.find('[data-el="builder-row-/location"] [data-item="Edit"]').trigger('click')
            expect(paths(builder)).toEqual(['/location', '/calibration'])
            expect(builder.find('[data-el="panel"]').attributes('data-pointer')).toBe('/properties/location')
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            await builder.find('[data-action="builder-add-root-field"]').trigger('click')
            expect(paths(builder)).toEqual(['/location', '/calibration', '/new_field'])
            expect(written(builder)).toHaveLength(0)
        })

        test('allows fields the schema does not list, or not', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-action="builder-other-fields"]').setValue(true)
            expect(text(builder)).not.toHaveProperty('additionalProperties')
        })

        test('moves a field up and down, but not past either end', async () => {
            const builder = mountBuilder(undefined, false)
            expect(builder.find('[data-el="builder-row-/location"] [data-item="Move up"]').attributes('disabled')).toBeDefined()
            await builder.find('[data-el="builder-row-/location"] [data-item="Move down"]').trigger('click')
            expect(Object.keys(text(builder).properties)).toEqual(['calibration', 'location'])
            expect(builder.find('[data-el="builder-row-/location"] [data-item="Move down"]').attributes('disabled')).toBeDefined()
        })

        test('moves a field when its row is dropped on a sibling, but not on another level', async () => {
            const builder = mountBuilder(JSON.stringify({ ...SCHEMA, properties: { ...SCHEMA.properties, other: { type: 'string' } } }), false)
            const drag = async (from, to) => {
                const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' }
                await builder.find(`[data-el="builder-row-${from}"] [data-action="builder-drag"]`).trigger('dragstart', { dataTransfer })
                await builder.find(`[data-el="builder-row-${to}"]`).trigger('drop', { dataTransfer, clientY: 1000 })
            }
            await drag('/location', '/calibration')
            expect(Object.keys(text(builder).properties)).toEqual(['calibration', 'location', 'other'])
            expect(text(builder).required).toEqual(['location'])
            await drag('/other', '/calibration')
            expect(Object.keys(text(builder).properties)).toEqual(['calibration', 'other', 'location'])
            const written = builder.emitted('update:schemaText').length
            await builder.find('[data-el="builder-row-/location"] [data-action="builder-toggle"]').trigger('click')
            await drag('/calibration', '/location/site')
            expect(builder.emitted('update:schemaText')).toHaveLength(written)
        })

        test('offers no handle to drag in read-only mode', () => {
            expect(mountBuilder().find('[data-action="builder-drag"]').exists()).toBe(false)
        })

        test('deletes a field with nothing inside it straight away', async () => {
            const builder = mountBuilder(undefined, false)
            await builder.find('[data-el="builder-row-/calibration"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            expect(Dialog.showAsync).not.toHaveBeenCalled()
            expect(Object.keys(text(builder).properties)).toEqual(['location'])
        })

        test('deletes an object only once that is confirmed, listing the fields that go with it', async () => {
            const builder = mountBuilder(undefined, false)
            Dialog.showAsync.mockResolvedValueOnce('cancel')
            await builder.find('[data-el="builder-row-/location"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            expect(builder.emitted('update:schemaText')).toBeUndefined()
            const [options] = Dialog.showAsync.mock.calls[0]
            expect(options.header).toBe('Delete location?')
            expect(dialogLines()).toEqual(['This removes location and the 1 field inside it from the draft:', '• /location/site', 'location is also removed from the required list of the root object.'])
            Dialog.showAsync.mockResolvedValueOnce('confirm')
            await builder.find('[data-el="builder-row-/location"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            expect(text(builder)).toMatchObject({ properties: { calibration: {} } })
            expect(text(builder)).not.toHaveProperty('required')
        })

        test('says which $refs point to a field before deleting it', async () => {
            const schema = { $defs: { copy: { $ref: '#/properties/a' } }, type: 'object', properties: { a: { type: 'string' }, b: { $ref: '#/properties/a' } } }
            const builder = mountBuilder(JSON.stringify(schema), false)
            Dialog.showAsync.mockResolvedValueOnce('cancel')
            await builder.find('[data-el="builder-row-/a"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            expect(dialogLines()).toEqual(['This removes a from the draft.', '2 $refs point to it, and will point nowhere until they are changed in the JSON:', '• /$defs/copy', '• /properties/b'])
        })

        test('shows a field the draft deleted and puts it back', async () => {
            const published = { ...SCHEMA, properties: { serial: { type: 'string' }, ...SCHEMA.properties } }
            const builder = mountBuilder(undefined, false, published)
            const row = builder.find('[data-el="builder-row-/serial"]')
            expect(row.attributes('data-deleted')).toBe('true')
            expect(row.text()).toContain('In 1.2.0, deleted in this draft')
            await row.find('[data-action="builder-restore"]').trigger('click')
            expect(Object.keys(text(builder).properties)).toEqual(['serial', 'location', 'calibration'])
            expect(builder.find('[data-el="builder-row-/serial"]').attributes('data-deleted')).toBeUndefined()
        })

        test('names the array holding a deleted field and caps the list of nested fields', async () => {
            const fields = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`f${index}`, { type: 'string' }]))
            const schema = { type: 'object', properties: { items: { type: 'array', items: { type: 'object', required: ['group'], properties: { group: { type: 'object', properties: fields } } } } } }
            const builder = mountBuilder(JSON.stringify(schema), false)
            await builder.find('[data-el="builder-row-/items"] [data-action="builder-toggle"]').trigger('click')
            Dialog.showAsync.mockResolvedValueOnce('cancel')
            await builder.find('[data-el="builder-row-/items/group"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            const lines = dialogLines()
            expect(lines.filter(line => line.startsWith('• /items/group/'))).toHaveLength(10)
            expect(lines).toContain('• and 2 more')
            expect(lines.at(-1)).toBe('group is also removed from the required list of items.')
        })

        test('escapes the nested paths like the table does', async () => {
            const schema = { type: 'object', properties: { box: { type: 'object', properties: { 'a/b': { type: 'string' } } } } }
            const builder = mountBuilder(JSON.stringify(schema), false)
            Dialog.showAsync.mockResolvedValueOnce('cancel')
            await builder.find('[data-el="builder-row-/box"] [data-item="Delete field"]').trigger('click')
            await flushPromises()
            expect(dialogLines()).toContain('• /box/a~1b')
        })

        test('offers no editing when read-only', () => {
            const builder = mountBuilder()
            expect(builder.find('[data-item="Edit"]').exists()).toBe(false)
            expect(builder.find('[data-action="builder-add-root-field"]').exists()).toBe(false)
        })
    })

    test('opens fields deeper than three levels in a view of their own, with a trail back', async () => {
        const deep = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'object', properties: { d: { type: 'string' } } } } } } } } }
        const builder = mountBuilder(JSON.stringify(deep))
        await builder.find('[data-el="builder-row-/a"] [data-action="builder-toggle"]').trigger('click')
        await builder.find('[data-el="builder-row-/a/b"] [data-action="builder-toggle"]').trigger('click')
        expect(builder.find('[data-el="builder-row-/a/b/c"] [data-action="builder-toggle"]').exists()).toBe(false)
        await builder.find('[data-el="builder-row-/a/b/c"] [data-action="builder-drill-in"]').trigger('click')
        expect(paths(builder)).toEqual(['/a/b/c/d'])
        expect(builder.find('[data-el="builder-trail"]').text()).toBe('All fieldsabc')
        await builder.find('[data-action="builder-trail-step"]').trigger('click')
        expect(paths(builder)).toEqual(['/a/b', '/a/b/c'])
        await builder.find('[data-action="builder-trail-root"]').trigger('click')
        expect(paths(builder)[0]).toBe('/a')
        expect(builder.find('[data-el="builder-trail"]').exists()).toBe(false)
    })

    test('shows the error of a field using a reference outside the schema, with a way to the JSON', async () => {
        const builder = mountBuilder('{"type": "object", "properties": {"a": {"$ref": "other.json"}}}')
        expect(builder.find('[data-el="builder-row-problem"]').text()).toBe('$ref can only point inside this schema')
        await builder.find('[data-action="builder-edit-in-json"]').trigger('click')
        expect(builder.emitted('edit-json')).toHaveLength(1)
    })

    test('reads the other fields setting from the object drilled into', async () => {
        const nested = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'object', additionalProperties: { type: 'string' }, properties: { d: { type: 'string' } } } } } } } } }
        const builder = mountBuilder(JSON.stringify(nested))
        await builder.find('[data-el="builder-row-/a"] [data-action="builder-toggle"]').trigger('click')
        await builder.find('[data-el="builder-row-/a/b"] [data-action="builder-toggle"]').trigger('click')
        expect(builder.find('[data-el="builder-other-fields"]').text()).toContain('Allowed (additionalProperties: true)')
        await builder.find('[data-el="builder-row-/a/b/c"] [data-action="builder-drill-in"]').trigger('click')
        expect(builder.find('[data-el="builder-other-fields"]').text()).toContain('checked against the schema')
    })

    test('goes back to the whole message when the field drilled into goes away', async () => {
        const nested = { type: 'object', properties: { a: { type: 'object', properties: { b: { type: 'object', properties: { c: { type: 'object', properties: { d: { type: 'string' } } } } } } } } }
        const builder = mountBuilder(JSON.stringify(nested))
        await builder.find('[data-el="builder-row-/a"] [data-action="builder-toggle"]').trigger('click')
        await builder.find('[data-el="builder-row-/a/b"] [data-action="builder-toggle"]').trigger('click')
        await builder.find('[data-el="builder-row-/a/b/c"] [data-action="builder-drill-in"]').trigger('click')
        await builder.setProps({ schema: parse('{"type": "object", "properties": {"x": {"type": "string"}}}') })
        expect(paths(builder)).toEqual(['/x'])
        expect(builder.find('[data-el="builder-trail"]').exists()).toBe(false)
    })

    test('says so when the schema has no fields', () => {
        expect(mountBuilder('{"type": "object"}').find('[data-el="builder-no-fields"]').exists()).toBe(true)
    })
})
