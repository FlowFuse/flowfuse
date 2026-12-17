import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const dismissDuplicatedTabNotice = vi.fn()

vi.mock('@/stores/product-expert.js', () => ({
    useProductExpertStore: () => ({ dismissDuplicatedTabNotice })
}))

// imported after mocks so vi.mock hoisting resolves correctly
import DuplicatedTabNotice from '../../../../../frontend/src/components/expert/components/DuplicatedTabNotice.vue'

const FfButton = {
    name: 'ff-button',
    props: ['kind'],
    template: '<button data-stub="ff-button"><slot /></button>'
}

function mountNotice () {
    return mount(DuplicatedTabNotice, {
        global: { components: { 'ff-button': FfButton } }
    })
}

describe('DuplicatedTabNotice', () => {
    beforeEach(() => {
        dismissDuplicatedTabNotice.mockClear()
    })

    test('says the chat was not carried over and where it still is', () => {
        const text = mountNotice().text()
        expect(text).toContain('This tab starts with a new chat')
        expect(text).toContain('still open in the tab you came from')
    })

    test('offers a secondary button to start a new chat', () => {
        const button = mountNotice().findComponent(FfButton)
        expect(button.props('kind')).toBe('secondary')
        expect(button.text()).toBe('Start a new chat')
    })

    test('dismisses the notice when the button is clicked', async () => {
        await mountNotice().find('[data-action="start-new-chat"]').trigger('click')
        expect(dismissDuplicatedTabNotice).toHaveBeenCalledTimes(1)
    })
})
