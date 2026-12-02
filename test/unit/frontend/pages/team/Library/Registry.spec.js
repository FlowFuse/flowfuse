import { beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    teamAPI: { deleteTeamPackage: vi.fn() },
    alerts: { emit: vi.fn() },
    dialog: { show: vi.fn(), close: vi.fn() }
}))

vi.mock('../../../../../../frontend/src/api/team.js', () => ({ default: mocks.teamAPI }))
vi.mock('../../../../../../frontend/src/services/alerts.js', () => ({ default: mocks.alerts }))
vi.mock('../../../../../../frontend/src/services/dialog.js', () => ({ default: mocks.dialog }))

// imported after mocks so vi.mock hoisting resolves correctly
import Registry from '../../../../../../frontend/src/pages/team/Library/Registry/Index.vue'

const pkg = { name: '@flowfuse-team1/my-node' }

// the delete only reads and writes a handful of fields, so it is called
// against a plain object rather than mounting the whole page
function registryPage () {
    return {
        team: { id: 'team1' },
        updateDialogPayload: vi.fn(),
        loadRegistry: vi.fn(),
        deletePackage: Registry.methods.deletePackage
    }
}

describe('Custom Nodes page delete', () => {
    beforeEach(() => {
        mocks.teamAPI.deleteTeamPackage.mockReset()
        mocks.alerts.emit.mockReset()
        mocks.dialog.show.mockReset()
        mocks.dialog.close.mockReset()
    })

    test('opens the delete dialog for the package, kept open until the delete is done', () => {
        const page = registryPage()
        Registry.methods.confirmDelete.call(page, pkg)

        const [options] = mocks.dialog.show.mock.calls[0]
        expect(options.kind).toBe('danger')
        expect(options.closeOnConfirm).toBe(false)
        expect(options.disablePrimary).toBe(true)
        expect(options.is.payload).toEqual({ name: pkg.name, teamId: 'team1', deleting: false, error: '' })
    })

    test('deletes by the name without the scope, then closes the dialog and reloads the list', async () => {
        mocks.teamAPI.deleteTeamPackage.mockResolvedValue({})
        const page = registryPage()

        await page.deletePackage(pkg)

        expect(page.updateDialogPayload).toHaveBeenCalledWith({ deleting: true, error: '' })
        expect(mocks.teamAPI.deleteTeamPackage).toHaveBeenCalledWith('team1', 'my-node')
        expect(mocks.dialog.close).toHaveBeenCalled()
        expect(page.loadRegistry).toHaveBeenCalled()
        expect(mocks.alerts.emit).toHaveBeenCalledWith(`'${pkg.name}' deleted.`, 'confirmation')
    })

    test('keeps the dialog open and shows the error when the delete fails', async () => {
        mocks.teamAPI.deleteTeamPackage.mockRejectedValue({ response: { status: 500, data: { error: 'Registry unavailable' } } })
        const page = registryPage()

        await page.deletePackage(pkg)

        expect(page.updateDialogPayload).toHaveBeenLastCalledWith({ deleting: false, error: 'Registry unavailable' })
        expect(mocks.dialog.close).not.toHaveBeenCalled()
        expect(page.loadRegistry).not.toHaveBeenCalled()
    })

    test('closes and reloads when the package was already deleted', async () => {
        mocks.teamAPI.deleteTeamPackage.mockRejectedValue({ response: { status: 404, data: { code: 'not_found' } } })
        const page = registryPage()

        await page.deletePackage(pkg)

        expect(mocks.dialog.close).toHaveBeenCalled()
        expect(page.loadRegistry).toHaveBeenCalled()
        expect(mocks.alerts.emit).toHaveBeenCalledWith(`'${pkg.name}' was already deleted.`, 'info')
    })
})
