// Decides when a loader may leave. It always shows the moment loading starts: there is no
// "wait and see if it is quick" period, because that left an empty area on screen with no loader.
// Once the work is done the loader leaves at the end of the pose it is drawing, and not before it
// has drawn LOADER_MINIMUM_POSES, so it never flashes and never cuts off mid-morph.

// how long the loader spends on one pose: its default pace (see the `pace` prop of Loader.vue)
export const LOADER_POSE = 1100

export const LOADER_MINIMUM_POSES = 2

// how much longer a loader that has been on screen for `elapsed` ms should stay
export function lingerFor (elapsed) {
    const poses = Math.max(LOADER_MINIMUM_POSES, Math.ceil(elapsed / LOADER_POSE))
    return poses * LOADER_POSE - elapsed
}

/**
 * @param {(visible: boolean) => void} onChange called when the loader should appear or go away
 * @returns {((loading: boolean) => void) & { reset: () => void }} tell it every time the loading state changes
 */
export function createLoaderGate (onChange) {
    let hideTimer = null
    let shownAt = null

    function update (loading) {
        if (loading) {
            // loading again before the loader left: it simply stays
            clearTimeout(hideTimer)
            hideTimer = null
            if (shownAt === null) {
                shownAt = Date.now()
                onChange(true)
            }
            return
        }

        if (shownAt !== null && hideTimer === null) {
            hideTimer = setTimeout(() => {
                hideTimer = null
                shownAt = null
                onChange(false)
            }, lingerFor(Date.now() - shownAt))
        }
    }

    // forget everything, for when what the loader belonged to is gone
    update.reset = function () {
        clearTimeout(hideTimer)
        hideTimer = null
        shownAt = null
    }

    return update
}
