import { afterEach, describe, expect, it, vi } from 'vitest'

import { holdTabLock } from '../../../../frontend/src/utils/tabLock.ts'

describe('holdTabLock', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('resolves true and keeps holding the lock when it is free', async () => {
        let held
        const request = vi.fn(async (name, options, whileHeld) => {
            held = whileHeld({ name })
        })
        vi.stubGlobal('navigator', { locks: { request } })

        await expect(holdTabLock('session', 'abc')).resolves.toBe(true)

        expect(request).toHaveBeenCalledWith('ff-session:abc', { ifAvailable: true }, expect.any(Function))
        // the lock is released when this settles, so it must stay pending
        const settled = await Promise.race([held.then(() => true), Promise.resolve(false)])
        expect(settled).toBe(false)
    })

    it('resolves false when another tab holds the lock', async () => {
        const request = vi.fn(async (name, options, whileHeld) => whileHeld(null))
        vi.stubGlobal('navigator', { locks: { request } })

        await expect(holdTabLock('session', 'abc')).resolves.toBe(false)
    })

    it('names the lock after its scope, so callers do not share locks', async () => {
        const request = vi.fn(async (name, options, whileHeld) => whileHeld(null))
        vi.stubGlobal('navigator', { locks: { request } })

        await holdTabLock('chat', 'abc')

        expect(request.mock.calls[0][0]).toBe('ff-chat:abc')
    })

    it('resolves true where Web Locks are unavailable (plain http)', async () => {
        vi.stubGlobal('navigator', {})

        await expect(holdTabLock('session', 'abc')).resolves.toBe(true)
    })

    it('resolves true when the lock request fails', async () => {
        vi.stubGlobal('navigator', { locks: { request: vi.fn().mockRejectedValue(new Error('denied')) } })

        await expect(holdTabLock('session', 'abc')).resolves.toBe(true)
    })
})
