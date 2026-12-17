/**
 * Takes a browser lock and keeps it for as long as the page lives.
 * Resolves false when another tab already holds it.
 *
 * @param scope What the lock is for, so different callers never share a lock name
 * @param id The value only one tab should hold within that scope
 */
export function holdTabLock (scope: string, id: string): Promise<boolean> {
    // Web Locks need a secure context, so tabs served over plain http cannot be told apart
    if (!navigator.locks) return Promise.resolve(true)

    return new Promise(resolve => {
        navigator.locks.request(`ff-${scope}:${id}`, { ifAvailable: true }, lock => {
            resolve(!!lock)
            // Never settles, so the browser only releases the lock when the page goes away
            return lock ? new Promise(() => {}) : undefined
        }).catch(() => resolve(true))
    })
}
