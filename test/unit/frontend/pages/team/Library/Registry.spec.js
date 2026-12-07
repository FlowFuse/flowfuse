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
import DeletePackageDialog from '../../../../../../frontend/src/pages/team/Library/Registry/dialogs/DeletePackage.vue'

const pkg = { name: '@flowfuse-team1/my-node' }

// the delete only reads and writes a handful of fields, so it is called
// against a plain object rather than mounting the whole page
// `dialog` is what the platform dialog is showing, by default this package's delete dialog
function registryPage (dialog = { is: { component: DeletePackageDialog, payload: { name: pkg.name } } }) {
    return {
        team: { id: 'team1' },
        dialog,
        updateDialogPayload: vi.fn(),
        loadRegistry: vi.fn(),
        isDeleteDialogOpen: Registry.methods.isDeleteDialogOpen,
        deletePackage: Registry.methods.deletePackage
    }
}

// the delete dialog was cancelled while the delete ran and something else is open now
const otherDialogs = [
    ['no dialog', { is: null }],
    ['a different dialog', { is: { component: {}, payload: { name: pkg.name } } }],
    ['the delete dialog of another package', { is: { component: DeletePackageDialog, payload: { name: '@flowfuse-team1/other-node' } } }]
]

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

    test.each(otherDialogs)('leaves %s alone when the delete finishes after a cancel', async (_, dialog) => {
        mocks.teamAPI.deleteTeamPackage.mockResolvedValue({})
        const page = registryPage(dialog)

        await page.deletePackage(pkg)

        expect(mocks.dialog.close).not.toHaveBeenCalled()
        expect(page.loadRegistry).toHaveBeenCalled()
        expect(mocks.alerts.emit).toHaveBeenCalledWith(`'${pkg.name}' deleted.`, 'confirmation')
    })

    test.each(otherDialogs)('alerts instead of writing into %s when the delete fails after a cancel', async (_, dialog) => {
        mocks.teamAPI.deleteTeamPackage.mockRejectedValue({ response: { status: 412, data: { error: 'NPM not configured' } } })
        const page = registryPage(dialog)

        await page.deletePackage(pkg)

        expect(page.updateDialogPayload).toHaveBeenCalledTimes(1)
        expect(mocks.dialog.close).not.toHaveBeenCalled()
        expect(mocks.alerts.emit).toHaveBeenCalledWith(`'${pkg.name}' could not be deleted: NPM not configured`, 'warning')
    })

    test('raises no second alert for a 500 after a cancel, the API client already shows one', async () => {
        mocks.teamAPI.deleteTeamPackage.mockRejectedValue({ response: { status: 500, data: { error: 'Registry unavailable' } } })
        const page = registryPage({ is: null })

        await page.deletePackage(pkg)

        expect(page.updateDialogPayload).toHaveBeenCalledTimes(1)
        expect(mocks.dialog.close).not.toHaveBeenCalled()
        expect(mocks.alerts.emit).not.toHaveBeenCalled()
    })
})
