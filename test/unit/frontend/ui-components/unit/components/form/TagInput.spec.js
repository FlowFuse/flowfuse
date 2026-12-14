import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import TagInput from '../../../../../../../frontend/src/ui-components/components/form/TagInput.vue'

function mountInput (modelValue = ['a', 'b']) {
    return mount(TagInput, { props: { modelValue, ariaLabel: 'Allowed values' } })
}

const emitted = (input) => input.emitted('update:modelValue').at(-1)[0]

describe('Form > TagInput', () => {
    it('shows the values and labels the input', () => {
        const input = mountInput()
        expect(input.findAll('.ff-tag-input__tag').map(tag => tag.text())).toEqual(['a', 'b'])
        expect(input.find('input').attributes('aria-label')).toBe('Allowed values')
    })

    it('adds the typed value on Enter', async () => {
        const input = mountInput()
        await input.find('input').setValue('c')
        await input.find('input').trigger('keydown', { key: 'Enter' })
        expect(emitted(input)).toEqual(['a', 'b', 'c'])
        expect(input.find('input').element.value).toBe('')
    })

    it('says a value is already added, keeping it in the input until it changes', async () => {
        const input = mountInput()
        await input.find('input').setValue('a')
        await input.find('input').trigger('keydown', { key: 'Enter' })
        expect(input.emitted('update:modelValue')).toBeUndefined()
        expect(input.find('[role="alert"]').text()).toBe('Already added.')
        expect(input.find('input').element.value).toBe('a')
        expect(input.find('input').attributes('aria-invalid')).toBe('true')
        await input.find('input').setValue('ab')
        expect(input.find('[role="alert"]').exists()).toBe(false)
    })

    it('refuses a value the parent says cannot be added', async () => {
        const input = mount(TagInput, { props: { modelValue: ['1'], validate: (value, existing) => `${value} after ${existing.join()}` } })
        await input.find('input').setValue('x')
        expect(input.vm.commit()).toBe(false)
        await input.vm.$nextTick()
        expect(input.find('[role="alert"]').text()).toBe('x after 1')
        expect(input.emitted('update:modelValue')).toBeUndefined()
    })

    it('mutes a tag the parent has a note on, with the note on hover and for screen readers', () => {
        const input = mount(TagInput, { props: { modelValue: ['a', 'b'], note: value => value === 'b' ? 'Check this.' : '' } })
        const [a, b] = input.findAll('.ff-tag-input__tag')
        expect(a.classes()).not.toContain('ff-tag-input__tag--noted')
        expect(a.attributes('title')).toBeUndefined()
        expect(b.classes()).toContain('ff-tag-input__tag--noted')
        expect(b.attributes('title')).toBe('Check this.')
        expect(b.find('.sr-only').text()).toBe('(Check this.)')
    })

    it('keeps a comma as part of the value', async () => {
        const input = mountInput()
        await input.find('input').setValue('this sentence, has a comma')
        await input.find('input').trigger('keydown', { key: ',' })
        expect(input.emitted('update:modelValue')).toBeUndefined()
        await input.find('input').trigger('keydown', { key: 'Enter' })
        expect(emitted(input)).toEqual(['a', 'b', 'this sentence, has a comma'])
    })

    it('does not add on blur', async () => {
        const input = mountInput()
        await input.find('input').setValue('c')
        await input.find('input').trigger('blur')
        expect(input.emitted('update:modelValue')).toBeUndefined()
    })

    it('adds the typed value when the parent commits it', async () => {
        const input = mountInput()
        await input.find('input').setValue('c')
        input.vm.commit()
        expect(emitted(input)).toEqual(['a', 'b', 'c'])
    })

    it('removes a value with its button, which does not submit a form', async () => {
        const input = mountInput()
        const button = input.find('[aria-label="Remove a"]')
        expect(button.attributes('type')).toBe('button')
        await button.trigger('click')
        expect(emitted(input)).toEqual(['b'])
    })

    it('removes the last value on Backspace in an empty input only', async () => {
        const input = mountInput()
        await input.find('input').setValue('x')
        await input.find('input').trigger('keydown', { key: 'Backspace' })
        expect(input.emitted('update:modelValue')).toBeUndefined()
        await input.find('input').setValue('')
        await input.find('input').trigger('keydown', { key: 'Backspace' })
        expect(emitted(input)).toEqual(['a'])
    })
})
